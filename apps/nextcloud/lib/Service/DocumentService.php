<?php

declare(strict_types=1);

/**
 * The document open, save and relative image logic of Gonq, including size-limited UTF-8 snapshots for reads and conflicts.
 *
 * Why not a DAV PUT with If-Match: on Nextcloud 35.0.4 two concurrent PUTs with the same If-Match ETag can both
 * succeed, because Sabre checks the precondition outside the write lock. save() instead validates file identity
 * (id still resolves, at the path the client opened), the update permission and the expected version AND writes
 * while holding the file's EXCLUSIVE lock from Nextcloud's lock provider, so a concurrent writer (another Gonq
 * save or a DAV upload) either runs fully before us (we answer 409 with the current version) or fully after.
 * A save acknowledges only a complete storage write. A failed write may leave partial bytes on disk.
 */

namespace OCA\Gonq\Service;

use OCP\EventDispatcher\IEventDispatcher;
use OCP\Constants;
use OCP\Files\Events\Node\BeforeNodeWrittenEvent;
use OCP\Files\Events\Node\NodeWrittenEvent;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

class DocumentService {
	public const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
	private const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
	public const MAX_BYTES = 20 * 1024 * 1024;
	/** How long save() waits for a competing writer's lock before answering 423 (milliseconds). */
	public const LOCK_WAIT_MS = 3000;
	private const EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd'];

	public function __construct(
		private IRootFolder $rootFolder,
		private ILockingProvider $locks,
		private IEventDispatcher $events,
		private int $lockWaitMs = self::LOCK_WAIT_MS,
	) {
	}

	/**
	 * Content, file id, version and the caller's permissions, read under a shared lock so content and version agree.
	 *
	 * @return array<string,mixed>
	 * @throws DocumentException
	 */
	public function read(string $uid, int $fileId, ?string $path = null): array {
		$node = $this->resolve($uid, $fileId, $path);
		$this->lockWait(fn () => $node->lock(ILockingProvider::LOCK_SHARED));
		try {
			return $this->snapshot($uid, $fileId, $node);
		} finally {
			$this->unlockQuietly($node, ILockingProvider::LOCK_SHARED);
		}
	}

	/** @return array{bytes:string,type:string} */
	public function readImage(string $uid, int $fileId, string $path, string $src): array {
		$target = self::imagePath($src);
		$document = $this->resolve($uid, $fileId, $path);
		$document->lock(ILockingProvider::LOCK_SHARED);
		try {
			$current = $this->resolve($uid, $fileId, $path);
			$this->assertMarkdown($current);
			$this->assertReadable($current);
			$asset = $current->getParent()->get($target);
			if (!$asset instanceof File) {
				throw new DocumentException(404, DocumentException::NOT_FOUND, 'Image file not found');
			}
			$this->assertReadable($asset);
			return $this->readRaster($asset);
		} finally {
			$this->unlockQuietly($document, ILockingProvider::LOCK_SHARED);
		}
	}

