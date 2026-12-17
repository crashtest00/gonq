<?php

declare(strict_types=1);

/**
 * Test-only app: registers PauseDavWriteListener so the integration tests can hold a DAV PUT right after
 * Sabre checked its If-Match and before it writes (the window the 35.0.4 race lives in).
 */

namespace OCA\GonqTestHooks\AppInfo;

use OCA\GonqTestHooks\Listener\PauseDavWriteListener;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\Files\Events\Node\BeforeNodeWrittenEvent;

class Application extends App implements IBootstrap {
	public function __construct() {
		parent::__construct('gonq_testhooks');
	}

	public function register(IRegistrationContext $context): void {
		$context->registerEventListener(BeforeNodeWrittenEvent::class, PauseDavWriteListener::class);
	}

	public function boot(IBootContext $context): void {
	}
}
