<?php

declare(strict_types=1);

/** Verifies the built-in Files empty-template creation used before opening Markdown in Gonq. */

namespace OCA\Gonq\Tests\Integration;

use PHPUnit\Framework\TestCase;

final class FilesCreationTest extends TestCase {
	private const ROUTE = '/ocs/v2.php/apps/files/api/v1/templates/create?format=json';
	private const HEADERS = ['Content-Type' => 'application/x-www-form-urlencoded'];

	public static function setUpBeforeClass(): void {
		Harness::createUser('filesowner');
		Harness::createUser('filesreader');
	}

	public function testEmptyMarkdownCreationAndOpen(): void {
		foreach (['md', 'markdown'] as $ext) {
			$path = '/Empty.' . $ext;
			$created = self::create('filesowner', $path);
			$this->assertSame(200, $created['status'], $created['body']);
			$data = $created['json']['ocs']['data'];
			$this->assertSame('text/markdown', $data['mime']);
			$opened = Harness::open('filesowner', (int)$data['fileid']);
			$this->assertSame(200, $opened['status'], $opened['body']);
			$this->assertSame('', $opened['json']['content']);
			$page = Harness::http('GET', '/index.php/apps/gonq/f/' . $data['fileid'] . '?returnUrl=https%3A%2F%2Fexample.org', 'filesowner');
			$this->assertSame(200, $page['status']);
			$this->assertArrayNotHasKey('location', $page['headers']);
			$this->assertStringContainsString('data-file-id="' . $data['fileid'] . '"', $page['body']);
		}
	}

	public function testInvalidNameAndReadOnlyDestinationAreDenied(): void {
		$this->assertSame(403, self::create('filesowner', '/' . str_repeat('x', 248) . '.md')['status']);

		$folder = '/Read Only';
		$this->assertSame(201, Harness::http('MKCOL', Harness::davPath('filesowner', 'Read%20Only'), 'filesowner')['status']);
		$share = Harness::http('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', 'filesowner', self::HEADERS,
			http_build_query(['path' => $folder, 'shareType' => 0, 'shareWith' => 'filesreader', 'permissions' => 1]));
		$this->assertSame(200, $share['status'], $share['body']);
		$this->assertSame(403, self::create('filesreader', $folder . '/Denied.md')['status']);
		$this->assertSame(404, Harness::http('GET', Harness::davPath('filesowner', 'Read%20Only/Denied.md'), 'filesowner')['status']);
	}

	public function testConcurrentCollisionsPreserveExistingContentAndIdentity(): void {
		$path = '/Keep.md';
		$this->assertSame(201, Harness::davPut('filesowner', $path, "# keep\n")['status']);
		$before = Harness::davProps('filesowner', $path);
		$requests = [];
		for ($i = 0; $i < 2; $i++) {
			$requests[] = Harness::handle('POST', self::ROUTE, 'filesowner', self::HEADERS, self::body($path));
		}
		foreach (Harness::runParallel($requests) as $result) {
			$this->assertSame(403, $result['status'], $result['body']);
		}
		$this->assertSame($before, Harness::davProps('filesowner', $path));
		$this->assertSame("# keep\n", Harness::davGet('filesowner', $path));
	}

	public function testTwoEmptyCreatesAtOneNameResolveToOneFile(): void {
		$path = '/Same.md';
		$requests = [];
		for ($i = 0; $i < 2; $i++) {
			$requests[] = Harness::handle('POST', self::ROUTE, 'filesowner', self::HEADERS, self::body($path));
		}
		$results = Harness::runParallel($requests);
		$this->assertContains(200, array_column($results, 'status'));
		$id = Harness::davProps('filesowner', $path)['fileId'];
		foreach ($results as $result) {
			$this->assertContains($result['status'], [200, 403], $result['body']);
			if ($result['status'] === 200) {
				$this->assertSame($id, $result['json']['ocs']['data']['fileid']);
			}
		}
		$this->assertSame('', Harness::davGet('filesowner', $path));
	}

	private static function create(string $user, string $path): array {
		return Harness::http('POST', self::ROUTE, $user, self::HEADERS, self::body($path));
	}

	private static function body(string $path): string {
		return http_build_query(['filePath' => $path, 'templatePath' => '', 'templateType' => 'user']);
	}
}
