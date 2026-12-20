<?php

declare(strict_types=1);

/**
 * Lifecycle integration tests against the disposable Nextcloud 35.0.4: the editor route for a signed-out visitor
 * (Nextcloud's normal login redirect, never the editor), for a signed-in user under the normal Nextcloud layout, both
 * at the web root and with the instance mounted under the URL subdirectory /cloud, and disabling then re-enabling the
 * app with Files (listing, open, DAV PUT/GET) still working and user documents byte-identical.
 */

namespace OCA\Gonq\Tests\Integration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class LifecycleTest extends TestCase {
	public static function setUpBeforeClass(): void {
		Harness::createUser('carol');
	}

	/** @return array<string,array{string,string}> label => [server base URL, web root] */
	public static function mounts(): array {
		return [
			'web root' => [Harness::url(), ''],
			'subdirectory /cloud' => [Harness::env('GONQ_SUBDIR_URL'), '/cloud'],
		];
	}

	/** A browser-like request without credentials; redirects are not followed so the first answer is visible. */
	private static function anonymous(string $url): array {
		$ch = curl_init($url);
		curl_setopt_array($ch, [
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_HEADER => true,
			CURLOPT_FOLLOWLOCATION => false,
			CURLOPT_HTTPHEADER => ['Accept: text/html'],
			CURLOPT_TIMEOUT => 60,
		]);
		return Harness::result($ch, (string)curl_exec($ch));
	}

	#[DataProvider('mounts')]
	public function testSignedOutVisitorIsRedirectedToLoginAndNeverGetsTheEditor(string $base, string $webroot): void {
		[$id] = Harness::newFile('carol', "# private\n");
		$r = self::anonymous($base . '/index.php/apps/gonq/f/' . $id);
		$this->assertContains($r['status'], [302, 303], 'expected the normal login redirect, got ' . $r['status']);
		$location = $r['headers']['location'] ?? '';
		$this->assertMatchesRegularExpression('#^(https?://[^/]+)?' . preg_quote($webroot, '#') . '/index\.php/login\?#', $location);
		$this->assertStringContainsString('redirect_url=', $location, 'login must send the user back to the editor page');
		$this->assertStringNotContainsString('gonq-root', $r['body']);
		$this->assertStringNotContainsString('# private', $r['body']);

		$api = self::anonymous($base . '/index.php/apps/gonq/api/v1/files/' . $id);
		$this->assertNotSame(200, $api['status']);
		$this->assertStringNotContainsString('# private', $api['body']);
	}

	#[DataProvider('mounts')]
	public function testSignedInUserGetsTheEditorUnderTheNormalLayout(string $base, string $webroot): void {
		[$id] = Harness::newFile('carol', "# layout\n");
		$r = Harness::http('GET', '/index.php/apps/gonq/f/' . $id, 'carol', ['Accept' => 'text/html'], null, $base);
		$this->assertSame(200, $r['status'], $r['body']);
		$html = $r['body'];
		// The normal layout: the Nextcloud header and the signed-in user's body marker surround the editor.
		$this->assertStringContainsString('id="header"', $html);
		$this->assertStringContainsString('id="body-user"', $html);
		$this->assertStringContainsString('data-user-id="carol"', $html);
		$this->assertStringContainsString('data-file-id="' . $id . '"', $html);
		$this->assertStringContainsString('data-files-url="' . $webroot . '/index.php/apps/files/"', $html);
		$this->assertStringContainsString('data-file-url="' . $webroot . Harness::gonqPath($id) . '"', $html);
		$this->assertMatchesRegularExpression('#<script type="module" nonce="[^"]+" src="' . preg_quote($webroot, '#') . '/custom_apps/gonq/dist/assets/gonq-editor\.js\?v=0\.3\.0"#', $html);
		$this->assertMatchesRegularExpression('#<link rel="stylesheet" href="' . preg_quote($webroot, '#') . '/custom_apps/gonq/dist/assets/gonq-editor\.css\?v=0\.3\.0"#', $html);

		foreach (['gonq-editor.js', 'gonq-editor.css'] as $asset) {
			$a = self::anonymous($base . '/custom_apps/gonq/dist/assets/' . $asset);
			$this->assertSame(200, $a['status'], "$asset under '$webroot'");
		}
		// The page's own data-file-url, followed as the browser would, opens the document.
		$open = Harness::http('GET', Harness::gonqPath($id), 'carol', [], null, $base);
		$this->assertSame(200, $open['status']);
		$this->assertSame("# layout\n", $open['json']['content']);
	}

