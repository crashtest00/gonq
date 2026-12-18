<?php

declare(strict_types=1);

/**
 * HTTP contract tests for account-bound document requests and byte-preserving reads on Nextcloud.
 */

namespace OCA\Gonq\Tests\Integration;

use OCA\Gonq\Service\DocumentService;
use PHPUnit\Framework\TestCase;

class DocumentReadTest extends TestCase {
	public static function setUpBeforeClass(): void {
		Harness::createUser('reader');
		Harness::createUser('writer');
	}

	public function testAccountGuardPrecedesSharedFileAccess(): void {
		[$id, $etag, $path] = Harness::newFile('writer', "# shared\n");
		$url = Harness::gonqPath($id);
		$share = Harness::http('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', 'writer',
			['Content-Type' => 'application/x-www-form-urlencoded'],
			http_build_query(['path' => $path, 'shareType' => 0, 'shareWith' => 'reader', 'permissions' => 3]));
		$this->assertSame(200, $share['status'], $share['body']);

		$open = Harness::http('GET', $url . '?expectedUser=reader', 'reader');
		$this->assertSame(200, $open['status'], $open['body']);
		$this->assertSame('reader', $open['json']['userId']);
		$this->assertSame($id, $open['json']['fileId']);
		$this->assertSame($path, $open['json']['path']);
		$this->assertSame(basename($path), $open['json']['name']);
		$this->assertSame("# shared\n", $open['json']['content']);
		$this->assertSame($etag, $open['json']['version']);
		$this->assertTrue($open['json']['permissions']['read']);
		$this->assertTrue($open['json']['permissions']['update']);
		$this->assertSame($open['json'], Harness::open('reader', $id)['json']);

		$save = static fn (string $version, string $expectedUser) => Harness::http('PUT', $url, 'reader',
			['Content-Type' => 'application/json'],
			json_encode(['content' => '# edited', 'expectedVersion' => $version, 'expectedUser' => $expectedUser], JSON_THROW_ON_ERROR));
		foreach ([
			Harness::http('GET', $url . '?expectedUser=writer', 'reader'),
			$save($etag, 'writer'),
			$save('stale', 'writer'),
		] as $mismatch) {
			$this->assertSame(409, $mismatch['status'], $mismatch['body']);
			$this->assertSame([
				'code' => 'account_mismatch',
				'message' => 'You are now signed in as a different user',
				'userId' => 'reader',
			], $mismatch['json']);
		}
		$this->assertSame("# shared\n", Harness::davGet('writer', $path));
		$this->assertSame($etag, Harness::davProps('writer', $path)['etag']);
		$conflict = $save('stale', 'reader');
		$this->assertSame(409, $conflict['status']);
		$this->assertSame($open['json'], $conflict['json']['current']);
		$saved = $save($etag, 'reader');
		$this->assertSame(200, $saved['status'], $saved['body']);
		$this->assertSame(200, Harness::save('reader', $id, 'legacy edit', $saved['json']['version'], $path)['status']);

		[$privateId, $privateVersion] = Harness::newFile('writer');
		$this->assertSame(404, Harness::open('reader', $privateId)['status']);
		$this->assertSame(404, Harness::save('reader', $privateId, 'foreign edit', $privateVersion, null)['status']);
	}

	public function testReadPreservesEmptyContentBomAndLineEndings(): void {
		foreach (['', "\xEF\xBB\xBF# café\r\nline\n"] as $content) {
			[$id, $etag, $path] = Harness::newFile('writer', $content);
			$open = Harness::open('writer', $id);
			$this->assertSame(200, $open['status'], $open['body']);
			$this->assertSame($content, $open['json']['content']);
			$this->assertSame(strlen($content), $open['json']['size']);
			$this->assertSame($etag, $open['json']['version']);
			$this->assertSame(basename($path), $open['json']['name']);
		}
	}

	public function testReadAndConflictRejectInvalidUtf8AndOversizeContent(): void {
		foreach ([[422, 'invalid_encoding', "\xFF"], [413, 'too_large', str_repeat('a', DocumentService::MAX_BYTES + 1)]] as [$status, $code, $content]) {
			[$id, $etag, $path] = Harness::newFile('writer', $content);
			foreach ([Harness::open('writer', $id), Harness::save('writer', $id, 'draft', 'stale', $path)] as $error) {
				$this->assertSame($status, $error['status'], $error['body']);
				$this->assertSame($code, $error['json']['code']);
				$this->assertArrayNotHasKey('current', $error['json']);
				$this->assertArrayNotHasKey('content', $error['json']);
			}
			$this->assertSame($etag, Harness::davProps('writer', $path)['etag']);
		}
	}

	public function testReadUsesExternalMountVisiblePathAndPermissions(): void {
		$directory = dirname(Harness::env('NEXTCLOUD_ROOT')) . '/external';
		mkdir($directory);
		Harness::occ(['app:enable', 'files_external']);
		Harness::occ(['files_external:create', 'MountedNotes', 'local', 'null::null',
			'-c', 'datadir=' . $directory, '--applicable-user=writer']);

		$path = '/MountedNotes/external.md';
		$content = "# mounted\r\n";
		$this->assertSame(201, Harness::davPut('writer', $path, $content)['status']);
		$props = Harness::davProps('writer', $path);
		$open = Harness::open('writer', $props['fileId']);
		$this->assertSame(200, $open['status'], $open['body']);
		$this->assertSame($props['fileId'], $open['json']['fileId']);
		$this->assertSame($props['etag'], $open['json']['version']);
		$this->assertSame($path, $open['json']['path']);
		$this->assertSame('external.md', $open['json']['name']);
		$this->assertSame($content, $open['json']['content']);
		$this->assertTrue($open['json']['permissions']['read']);
		$this->assertTrue($open['json']['permissions']['update']);
		$this->assertSame(404, Harness::open('reader', $props['fileId'])['status']);

		rename($directory, $directory . '-offline');
		$unavailable = Harness::open('writer', $props['fileId']);
		$this->assertContains($unavailable['status'], [404, 503], $unavailable['body']);
		$this->assertArrayNotHasKey('content', $unavailable['json']);
	}

	public function testReadRejectsDirectoriesAndInvalidParameters(): void {
		$this->assertSame(201, Harness::http('MKCOL', Harness::davPath('writer', '/directory.md'), 'writer')['status']);
		$id = Harness::davProps('writer', '/directory.md')['fileId'];
		$this->assertSame(404, Harness::open('writer', $id)['status']);
		$this->assertSame(400, Harness::open('writer', 0)['status']);

		[$id, $etag, $path] = Harness::newFile('writer');
		foreach (['?expectedUser%5B%5D=writer', '?path%5B%5D=bad'] as $query) {
			$this->assertSame(400, Harness::http('GET', Harness::gonqPath($id) . $query, 'writer')['status']);
		}
		$missingContent = Harness::http('PUT', Harness::gonqPath($id), 'writer', ['Content-Type' => 'application/json'],
			json_encode(['expectedVersion' => $etag], JSON_THROW_ON_ERROR));
		$this->assertSame(400, $missingContent['status']);
		$this->assertSame($etag, Harness::davProps('writer', $path)['etag']);
	}
}
