<?php

declare(strict_types=1);

/**
 * Integration tests against a disposable Nextcloud 35.0.4 (SQLite): open, real saves, stale version, overlapping
 * Gonq saves, DAV PUT versus Gonq save (the release gate: no writer may silently overwrite a different version),
 * identity change, permission revoke to read-only, and enabling/disabling the app.
 */

namespace OCA\Gonq\Tests\Integration;

use PHPUnit\Framework\TestCase;

class GonqServerTest extends TestCase {
	/** Rounds of each randomized race; raise with GONQ_RACE_ROUNDS for a longer soak. */
	private int $rounds;

	public static function setUpBeforeClass(): void {
		Harness::createUser('alice');
		Harness::createUser('bob');
	}

	protected function setUp(): void {
		$this->rounds = (int)(getenv('GONQ_RACE_ROUNDS') ?: 15);
	}

	public function testOpenReturnsContentIdVersionAndPermissions(): void {
		[$id, $etag, $path] = Harness::newFile('alice', "# hello\n");
		$r = Harness::open('alice', $id, $path);
		$this->assertSame(200, $r['status']);
		$this->assertSame($id, $r['json']['fileId']);
		$this->assertSame("# hello\n", $r['json']['content']);
		$this->assertSame($etag, $r['json']['version']);
		$this->assertSame($path, $r['json']['path']);
		$this->assertTrue($r['json']['permissions']['read']);
		$this->assertTrue($r['json']['permissions']['update']);
	}

	public function testPageLoadsTheBuiltEditorWithRuntimeSettingsAndTheAssetsAreServed(): void {
		[$id] = Harness::newFile('alice');
		$page = Harness::http('GET', '/index.php/apps/gonq/f/' . $id, 'alice');
		$this->assertSame(200, $page['status'], $page['body']);
		$html = $page['body'];
		$this->assertMatchesRegularExpression('#data-file-id="' . $id . '"#', $html);
		$this->assertStringContainsString('data-user-id="alice"', $html);
		$this->assertStringContainsString('data-display-name="alice"', $html);
		$this->assertStringContainsString('data-file-url="' . Harness::gonqPath($id) . '"', $html);
		$this->assertMatchesRegularExpression('#<script type="module" nonce="[^"]+" src="[^"]*/dist/assets/gonq-editor\.js[^"]*"#', $html);
		$this->assertMatchesRegularExpression('#<link rel="stylesheet" href="[^"]*/dist/assets/gonq-editor\.css#', $html);
		foreach (['gonq-editor.js', 'gonq-editor.css'] as $asset) {
			$ch = curl_init(Harness::url() . '/custom_apps/gonq/dist/assets/' . $asset);
			curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
			curl_exec($ch);
			$this->assertSame(200, curl_getinfo($ch, CURLINFO_RESPONSE_CODE), $asset);
		}
	}