	public function testDisableAndReEnableKeepFilesUsableAndDocumentsByteIdentical(): void {
		$binary = random_bytes(4096) . "\0\xff\r\n";
		$docs = [
			'/lc-note.md' => "# note\r\nline two \u{00e9}\u{4e2d}\n\n",
			'/lc-plain.txt' => 'no newline at the end',
			'/lc-blob.bin' => $binary,
		];
		foreach ($docs as $path => $bytes) {
			$this->assertSame(201, Harness::davPut('carol', $path, $bytes)['status']);
		}
		$hashes = fn () => array_map(fn ($p) => hash('sha256', Harness::davGet('carol', $p)), array_keys($docs));
		$expected = array_map(fn ($b) => hash('sha256', $b), array_values($docs));
		$this->assertSame($expected, $hashes());
		$props = array_map(fn ($p) => Harness::davProps('carol', $p), array_keys($docs));

		Harness::occ(['app:disable', 'gonq']);
		try {
			$this->assertFilesUsable('while disabled', array_keys($docs));
			$this->assertSame($expected, $hashes(), 'documents changed while the app was disabled');
			$this->assertSame(404, Harness::http('GET', '/index.php/apps/gonq/f/' . $props[0]['fileId'], 'carol')['status'], 'the editor route must be gone while disabled');
		} finally {
			Harness::occ(['app:enable', 'gonq']);
		}
		$this->assertSame($expected, $hashes(), 'documents changed by re-enabling the app');
		$this->assertSame($props, array_map(fn ($p) => Harness::davProps('carol', $p), array_keys($docs)), 'file ids or versions changed');
		$this->assertFilesUsable('after re-enabling', array_keys($docs));

		$page = Harness::http('GET', '/index.php/apps/gonq/f/' . $props[0]['fileId'], 'carol');
		$this->assertSame(200, $page['status'], 'the editor must work again after re-enabling');
		$open = Harness::open('carol', $props[0]['fileId'], '/lc-note.md');
		$this->assertSame(200, $open['status']);
		$this->assertSame($docs['/lc-note.md'], $open['json']['content']);
	}

	/**
	 * Files as a user sees them: the web UI loads, the folder lists the documents, a document opens (GET), and a new
	 * document can be written (PUT, update of an existing one, GET back) and deleted.
	 *
	 * @param list<string> $paths
	 */
	private function assertFilesUsable(string $when, array $paths): void {
		$ui = Harness::http('GET', '/index.php/apps/files/', 'carol', ['Accept' => 'text/html']);
		$this->assertSame(200, $ui['status'], "Files page $when");
		$this->assertStringContainsString('id="body-user"', $ui['body'], "Files page $when");

		$list = Harness::http('PROPFIND', Harness::davPath('carol', ''), 'carol', ['Depth' => '1']);
		$this->assertSame(207, $list['status'], "listing $when");
		foreach ($paths as $p) {
			$this->assertStringContainsString(rawurlencode(ltrim($p, '/')), $list['body'], "listing $when lacks $p");
		}

		$name = '/lc-new-' . bin2hex(random_bytes(3)) . '.md';
		$this->assertSame(201, Harness::davPut('carol', $name, "# created $when\n")['status'], "DAV PUT $when");
		$this->assertSame("# created $when\n", Harness::davGet('carol', $name), "DAV GET $when");
		$this->assertSame(204, Harness::davPut('carol', $name, "# updated $when\n")['status'], "DAV overwrite $when");
		$this->assertSame("# updated $when\n", Harness::davGet('carol', $name), "DAV GET after overwrite $when");
		$this->assertSame(204, Harness::http('DELETE', Harness::davPath('carol', $name), 'carol')['status'], "DAV DELETE $when");
	}
}
