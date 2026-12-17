<?php

declare(strict_types=1);

/**
 * Test-only: while the file `<gonq_pause_dir>/pause-dav` exists, a DAV request about to write a file creates
 * `<gonq_pause_dir>/dav-paused` and waits (max 30 s) for `<gonq_pause_dir>/dav-release`. Writes that are not
 * DAV requests (Gonq's own saves) are never paused.
 */

namespace OCA\GonqTestHooks\Listener;

use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Files\Events\Node\BeforeNodeWrittenEvent;
use OCP\IConfig;

/** @template-implements IEventListener<BeforeNodeWrittenEvent> */
class PauseDavWriteListener implements IEventListener {
	public function __construct(private IConfig $config) {
	}

	public function handle(Event $event): void {
		if (!$event instanceof BeforeNodeWrittenEvent || !str_contains($_SERVER['REQUEST_URI'] ?? '', '/remote.php/dav')) {
			return;
		}
		$dir = $this->config->getSystemValueString('gonq_pause_dir', '');
		if ($dir === '' || !is_file($dir . '/pause-dav')) {
			return;
		}
		touch($dir . '/dav-paused');
		$until = microtime(true) + 30;
		while (!is_file($dir . '/dav-release') && microtime(true) < $until) {
			usleep(20_000);
		}
	}
}