	public function testOpenRequiresAuthenticationAndHidesOtherUsersFiles(): void {
		[$id] = Harness::newFile('alice');
		$ch = curl_init(Harness::url() . Harness::gonqPath($id));
		curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => ['OCS-APIRequest: true']]);
		curl_exec($ch);
		$this->assertContains(curl_getinfo($ch, CURLINFO_RESPONSE_CODE), [401, 403, 302]);
		$this->assertSame(404, Harness::open('bob', $id)['status']);
	}

	public function testNonMarkdownFileIsRejected(): void {
		Harness::davPut('alice', '/plain.bin', 'x');
		$id = Harness::davProps('alice', '/plain.bin')['fileId'];
		$this->assertSame(415, Harness::open('alice', $id)['status']);
	}

	public function testRealSaveWritesFileAndVersionMatchesDav(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		$r = Harness::save('alice', $id, "# saved ü\n", $etag, $path);
		$this->assertSame(200, $r['status'], $r['body']);
		$this->assertSame("# saved ü\n", Harness::davGet('alice', $path));
		$props = Harness::davProps('alice', $path);
		$this->assertNotSame($etag, $props['etag']);
		$this->assertSame($props['etag'], $r['json']['version']);
		// the returned version is usable for the next save, and the file id is unchanged
		$this->assertSame(200, Harness::save('alice', $id, '', $r['json']['version'], $path)['status']);
		$this->assertSame($id, Harness::davProps('alice', $path)['fileId']);
		$this->assertSame('', Harness::davGet('alice', $path));
		$this->assertSame('', Harness::open('alice', $id, $path)['json']['content']);
	}

	public function testStaleVersionIsConflictWithCurrentAndFileUntouched(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		$this->assertSame(204, Harness::davPut('alice', $path, "# dav edit\n", $etag)['status']);
		$r = Harness::save('alice', $id, "# my draft\n", $etag, $path);
		$this->assertSame(409, $r['status']);
		$this->assertSame('conflict', $r['json']['code']);
		$this->assertSame("# dav edit\n", $r['json']['current']['content']);
		$this->assertSame(Harness::davProps('alice', $path)['etag'], $r['json']['current']['version']);
		$this->assertSame("# dav edit\n", Harness::davGet('alice', $path));
	}

	public function testMissingVersionIsBadRequestAndWritesNothing(): void {
		[$id, , $path] = Harness::newFile('alice');
		$r = Harness::http('PUT', Harness::gonqPath($id), 'alice', ['Content-Type' => 'application/json'], '{"content":"x"}');
		$this->assertSame(400, $r['status']);
		$this->assertSame("# start\n", Harness::davGet('alice', $path));
	}

	public function testOverlappingGonqSavesFromTwoClientsNeverBothWin(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		for ($i = 0; $i < $this->rounds; $i++) {
			$res = Harness::runParallel([
				'a' => Harness::saveHandle('alice', $id, "A$i\n", $etag, $path),
				'b' => Harness::saveHandle('alice', $id, "B$i\n", $etag, $path),
			]);
			$won = array_keys(array_filter($res, fn ($r) => $r['status'] === 200));
			$this->assertCount(1, $won, "round $i: exactly one overlapping save may win: " . json_encode(array_column($res, 'status')));
			$loser = $res[$won[0] === 'a' ? 'b' : 'a'];
			$this->assertContains($loser['status'], [409, 423], "round $i loser");
			$expected = strtoupper($won[0]) . "$i\n";
			$this->assertSame($expected, Harness::davGet('alice', $path), "round $i: the surviving content is the winner's");
			$etag = $res[$won[0]]['json']['version'];
		}
	}

	/** Release gate, deterministic: a DAV PUT held between its If-Match check and its write, Gonq saves meanwhile. */
	public function testGateDavPutPausedAfterPreconditionVersusGonqSave(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		$dir = Harness::env('GONQ_PAUSE_DIR');
		@unlink("$dir/dav-paused");
		@unlink("$dir/dav-release");
		touch("$dir/pause-dav");
		try {
			$mh = curl_multi_init();
			$dav = Harness::davPutHandle('alice', $path, "DAV\n", $etag);
			curl_multi_add_handle($mh, $dav);
			$this->pump($mh, fn () => is_file("$dir/dav-paused"), 20, 'the DAV PUT never reached its write');
			$this->assertFileExists("$dir/dav-paused");

			$gonq = Harness::saveHandle('alice', $id, "GONQ\n", $etag, $path);
			curl_multi_add_handle($mh, $gonq);
			$until = microtime(true) + 0.8; // let the Gonq save run into the held DAV request
			$this->pump($mh, fn () => microtime(true) >= $until, 5, '');
			touch("$dir/dav-release");
			$this->pump($mh, fn () => false, 30, '');

			$d = Harness::result($dav, (string)curl_multi_getcontent($dav));
			$g = Harness::result($gonq, (string)curl_multi_getcontent($gonq));
		} finally {
			@unlink("$dir/pause-dav");
			@unlink("$dir/dav-release");
			@unlink("$dir/dav-paused");
		}
		$final = Harness::davGet('alice', $path);
		$this->assertFalse(in_array($d['status'], [200, 201, 204], true) && $g['status'] === 200,
			"SILENT OVERWRITE: DAV PUT {$d['status']} and Gonq save {$g['status']} both succeeded from the same base version; final content: " . json_encode($final));
		if ($g['status'] === 200) {
			$this->assertSame("GONQ\n", $final);
			$this->assertContains($d['status'], [412, 423]);
		} else {
			$this->assertContains($g['status'], [409, 423]);
			$this->assertSame(204, $d['status']);
			$this->assertSame("DAV\n", $final);
		}
	}

	/** Release gate, randomized: parallel DAV PUT (If-Match) and Gonq save from the same base; exactly one must succeed. */
	public function testGateDavPutVersusGonqSaveNeverBothSucceed(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		for ($i = 0; $i < $this->rounds; $i++) {
			$res = Harness::runParallel([
				'dav' => Harness::davPutHandle('alice', $path, "DAV$i\n", $etag),
				'gonq' => Harness::saveHandle('alice', $id, "GONQ$i\n", $etag, $path),
			]);
			$davOk = in_array($res['dav']['status'], [200, 201, 204], true);
			$gonqOk = $res['gonq']['status'] === 200;
			$this->assertNotSame($davOk, $gonqOk, "round $i: DAV {$res['dav']['status']}, Gonq {$res['gonq']['status']}");
			$this->assertSame($davOk ? "DAV$i\n" : "GONQ$i\n", Harness::davGet('alice', $path), "round $i: content must be the winner's");
			$etag = Harness::davProps('alice', $path)['etag'];
		}
	}

	/** Release gate: two DAV PUTs with the same If-Match (the spike's finding) must not both succeed either. */
	public function testGateTwoDavPutsSameIfMatchNeverBothSucceed(): void {
		[, $etag, $path] = Harness::newFile('alice');
		$content = "# start\n";
		for ($i = 0; $i < $this->rounds; $i++) {
			$res = Harness::runParallel([
				'a' => Harness::davPutHandle('alice', $path, "A$i\n", $etag),
				'b' => Harness::davPutHandle('alice', $path, "B$i\n", $etag),
			]);
			$winners = array_keys(array_filter($res, fn ($r) => $r['status'] === 204));
			$this->assertLessThanOrEqual(1, count($winners), "round $i: both DAV PUTs returned 204 for the same If-Match");
			$winner = $winners[0] ?? null;
			$props = Harness::davProps('alice', $path);
			if ($winner === null) {
				// Both writers can lose when neither can upgrade its shared lock.
				$this->assertSame([423, 423], array_values(array_column($res, 'status')), "round $i: both writes must be locked");
				$this->assertSame($etag, $props['etag'], "round $i: lock contention must preserve the ETag");
			} else {
				$this->assertContains($res[$winner === 'a' ? 'b' : 'a']['status'], [412, 423], "round $i loser");
				$content = strtoupper($winner) . "$i\n";
			}
			$this->assertTrue($content === Harness::davGet('alice', $path), "round $i: persisted bytes differ");
			$etag = $props['etag'];
		}
	}

	public function testDeletedFileIsNotFoundAndDraftCanBeRetried(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		Harness::http('DELETE', Harness::davPath('alice', $path), 'alice');
		$r = Harness::save('alice', $id, "# draft\n", $etag, $path);
		$this->assertSame(404, $r['status']);
		$this->assertArrayHasKey('code', $r['json']);
	}

	public function testMovedFileIsRejectedWithoutWriting(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		$to = '/moved-' . bin2hex(random_bytes(3)) . '.md';
		$r = Harness::http('MOVE', Harness::davPath('alice', $path), 'alice', ['Destination' => Harness::url() . Harness::davPath('alice', $to)]);
		$this->assertContains($r['status'], [201, 204]);
		$save = Harness::save('alice', $id, "# draft\n", $etag, $path);
		$this->assertSame(404, $save['status']);
		$this->assertSame('identity_changed', $save['json']['code']);
		$this->assertSame("# start\n", Harness::davGet('alice', $to));
	}

	public function testReplacedFileAtSamePathIsRejected(): void {
		[$id, $etag, $path] = Harness::newFile('alice');
		Harness::http('DELETE', Harness::davPath('alice', $path), 'alice');
		$this->assertSame(201, Harness::davPut('alice', $path, "# replacement\n")['status']);
		$this->assertNotSame($id, Harness::davProps('alice', $path)['fileId']);
		$save = Harness::save('alice', $id, "# draft\n", $etag, $path);
		$this->assertSame(404, $save['status']);
		$this->assertSame("# replacement\n", Harness::davGet('alice', $path));
	}

	public function testPermissionRevokedToReadOnlyIsForbiddenAndFileUntouched(): void {
		[$id, , $path] = Harness::newFile('alice');
		$share = Harness::http('POST', '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', 'alice', ['Content-Type' => 'application/x-www-form-urlencoded'],
			http_build_query(['path' => $path, 'shareType' => 0, 'shareWith' => 'bob', 'permissions' => 19]));
		$this->assertSame(200, $share['status'], $share['body']);
		$shareId = $share['json']['ocs']['data']['id'];
		$open = Harness::open('bob', $id);
		$this->assertSame(200, $open['status'], $open['body']);
		$this->assertTrue($open['json']['permissions']['update']);
		$this->assertSame(200, Harness::save('bob', $id, "# bob v1\n", $open['json']['version'], $open['json']['path'])['status']);

		$upd = Harness::http('PUT', "/ocs/v2.php/apps/files_sharing/api/v1/shares/$shareId?format=json", 'alice', ['Content-Type' => 'application/x-www-form-urlencoded'], http_build_query(['permissions' => 1]));
		$this->assertSame(200, $upd['status'], $upd['body']);
		$re = Harness::open('bob', $id);
		$this->assertFalse($re['json']['permissions']['update']);
		$denied = Harness::save('bob', $id, "# bob v2\n", $re['json']['version'], $re['json']['path']);
		$this->assertSame(403, $denied['status']);
		$this->assertSame("# bob v1\n", Harness::davGet('alice', $path));

		Harness::http('DELETE', "/ocs/v2.php/apps/files_sharing/api/v1/shares/$shareId?format=json", 'alice');
		$this->assertSame(404, Harness::save('bob', $id, 'x', $re['json']['version'], $re['json']['path'])['status']);
	}

	public function testDisableAndEnableLeaveUserFilesUntouched(): void {
		[$id, $etag, $path] = Harness::newFile('alice', "# keep me\n");
		$this->assertSame(200, Harness::save('alice', $id, "# keep me too\n", $etag, $path)['status']);
		$before = Harness::davProps('alice', $path);

		Harness::occ(['app:disable', 'gonq']);
		try {
			$this->assertArrayNotHasKey('gonq', json_decode(Harness::occ(['app:list', '--output=json']), true)['enabled']);
			$this->assertSame(404, Harness::open('alice', $id)['status'], 'the API is gone while disabled');
			$this->assertSame("# keep me too\n", Harness::davGet('alice', $path));
			$this->assertSame($before, Harness::davProps('alice', $path), 'disabling changed the file or its version');
		} finally {
			Harness::occ(['app:enable', 'gonq']);
		}
		$this->assertSame($before, Harness::davProps('alice', $path), 'enabling changed the file or its version');
		$open = Harness::open('alice', $id, $path);
		$this->assertSame(200, $open['status']);
		$this->assertSame("# keep me too\n", $open['json']['content']);
	}

	public function testAppIsRegisteredAtVersionAndTargetsOnlyThisNextcloud(): void {
		$list = json_decode(Harness::occ(['app:list', '--output=json']), true);
		$this->assertSame('0.3.0', $list['enabled']['gonq']);
		$info = simplexml_load_file(dirname(__DIR__, 2) . '/appinfo/info.xml');
		$dep = $info->dependencies->nextcloud;
		$this->assertSame('35.0.4', (string)$dep['min-version']);
		$this->assertSame('35.0.4', (string)$dep['max-version']);
	}

	/** @param \CurlMultiHandle $mh */
	private function pump($mh, callable $until, int $maxSeconds, string $failure): void {
		$deadline = microtime(true) + $maxSeconds;
		do {
			curl_multi_exec($mh, $active);
			if ($until()) {
				return;
			}
			if ($active) {
				curl_multi_select($mh, 0.02);
			} else {
				usleep(20_000);
			}
		} while (microtime(true) < $deadline && ($active || !$until()));
		if ($failure !== '') {
			$this->fail($failure);
		}
	}
}
