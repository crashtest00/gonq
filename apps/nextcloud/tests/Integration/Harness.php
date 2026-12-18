<?php

declare(strict_types=1);

/**
 * Test helper for the integration tests: talks to the disposable Nextcloud 35.0.4 started by scripts/run-tests.sh
 * (env GONQ_URL, GONQ_SUBDIR_URL, NEXTCLOUD_ROOT, GONQ_PHP, GONQ_PAUSE_DIR, GONQ_ADMIN_PASS). Provides occ, users, parallel HTTP
 * requests (curl_multi), WebDAV helpers and the Gonq open/save calls.
 */

namespace OCA\Gonq\Tests\Integration;

final class Harness {
	/** @var array<string,string> uid => password */
	private static array $users = [];

	public static function env(string $name): string {
		$v = getenv($name);
		if ($v === false || $v === '') {
			throw new \RuntimeException("Environment variable $name is not set; run the tests through scripts/run-tests.sh");
		}
		return $v;
	}

	public static function url(): string {
		return rtrim(self::env('GONQ_URL'), '/');
	}

	/** @param list<string> $args */
	public static function occ(array $args, array $env = []): string {
		$cmd = array_merge([self::env('GONQ_PHP'), '-d', 'memory_limit=512M', self::env('NEXTCLOUD_ROOT') . '/occ'], $args);
		$proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, self::env('NEXTCLOUD_ROOT'), $env + getenv());
		$out = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
		$code = proc_close($proc);
		if ($code !== 0) {
			throw new \RuntimeException('occ ' . implode(' ', $args) . " failed ($code): $out");
		}
		return $out;
	}

	public static function createUser(string $uid): void {
		$pass = 'Pw-' . bin2hex(random_bytes(6));
		self::occ(['user:add', '--password-from-env', '--display-name=' . $uid, $uid], ['OC_PASS' => $pass]);
		self::$users[$uid] = $pass;
	}

	public static function password(string $uid): string {
		return $uid === 'admin' ? self::env('GONQ_ADMIN_PASS') : (self::$users[$uid] ?? throw new \RuntimeException("unknown user $uid"));
	}

	/**
	 * @param array<string,string> $headers
	 * @return array{status:int,headers:array<string,string>,body:string,json:?array}
	 */
	public static function http(string $method, string $path, string $user, array $headers = [], ?string $body = null, ?string $base = null): array {
		$ch = self::handle($method, $path, $user, $headers, $body, $base);
		$raw = curl_exec($ch);
		return self::result($ch, (string)$raw);
	}

	/** @param array<string,string> $headers  $base replaces the server URL (e.g. GONQ_SUBDIR_URL for the instance under /cloud) */
	public static function handle(string $method, string $path, string $user, array $headers = [], ?string $body = null, ?string $base = null): \CurlHandle {
		$ch = curl_init(($base ?? self::url()) . $path);
		$h = ['OCS-APIRequest: true'];
		foreach ($headers as $k => $v) {
			$h[] = "$k: $v";
		}
		curl_setopt_array($ch, [
			CURLOPT_CUSTOMREQUEST => $method,
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_HEADER => true,
			CURLOPT_USERPWD => $user . ':' . self::password($user),
			CURLOPT_HTTPHEADER => $h,
			CURLOPT_TIMEOUT => 60,
		]);
		if ($body !== null) {
			curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
		}
		return $ch;
	}

	public static function result(\CurlHandle $ch, string $raw): array {
		$size = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
		$headers = [];
		foreach (explode("\r\n", substr($raw, 0, $size)) as $line) {
			if (str_contains($line, ':')) {
				[$k, $v] = explode(':', $line, 2);
				$headers[strtolower(trim($k))] = trim($v);
			}
		}
		$body = substr($raw, $size);
		$json = json_decode($body, true);
		return ['status' => (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE), 'headers' => $headers, 'body' => $body, 'json' => is_array($json) ? $json : null];
	}

	/**
	 * Run the handles concurrently; $between is called repeatedly while they run (return true to stop calling it).
	 *
	 * @param array<string,\CurlHandle> $handles
	 * @return array<string,array>
	 */
	public static function runParallel(array $handles): array {
		$mh = curl_multi_init();
		foreach ($handles as $ch) {
			curl_multi_add_handle($mh, $ch);
		}
		do {
			$status = curl_multi_exec($mh, $active);
			if ($active) {
				curl_multi_select($mh, 0.05);
			}
		} while ($active && $status === CURLM_OK);
		$out = [];
		foreach ($handles as $k => $ch) {
			$out[$k] = self::result($ch, (string)curl_multi_getcontent($ch));
			curl_multi_remove_handle($mh, $ch);
		}
		curl_multi_close($mh);
		return $out;
	}

	public static function davPut(string $user, string $path, string $body, ?string $ifMatch = null): array {
		return self::http('PUT', self::davPath($user, $path), $user, $ifMatch !== null ? ['If-Match' => '"' . $ifMatch . '"'] : [], $body);
	}

	public static function davPutHandle(string $user, string $path, string $body, ?string $ifMatch): \CurlHandle {
		return self::handle('PUT', self::davPath($user, $path), $user, $ifMatch !== null ? ['If-Match' => '"' . $ifMatch . '"'] : [], $body);
	}

	public static function davGet(string $user, string $path): string {
		return self::http('GET', self::davPath($user, $path), $user)['body'];
	}

	/** @return array{fileId:int,etag:string} */
	public static function davProps(string $user, string $path): array {
		$r = self::http('PROPFIND', self::davPath($user, $path), $user, ['Depth' => '0'],
			'<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/><d:getetag/></d:prop></d:propfind>');
		if (!preg_match('/<oc:fileid>(\d+)</', $r['body'], $id) || !preg_match('/<d:getetag>&quot;([0-9a-f]+)&quot;/', $r['body'], $et)) {
			throw new \RuntimeException("PROPFIND $path failed: " . $r['status'] . ' ' . $r['body']);
		}
		return ['fileId' => (int)$id[1], 'etag' => $et[1]];
	}

	public static function davPath(string $user, string $path): string {
		return '/remote.php/dav/files/' . rawurlencode($user) . '/' . ltrim($path, '/');
	}

	public static function gonqPath(int $fileId, ?string $path = null): string {
		return '/index.php/apps/gonq/api/v1/files/' . $fileId . ($path !== null ? '?path=' . rawurlencode($path) : '');
	}

	public static function open(string $user, int $fileId, ?string $path = null): array {
		return self::http('GET', self::gonqPath($fileId, $path), $user);
	}

	public static function saveBody(string $content, string $version, ?string $path): string {
		return json_encode(['content' => $content, 'expectedVersion' => $version] + ($path !== null ? ['path' => $path] : []), JSON_THROW_ON_ERROR);
	}

	public static function save(string $user, int $fileId, string $content, string $version, ?string $path): array {
		return self::http('PUT', self::gonqPath($fileId), $user, ['Content-Type' => 'application/json'], self::saveBody($content, $version, $path));
	}

	public static function saveHandle(string $user, int $fileId, string $content, string $version, ?string $path): \CurlHandle {
		return self::handle('PUT', self::gonqPath($fileId), $user, ['Content-Type' => 'application/json'], self::saveBody($content, $version, $path));
	}

	/** Create a fresh Markdown file for $user and return [fileId, etag, path]. */
	public static function newFile(string $user, string $content = "# start\n"): array {
		$path = '/doc-' . bin2hex(random_bytes(4)) . '.md';
		$r = self::davPut($user, $path, $content);
		if ($r['status'] !== 201) {
			throw new \RuntimeException('could not create file: ' . $r['status'] . $r['body']);
		}
		$p = self::davProps($user, $path);
		return [$p['fileId'], $p['etag'], $path];
	}
}

