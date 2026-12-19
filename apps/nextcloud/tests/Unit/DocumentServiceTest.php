<?php

declare(strict_types=1);

/**
 * Unit tests of DocumentService with mocked Nextcloud file APIs: open, save, stale version, identity change,
 * read-only access, locks, input limits, and storage byte-count acknowledgments.
 */

namespace OCA\Gonq\Tests\Unit;

use OCA\Gonq\Service\DocumentException;
use OCA\Gonq\Service\DocumentService;
use OCP\Constants;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\Files\Cache\ICache;
use OCP\Files\Cache\ICacheEntry;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Storage\IStorage;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

class DocumentServiceTest extends TestCase {
	private string $etag = 'e1';
	private int $perms = Constants::PERMISSION_ALL;
	private string $path = '/admin/files/notes/a.md';
	private string $name = 'a.md';
	private string $mime = 'text/markdown';
	/** @var list<array{string,string}> */
	private array $writes = [];
	private int|float|false|null $writeResult = null;
	private bool $lockBusy = false;
	private int $events = 0;
	/** @var MockObject&ILockingProvider */
	private $locks;
	private DocumentService $service;
	private bool $fileExists = true;

	protected function setUp(): void {
		$entry = $this->createMock(ICacheEntry::class);
		$entry->method('getEtag')->willReturnCallback(fn () => $this->etag);
		$entry->method('getMTime')->willReturn(100);
		$entry->method('getSize')->willReturn(7);
		$cache = $this->createMock(ICache::class);
		$cache->method('get')->willReturn($entry);
		$updater = $this->createMock(\OC\Files\Cache\Updater::class);
		$storage = $this->createMock(IStorage::class);
		$storage->method('getCache')->willReturn($cache);
		$storage->method('getUpdater')->willReturn($updater);
		$storage->method('getId')->willReturn('home::admin');
		$storage->method('file_put_contents')->willReturnCallback(function (string $p, string $c) {
			$this->writes[] = [$p, $c];
			$this->etag = 'e' . (count($this->writes) + 1);
			return $this->writeResult ?? strlen($c);
		});

		$file = $this->createMock(File::class);
		$file->method('getPermissions')->willReturnCallback(fn () => $this->perms);
		$file->method('isUpdateable')->willReturnCallback(fn () => (bool)($this->perms & Constants::PERMISSION_UPDATE));
		$file->method('getName')->willReturnCallback(fn () => $this->name);
		$file->method('getPath')->willReturnCallback(fn () => $this->path);
		$file->method('getMimeType')->willReturnCallback(fn () => $this->mime);
		$file->method('getId')->willReturn(12);
		$file->method('fopen')->willReturnCallback(function () {
			$stream = fopen('php://memory', 'w+b');
			fwrite($stream, '# hello');
			rewind($stream);
			return $stream;
		});
		$file->method('getStorage')->willReturn($storage);
		$file->method('getInternalPath')->willReturn('notes/a.md');
		$file->method('getEtag')->willReturn('unused');
		$file->method('getMTime')->willReturn(100);
		$file->method('getSize')->willReturn(7);
		$file->method('lock')->willReturnCallback(function () {
			if ($this->lockBusy) {
				throw new LockedException('/admin/files/notes/a.md');
			}
		});

		$folder = $this->createMock(Folder::class);
		$folder->method('getById')->willReturnCallback(fn () => $this->fileExists ? [$file] : []);
		$root = $this->createMock(IRootFolder::class);
		$root->method('getUserFolder')->willReturn($folder);

		$this->locks = $this->createMock(ILockingProvider::class);
		$dispatcher = $this->createMock(IEventDispatcher::class);
		$dispatcher->method('dispatchTyped')->willReturnCallback(function () {
			$this->events++;
		});
		$this->service = new DocumentService($root, $this->locks, $dispatcher, 0);
	}

	private function fails(int $status, string $code, callable $op): DocumentException {
		try {
			$op();
		} catch (DocumentException $e) {
			$this->assertSame($status, $e->status);
			$this->assertSame($code, $e->errorCode);
			return $e;
		}
		$this->fail('Expected DocumentException ' . $code);
	}

	public function testReadReturnsContentVersionAndPermissions(): void {
		$r = $this->service->read('admin', 12, '/notes/a.md');
		$this->assertSame('# hello', $r['content']);
		$this->assertSame(12, $r['fileId']);
		$this->assertSame('e1', $r['version']);
		$this->assertSame('/notes/a.md', $r['path']);
		$this->assertSame(['read' => true, 'update' => true, 'delete' => true, 'share' => true], $r['permissions']);
	}

	public function testReadOnlyUserSeesUpdateFalse(): void {
		$this->perms = Constants::PERMISSION_READ;
		$this->assertFalse($this->service->read('admin', 12)['permissions']['update']);
	}