	private static function imagePath(string $src): string {
		// Decode Markdown URL escapes once, per segment. A decoded slash must never create a new segment.
		$segments = explode('/', $src);
		foreach ($segments as &$segment) {
			$encoded = $segment;
			$segment = rawurldecode($encoded);
			if ($segment === '' || $segment === '.' || $segment === '..'
				|| preg_match('/%(?![0-9a-f]{2})/i', $encoded)
				|| strpbrk($encoded, '?#') !== false
				|| strpbrk($segment, "/\\:") !== false
				|| preg_match('/^[^\x00-\x1f\x7f]+$/uD', $segment) !== 1) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Unsafe relative image source');
			}
		}
		return implode('/', $segments);
	}

	/** @return array{bytes:string,type:string} */
	private function readRaster(File $asset): array {
		$type = $asset->getMimeType();
		if (!in_array($type, self::IMAGE_TYPES, true)) {
			throw new DocumentException(415, DocumentException::UNSUPPORTED, 'Unsupported image media type');
		}
		if ($asset->getSize() > self::MAX_IMAGE_BYTES) {
			throw new DocumentException(413, DocumentException::TOO_LARGE, 'Image exceeds the 5 MiB limit');
		}
		$stream = $asset->fopen('rb');
		if ($stream === false) {
			throw new DocumentException(503, 'storage_unavailable', 'The image could not be opened');
		}
		try {
			$bytes = stream_get_contents($stream, self::MAX_IMAGE_BYTES + 1);
			$complete = feof($stream);
		} finally {
			fclose($stream);
		}
		if ($bytes !== false && strlen($bytes) > self::MAX_IMAGE_BYTES) {
			throw new DocumentException(413, DocumentException::TOO_LARGE, 'Image exceeds the 5 MiB limit');
		}
		if ($bytes === false || !$complete) {
			throw new DocumentException(503, 'storage_unavailable', 'The image could not be read completely');
		}
		$info = @getimagesizefromstring($bytes);
		if ($info === false || $info['mime'] !== $type) {
			throw new DocumentException(415, DocumentException::UNSUPPORTED, 'Image content does not match its media type');
		}
		return ['bytes' => $bytes, 'type' => $type];
	}

	private function assertReadable(File $node): void {
		if (!($node->getPermissions() & Constants::PERMISSION_READ)) {
			throw new DocumentException(403, DocumentException::FORBIDDEN, 'No read permission');
		}
	}

	/**
	 * Replace the file's content iff it is still at $expectedVersion; see the class comment.
	 *
	 * @param string $path user-relative path the client opened (identity check), null to skip the path check
	 * @return array<string,mixed> new version, mtime, size
	 * @throws DocumentException 400 bad input, 403 no update right, 404 gone/moved/replaced, 409 version moved on, 423 file busy
	 */
	public function save(string $uid, int $fileId, ?string $path, string $content, string $expectedVersion): array {
		$expected = self::normalizeVersion($expectedVersion);
		if ($expected === '') {
			throw new DocumentException(400, DocumentException::BAD_REQUEST, 'expectedVersion is required');
		}
		if (strlen($content) > self::MAX_BYTES) {
			throw new DocumentException(413, DocumentException::TOO_LARGE, 'File too large');
		}

		$node = $this->resolve($uid, $fileId, $path);
		$this->assertMarkdown($node);
		$this->assertUpdatable($node);

		// One Gonq save per file at a time; a second one waits and then fails its version check with 409.
		$mutex = 'gonq/save/' . $fileId;
		$this->lockWait(fn () => $this->locks->acquireLock($mutex, ILockingProvider::LOCK_EXCLUSIVE));
		try {
			return $this->saveLocked($uid, $fileId, $path, $content, $expected, $node);
		} finally {
			try {
				$this->locks->releaseLock($mutex, ILockingProvider::LOCK_EXCLUSIVE);
			} catch (\Throwable) {
			}
		}
	}

	private function saveLocked(string $uid, int $fileId, ?string $path, string $content, string $expected, File $node): array {
		// Shared lock first (what Nextcloud's own writers do): hooks that read the file (versions) can run, and
		// no writer can get the exclusive lock until we let go.
		$this->lockWait(fn () => $node->lock(ILockingProvider::LOCK_SHARED));
		$held = ILockingProvider::LOCK_SHARED;
		try {
			// Cheap pre-check so a doomed save does not create a version or fire write hooks.
			$this->validate($uid, $fileId, $path, $expected, $node);
			$this->events->dispatchTyped(new BeforeNodeWrittenEvent($node));

			$this->lockWait(fn () => $node->changeLock(ILockingProvider::LOCK_EXCLUSIVE));
			$held = ILockingProvider::LOCK_EXCLUSIVE;

			// The check that counts: identity, permission and version again, now that nobody else can write.
			$this->validate($uid, $fileId, $path, $expected, $node);
			$storage = $node->getStorage();
			$internal = $node->getInternalPath();
			$bytes = strlen($content);
			$written = $storage->file_put_contents($internal, $content);
			if ($written !== $bytes && $written !== (float)$bytes) {
				throw new DocumentException(500, 'write_failed', 'The file could not be written; your draft is unchanged');
			}
			$storage->getUpdater()->update($internal);

			$node->changeLock(ILockingProvider::LOCK_SHARED);
			$held = ILockingProvider::LOCK_SHARED;

			$fresh = $this->resolve($uid, $fileId, $path);
			$this->events->dispatchTyped(new NodeWrittenEvent($fresh));
			return [
				'fileId' => $fileId,
				'version' => self::versionOf($fresh),
				'mtime' => $this->freshInfo($fresh)['mtime'],
				'size' => $this->freshInfo($fresh)['size'],
			];
		} finally {
			$this->unlockQuietly($node, $held);
		}
	}

	/** Re-resolve by id and re-check everything that must hold at the moment of writing. */
	private function validate(string $uid, int $fileId, ?string $path, string $expected, File $locked): void {
		$node = $this->resolve($uid, $fileId, $path);
		if ($node->getInternalPath() !== $locked->getInternalPath() || $node->getStorage()->getId() !== $locked->getStorage()->getId()) {
			throw new DocumentException(404, DocumentException::IDENTITY_CHANGED, 'The file was moved or replaced');
		}
		$this->assertUpdatable($node);
		// Pick up a change made behind the cache (e.g. external storage) before comparing versions.
		$node->getStorage()->getUpdater()->update($node->getInternalPath());
		$current = $this->resolve($uid, $fileId, $path);
		if (self::versionOf($current) !== $expected) {
			throw new DocumentException(409, DocumentException::CONFLICT, 'The file changed since you opened it', [
				'current' => $this->snapshot($uid, $fileId, $current),
			]);
		}
	}

	/** @return array<string,mixed> */
	private function snapshot(string $uid, int $fileId, File $node): array {
		$perms = $node->getPermissions();
		if (!($perms & Constants::PERMISSION_READ)) {
			throw new DocumentException(403, DocumentException::FORBIDDEN, 'No read permission');
		}
		$this->assertMarkdown($node);
		$info = $this->freshInfo($node);
		if ($info['size'] > self::MAX_BYTES) {
			throw new DocumentException(413, DocumentException::TOO_LARGE, 'File exceeds the 20 MiB limit');
		}
		$stream = $node->fopen('rb');
		if ($stream === false) {
			throw new DocumentException(503, 'storage_unavailable', 'The file could not be opened');
		}
		try {
			$content = stream_get_contents($stream, self::MAX_BYTES + 1);
			$complete = feof($stream);
		} finally {
			fclose($stream);
		}
		if ($content === false) {
			throw new DocumentException(503, 'storage_unavailable', 'The file could not be read');
		}
		if (strlen($content) > self::MAX_BYTES) {
			throw new DocumentException(413, DocumentException::TOO_LARGE, 'File exceeds the 20 MiB limit');
		}
		if (!$complete) {
			throw new DocumentException(503, 'storage_unavailable', 'The file could not be read completely');
		}
		if (preg_match('//u', $content) !== 1) {
			throw new DocumentException(422, 'invalid_encoding', 'Only UTF-8 Markdown can be opened in Gonq');
		}
		return [
			'userId' => $uid,
			'fileId' => $fileId,
			'path' => $this->userPath($uid, $node),
			'name' => $node->getName(),
			'mimetype' => $node->getMimeType(),
			'content' => $content,
			'version' => self::versionOf($node),
			'mtime' => $info['mtime'],
			'size' => strlen($content),
			'permissions' => [
				'read' => (bool)($perms & Constants::PERMISSION_READ),
				'update' => (bool)($perms & Constants::PERMISSION_UPDATE),
				'delete' => (bool)($perms & Constants::PERMISSION_DELETE),
				'share' => (bool)($perms & Constants::PERMISSION_SHARE),
			],
		];
	}

	/**
	 * The caller's node for $fileId; when $path is given it must still be the node at that path.
	 *
	 * @throws DocumentException 404 when the id no longer resolves or the path now maps to something else
	 */
	private function resolve(string $uid, int $fileId, ?string $path): File {
		try {
			$folder = $this->rootFolder->getUserFolder($uid);
			$candidates = array_values(array_filter($folder->getById($fileId), fn (Node $n) => $n instanceof File && $n->getId() === $fileId));
			if ($candidates === []) {
				throw new DocumentException(404, DocumentException::NOT_FOUND, 'File not found');
			}
			if ($path === null || $path === '') {
				return $candidates[0];
			}
			$wanted = '/' . trim($path, '/');
			foreach ($candidates as $candidate) {
				if ($this->userPath($uid, $candidate) === $wanted) {
					return $candidate;
				}
			}
			throw new DocumentException(404, DocumentException::IDENTITY_CHANGED, 'The file was moved or replaced');
		} catch (NotFoundException) {
			throw new DocumentException(404, DocumentException::NOT_FOUND, 'File not found');
		}
	}

	/** @return array{mtime:int,size:int|float} from the storage cache row (see versionOf) */
	private function freshInfo(File $node): array {
		$entry = $node->getStorage()->getCache()->get($node->getInternalPath());
		return $entry !== false
			? ['mtime' => (int)$entry->getMTime(), 'size' => $entry->getSize()]
			: ['mtime' => $node->getMTime(), 'size' => $node->getSize()];
	}

	private function userPath(string $uid, Node $node): string {
		$prefix = '/' . $uid . '/files/';
		$p = $node->getPath();
		return str_starts_with($p, $prefix) ? substr($p, strlen($prefix) - 1) : $p;
	}

	private function assertUpdatable(Node $node): void {
		if (!$node->isUpdateable()) {
			throw new DocumentException(403, DocumentException::FORBIDDEN, 'No permission to update this file');
		}
	}

	private function assertMarkdown(File $node): void {
		$ext = strtolower(pathinfo($node->getName(), PATHINFO_EXTENSION));
		if (!in_array($ext, self::EXTENSIONS, true) && $node->getMimeType() !== 'text/markdown') {
			throw new DocumentException(415, DocumentException::UNSUPPORTED, 'Only Markdown files can be opened in Gonq');
		}
	}

	/**
	 * The version token is the file's ETag (it changes on every write, by any writer). It is read from the
	 * storage cache row, not from the Node object: a Node memoizes its FileInfo, so after a competing write it
	 * would still report the version it had when it was resolved.
	 */
	public static function versionOf(Node $node): string {
		$entry = $node->getStorage()->getCache()->get($node->getInternalPath());
		return self::normalizeVersion($entry !== false ? (string)$entry->getEtag() : $node->getEtag());
	}

	public static function normalizeVersion(string $v): string {
		return trim(preg_replace('/^W\//', '', trim($v)), '"');
	}

	/**
	 * Run $try, retrying while a competing writer holds the lock; 423 when it stays busy.
	 * Keeps retrying for LOCK_WAIT_MS.
	 */
	private function lockWait(callable $try): void {
		$deadline = microtime(true) + $this->lockWaitMs / 1000;
		while (true) {
			try {
				$try();
				return;
			} catch (LockedException $e) {
				if (microtime(true) >= $deadline) {
					throw new DocumentException(423, DocumentException::LOCKED, 'The file is being written by someone else; retry shortly', ['retryAfter' => 1]);
				}
				usleep(random_int(20_000, 80_000));
			}
		}
	}

	private function unlockQuietly(Node $node, int $type): void {
		try {
			$node->unlock($type);
		} catch (\Throwable) {
		}
	}
}
