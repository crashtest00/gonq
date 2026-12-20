<?php

declare(strict_types=1);

/**
 * Test-only app: registers PauseDavWriteListener so the integration tests can hold a DAV PUT right after
 * Sabre checked its If-Match and before it writes (the window the 35.0.4 race lives in).
 * Also injects a targeted write failure at the storage boundary for the negative save tests.
 */

namespace OCA\GonqTestHooks\AppInfo;

use OC\Files\Filesystem;
use OC\Files\Storage\Wrapper\Wrapper;
use OCA\GonqTestHooks\Listener\PauseDavWriteListener;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\Files\Events\Node\BeforeNodeWrittenEvent;
use OCP\IConfig;
use OCP\Server;

class Application extends App implements IBootstrap {
	public function __construct() {
		parent::__construct('gonq_testhooks');
	}

	public function register(IRegistrationContext $context): void {
		$context->registerEventListener(BeforeNodeWrittenEvent::class, PauseDavWriteListener::class);
	}

	public function boot(IBootContext $context): void {
		if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'PUT'
			|| !str_contains($_SERVER['REQUEST_URI'] ?? '', '/apps/gonq/api/v1/files/')) {
			return;
		}
		$dir = Server::get(IConfig::class)->getSystemValueString('gonq_pause_dir', '');
		$marker = $dir . '/fail-storage-write';
		if ($dir === '' || !is_file($marker)) {
			return;
		}
		$target = file_get_contents($marker);
		Filesystem::addStorageWrapper('gonq_test_write_failure', static function ($mount, $storage) use ($target) {
			return new class (['storage' => $storage], $target) extends Wrapper {
				public function __construct(array $parameters, private string|false $target) {
					parent::__construct($parameters);
				}

				public function file_put_contents(string $path, mixed $data): int|float|false {
					return $path === $this->target ? false : parent::file_put_contents($path, $data);
				}
			};
		});
	}
}
