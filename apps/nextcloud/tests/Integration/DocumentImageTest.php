<?php

declare(strict_types=1);

/** HTTP coverage for Nextcloud document-relative image identity, permissions and media limits. */

namespace OCA\Gonq\Tests\Integration;

use OCA\Gonq\Service\DocumentService;
use PHPUnit\Framework\TestCase;

final class DocumentImageTest extends TestCase {
	private const OWNER = 'image-owner';
	private const READER = 'image-reader';
	private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

	public static function setUpBeforeClass(): void {
		Harness::createUser(self::OWNER);
		Harness::createUser(self::READER);
	}

	private function image(string $user, int $id, string $path, string $src, ?string $account = null): array {
		$query = http_build_query(['path' => $path, 'src' => $src, 'expectedUser' => $account ?? $user]);
		return Harness::http('GET', Harness::gonqPath($id) . '/image?' . $query, $user);
	}

	private function put(string $path, string $bytes): void {
		$result = Harness::davPut(self::OWNER, $path, $bytes);
		self::assertSame(201, $result['status'], $result['body']);
	}

	private function folder(string $path): void {
		self::assertSame(201, Harness::http('MKCOL', Harness::davPath(self::OWNER, $path), self::OWNER)['status']);
	}

	public function testEncodedNamesAndMovedDocumentUseTheCurrentFolder(): void {
		$this->folder('/old');
		$this->folder('/new');
		$this->put('/old/note.md', '# images');
		$png = base64_decode(self::PNG);
		$asset = 'caf%C3%A9%20image%2520.png';
		$this->put('/old/' . $asset, $png);
		$this->put('/new/' . $asset, $png . "\n");
		$id = Harness::davProps(self::OWNER, '/old/note.md')['fileId'];

		foreach ([$asset, 'café image%2520.png'] as $src) {
			$response = $this->image(self::OWNER, $id, '/old/note.md', $src);
			self::assertSame(200, $response['status'], $response['body']);
			self::assertSame($png, $response['body']);
			self::assertSame('image/png', $response['headers']['content-type']);
			self::assertStringContainsString('no-store', $response['headers']['cache-control']);
			self::assertSame('nosniff', $response['headers']['x-content-type-options']);
		}
		$moved = Harness::http('MOVE', Harness::davPath(self::OWNER, '/old/note.md'), self::OWNER,
			['Destination' => Harness::url() . Harness::davPath(self::OWNER, '/new/renamed.md')]);
		self::assertSame(201, $moved['status'], $moved['body']);
		$this->put('/old/note.md', '# replacement');
		self::assertSame(404, $this->image(self::OWNER, $id, '/old/note.md', $asset)['status']);
		$response = $this->image(self::OWNER, $id, '/new/renamed.md', $asset);
		self::assertSame(200, $response['status'], $response['body']);
		self::assertSame($png . "\n", $response['body']);
	}

	public function testDocumentAndAssetAccessAreIndependentAndRevocable(): void {
		[$id, , $path] = Harness::newFile(self::OWNER);
		$this->put('/shared.png', base64_decode(self::PNG));
		self::assertSame(404, $this->image(self::READER, $id, $path, 'shared.png')['status']);
		$share = static function (string $name): int {
			$response = Harness::http('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', self::OWNER,
				['Content-Type' => 'application/x-www-form-urlencoded'],
				http_build_query(['path' => $name, 'shareType' => 0, 'shareWith' => self::READER, 'permissions' => 1]));
			self::assertSame(200, $response['status'], $response['body']);
			return (int)$response['json']['ocs']['data']['id'];
		};
		$revoke = static function (int $shareId): void {
			self::assertSame(200, Harness::http('DELETE', '/ocs/v2.php/apps/files_sharing/api/v1/shares/' . $shareId, self::OWNER)['status']);
		};
		$documentShare = $share($path);
		self::assertSame(404, $this->image(self::READER, $id, $path, 'shared.png')['status']);
		$imageShare = $share('/shared.png');
		self::assertSame(409, $this->image(self::READER, $id, $path, 'shared.png', self::OWNER)['status']);
		self::assertSame(200, $this->image(self::READER, $id, $path, 'shared.png')['status']);
		$revoke($imageShare);
		self::assertSame(404, $this->image(self::READER, $id, $path, 'shared.png')['status']);
		$revoke($documentShare);
		$share('/shared.png');
		self::assertSame(404, $this->image(self::READER, $id, $path, 'shared.png')['status']);
	}

	public function testUnsafeReferencesAndUnsupportedResponsesFailClosed(): void {
		[$id, , $path] = Harness::newFile(self::OWNER);
		foreach (['/a.png', '//example.com/a.png', 'https://example.com/a.png', '../a.png',
			'%2e%2e/a.png', 'dir%2fa.png', 'dir%5ca.png', 'a%00.png', 'a.png?q', 'a.png#f', 'a%zz.png'] as $src) {
			self::assertSame(400, $this->image(self::OWNER, $id, $path, $src)['status'], $src);
		}
		$png = base64_decode(self::PNG);
		$this->put('/active.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
		$this->put('/wrong.jpg', $png);
		$this->put('/fake.png', '<html/>');
		$this->put('/large.png', str_pad($png, DocumentService::MAX_IMAGE_BYTES + 1, 'x'));
		foreach (['active.svg' => 415, 'wrong.jpg' => 415, 'fake.png' => 415, 'large.png' => 413] as $src => $status) {
			$response = $this->image(self::OWNER, $id, $path, $src);
			self::assertSame($status, $response['status'], $response['body']);
			self::assertArrayHasKey('code', $response['json']);
		}
	}
}
