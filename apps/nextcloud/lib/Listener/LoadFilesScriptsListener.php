<?php

declare(strict_types=1);

/**
 * Adds js/gonq-files-action.js (the "Open in Gonq" file action for Markdown files) to the Files app.
 */

namespace OCA\Gonq\Listener;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\Gonq\AppInfo\Application;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Util;

/** @template-implements IEventListener<LoadAdditionalScriptsEvent> */
class LoadFilesScriptsListener implements IEventListener {
	public function handle(Event $event): void {
		if (!$event instanceof LoadAdditionalScriptsEvent) {
			return;
		}
		Util::addScript(Application::APP_ID, 'gonq-files-action', 'files');
	}
}
