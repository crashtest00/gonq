<?php

declare(strict_types=1);

/**
 * Registers Dav\FreshIfMatchPlugin on every Sabre server Nextcloud builds.
 */

namespace OCA\Gonq\Listener;

use OCA\DAV\Events\SabrePluginAddEvent;
use OCA\Gonq\Dav\FreshIfMatchPlugin;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;

/** @template-implements IEventListener<SabrePluginAddEvent> */
class AddDavPluginListener implements IEventListener {
	public function handle(Event $event): void {
		if ($event instanceof SabrePluginAddEvent) {
			$event->getServer()->addPlugin(new FreshIfMatchPlugin());
		}
	}
}