	public function testReadWithoutReadPermissionIsForbidden(): void {
		$this->perms = 0;
		$this->fails(403, 'forbidden', fn () => $this->service->read('admin', 12));
	}

	public function testNonMarkdownIsRejected(): void {
		$this->name = 'a.exe';
		$this->mime = 'application/octet-stream';
		$this->fails(415, 'unsupported_type', fn () => $this->service->read('admin', 12));
	}

	public function testSaveWritesOnceAndReturnsNewVersion(): void {
		$r = $this->service->save('admin', 12, '/notes/a.md', 'new', 'e1');
		$this->assertSame([['notes/a.md', 'new']], $this->writes);
		$this->assertSame('e2', $r['version']);
		$this->assertSame(2, $this->events); // BeforeNodeWritten + NodeWritten
	}

	public static function incompleteWrites(): array {
		return [
			'short multibyte write' => ['ü', 1],
			'zero bytes for nonempty content' => ['new', 0],
			'failed write' => ['new', false],
			'failed empty write' => ['', false],
		];
	}

	#[DataProvider('incompleteWrites')]
	public function testIncompleteWriteDoesNotAcknowledgeSave(string $content, int|false $written): void {
		$this->writeResult = $written;
		$this->locks->expects($this->once())->method('releaseLock')
			->with('gonq/save/12', ILockingProvider::LOCK_EXCLUSIVE);
		$error = $this->fails(500, 'write_failed', fn () => $this->service->save('admin', 12, '/notes/a.md', $content, 'e1'));
		$this->assertSame([], $error->details);
		$this->assertSame([['notes/a.md', $content]], $this->writes);
		$this->assertSame(1, $this->events); // BeforeNodeWritten only
	}

	public static function completeWrites(): array {
		return [
			'empty' => ['', 0],
			'multibyte' => ['ü', 2],
			'float byte count' => ['ü', 2.0],
		];
	}

	#[DataProvider('completeWrites')]
	public function testCompleteWriteAcknowledgesSameFile(string $content, int|float $written): void {
		$this->writeResult = $written;
		$result = $this->service->save('admin', 12, '/notes/a.md', $content, 'e1');
		$this->assertSame(12, $result['fileId']);
		$this->assertSame('e2', $result['version']);
		$this->assertSame(2, $this->events);
	}

	public function testQuotedAndWeakVersionTokensAreAccepted(): void {
		$this->service->save('admin', 12, null, 'new', 'W/"e1"');
		$this->assertCount(1, $this->writes);
	}

	public function testStaleVersionIsConflictWithCurrentAndWritesNothing(): void {
		$e = $this->fails(409, 'conflict', fn () => $this->service->save('admin', 12, '/notes/a.md', 'mine', 'old'));
		$this->assertSame([], $this->writes);
		$this->assertSame('# hello', $e->details['current']['content']);
		$this->assertSame('e1', $e->details['current']['version']);
	}

	public function testMissingExpectedVersionIsBadRequest(): void {
		$this->fails(400, 'bad_request', fn () => $this->service->save('admin', 12, null, 'x', ''));
		$this->assertSame([], $this->writes);
	}

	public function testOversizeContentIsRejected(): void {
		$this->fails(413, 'too_large', fn () => $this->service->save('admin', 12, null, str_repeat('a', DocumentService::MAX_BYTES + 1), 'e1'));
	}

	public function testDeletedFileIsNotFound(): void {
		$this->fileExists = false;
		$this->fails(404, 'not_found', fn () => $this->service->save('admin', 12, '/notes/a.md', 'x', 'e1'));
		$this->fails(404, 'not_found', fn () => $this->service->read('admin', 12));
	}

	public function testMovedFileIsIdentityChanged(): void {
		$this->path = '/admin/files/elsewhere/a.md';
		$this->fails(404, 'identity_changed', fn () => $this->service->save('admin', 12, '/notes/a.md', 'x', 'e1'));
		$this->assertSame([], $this->writes);
	}

	public function testReadOnlyUserCannotSave(): void {
		$this->perms = Constants::PERMISSION_READ;
		$this->fails(403, 'forbidden', fn () => $this->service->save('admin', 12, '/notes/a.md', 'x', 'e1'));
		$this->assertSame([], $this->writes);
	}

	public function testBusyFileIsLockedAndMutexIsReleased(): void {
		$this->lockBusy = true;
		$this->locks->expects($this->once())->method('releaseLock')->with('gonq/save/12', ILockingProvider::LOCK_EXCLUSIVE);
		$this->fails(423, 'locked', fn () => $this->service->save('admin', 12, '/notes/a.md', 'x', 'e1'));
		$this->assertSame([], $this->writes);
	}

	public function testVersionNormalization(): void {
		$this->assertSame('abc', DocumentService::normalizeVersion('W/"abc"'));
		$this->assertSame('abc', DocumentService::normalizeVersion(' "abc" '));
		$this->assertSame('', DocumentService::normalizeVersion('""'));
	}
}
