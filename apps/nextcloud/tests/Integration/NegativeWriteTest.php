<?php

declare(strict_types=1);

/** Real Nextcloud save rejections for inaccessible documents, browser security checks and storage failures. */

namespace OCA\Gonq\Tests\Integration;

use PHPUnit\Framework\TestCase;

class NegativeWriteTest extends TestCase {
	private const USER = 'write-owner';
	private const OTHER = 'write-other';

	public static function setUpBeforeClass(): void {
		Harness::createUser(self::USER);
		Harness::createUser(self::OTHER);
	}

	public function testInaccessibleIdAndMismatchedPathCannotWriteOrDiscloseFiles(): void {
		[$id, $etag, $path] = Harness::newFile(self::USER);
		[$otherId, $otherEtag, $otherPath] = Harness::newFile(self::OTHER);
		$this->assertError(Harness::save(self::OTHER, $id, 'new text', $etag, $path),
			404, ['code' => 'not_found', 'message' => 'File not found']);
		$this->assertError(Harness::save(self::OTHER, $otherId, 'new text', $otherEtag, $path),
			404, ['code' => 'identity_changed', 'message' => 'The file was moved or replaced']);

		$this->assertUnchanged(self::USER, $path, $id, $etag);
		$this->assertUnchanged(self::OTHER, $otherPath, $otherId, $otherEtag);
	}

	public function testBrowserSaveRequiresLiveSessionAndValidCsrfToken(): void {
		[$id, $etag, $path] = Harness::newFile(self::USER);
		$route = Harness::gonqPath($id);
		$body = Harness::saveBody('new text', $etag, $path);

		$this->assertError($this->browserRequest('PUT', $route, [], [], $body),
			401, ['message' => 'Current user is not logged in']);
		$this->assertUnchanged(self::USER, $path, $id, $etag);

		$login = $this->browserRequest('GET', '/index.php/login', []);
		$this->assertSame(200, $login['status']);
		$signedIn = $this->browserRequest('POST', '/index.php/login', $login['cookies'], [
			'Origin: ' . Harness::url(),
			'Content-Type: application/x-www-form-urlencoded',
		], http_build_query([
			'user' => self::USER,
			'password' => Harness::password(self::USER),
			'requesttoken' => $this->pageToken($login['body']),
		]));
		$this->assertSame(303, $signedIn['status']);
		$page = $this->browserRequest('GET', '/index.php/apps/gonq/f/' . $id, $signedIn['cookies']);
		$this->assertSame(200, $page['status']);
		$this->assertTrue(str_contains($page['body'], 'gonq-root'), 'Expected the signed-in editor');
		$token = $this->pageToken($page['body']);
		$cookies = $page['cookies'];

		foreach ([[], ['requesttoken: invalid']] as $headers) {
			$this->assertError($this->browserRequest('PUT', $route, $cookies, $headers, $body),
				412, ['message' => 'CSRF check failed']);
			$this->assertUnchanged(self::USER, $path, $id, $etag);
		}

		$validHeaders = ['requesttoken: ' . $token];
		$wrongAccount = json_encode([
			'content' => 'new text',
			'expectedVersion' => $etag,
			'path' => $path,
			'expectedUser' => self::OTHER,
		], JSON_THROW_ON_ERROR);
		$this->assertError($this->browserRequest('PUT', $route, $cookies, $validHeaders, $wrongAccount),
			409, ['code' => 'account_mismatch', 'message' => 'You are now signed in as a different user', 'userId' => self::USER]);
		$this->assertUnchanged(self::USER, $path, $id, $etag);

		$control = $this->browserRequest('PUT', $route, $cookies, $validHeaders, $body);
		$this->assertSame(200, $control['status'], 'A live session with a valid token must save');
		$updated = Harness::davProps(self::USER, $path);
		$this->assertSame($control['json']['version'], $updated['etag']);
		$this->assertNotSame($etag, $updated['etag']);

		$logout = $this->browserRequest('GET', '/index.php/logout', $control['cookies'], $validHeaders);
		$this->assertSame(303, $logout['status']);
		$this->assertSame(self::USER, $logout['headers']['x-user-id'] ?? null);
		// Replay the old cookie jar and token after server-side session invalidation.
		$this->assertError($this->browserRequest('PUT', $route, $control['cookies'], $validHeaders,
			Harness::saveBody('later text', $updated['etag'], $path)),
			401, ['message' => 'Current user is not logged in']);
		$this->assertUnchanged(self::USER, $path, $id, $updated['etag'], 'new text');
	}

	public function testFailedStorageWriteReturnsSafeErrorAndReleasesLocks(): void {
		[$id, $etag, $path] = Harness::newFile(self::USER);
		$marker = Harness::env('GONQ_PAUSE_DIR') . '/fail-storage-write';
		$this->assertNotFalse(file_put_contents($marker, 'files' . $path));
		try {
			$this->assertError(Harness::save(self::USER, $id, 'new text', $etag, $path),
				500, ['code' => 'write_failed', 'message' => 'The file could not be written; your draft is unchanged']);
			$this->assertUnchanged(self::USER, $path, $id, $etag);
		} finally {
			unlink($marker);
		}

		$retry = Harness::save(self::USER, $id, 'new text', $etag, $path);
		$this->assertSame(200, $retry['status'], 'Retry after storage recovery must succeed');
		$this->assertUnchanged(self::USER, $path, $id, $retry['json']['version'], 'new text');
	}

	private function assertError(array $response, int $status, array $error): void {
		$this->assertSame($status, $response['status']);
		$this->assertTrue($error === $response['json'], 'Expected only the public error fields');
	}

	private function assertUnchanged(string $user, string $path, int $id, string $etag, string $content = "# start\n"): void {
		$this->assertSame(['fileId' => $id, 'etag' => $etag], Harness::davProps($user, $path));
		$this->assertTrue($content === Harness::davGet($user, $path), 'Persisted document bytes differ');
	}

	private function pageToken(string $body): string {
		$this->assertSame(1, preg_match('/data-requesttoken="([^"]+)"/', $body, $match), 'Missing page CSRF token');
		return html_entity_decode($match[1], ENT_QUOTES, 'UTF-8');
	}

	/** Browser-style requests use cookies only, with redirects disabled to inspect the original response. */
	private function browserRequest(string $method, string $path, array $cookies, array $headers = [], ?string $body = null): array {
		$ch = curl_init(Harness::url() . $path);
		$headers[] = 'Accept: application/json';
		if ($method === 'PUT') {
			$headers[] = 'Content-Type: application/json';
		}
		curl_setopt_array($ch, [
			CURLOPT_CUSTOMREQUEST => $method,
			CURLOPT_COOKIEFILE => '',
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_HEADER => true,
			CURLOPT_HTTPHEADER => $headers,
			CURLOPT_TIMEOUT => 60,
		]);
		foreach ($cookies as $cookie) {
			curl_setopt($ch, CURLOPT_COOKIELIST, $cookie);
		}
		if ($body !== null) {
			curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
		}
		$result = Harness::result($ch, (string)curl_exec($ch));
		return $result + ['cookies' => curl_getinfo($ch, CURLINFO_COOKIELIST)];
	}
}
