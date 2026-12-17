<?php

declare(strict_types=1);

/**
 * App bootstrap for Gonq: registers the Files listener that loads the "Open in Gonq" action script and the DAV If-Match guard.
 * The app owns no database tables, no repair steps and no files, so enabling, disabling or removing
 * it leaves every user file untouched.
 */

namespace OCA\Gonq\AppInfo;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\DAV\Events\SabrePluginAddEvent;
use OCA\Gonq\Listener\AddDavPluginListener;
use OCA\Gonq\Listener\LoadFilesScriptsListener;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;

class Application extends App implements IBootstrap {
	public const APP_ID = 'gonq';

	public function __construct() {
		parent::__construct(self::APP_ID);
	}

	public function register(IRegistrationContext $context): void {
		$context->registerEventListener(LoadAdditionalScriptsEvent::class, LoadFilesScriptsListener::class);
		$context->registerEventListener(SabrePluginAddEvent::class, AddDavPluginListener::class);
	}

	public function boot(IBootContext $context): void {
	}
}
