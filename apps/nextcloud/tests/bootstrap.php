<?php

declare(strict_types=1);

/**
 * PHPUnit bootstrap for the Gonq tests: loads Nextcloud's class autoloader from $NEXTCLOUD_ROOT (a Nextcloud 35.0.4
 * tree; scripts/run-tests.sh sets it) and maps OCA\Gonq\ to ../lib and OCA\Gonq\Tests\ to this directory. Does not boot Nextcloud.
 */

$root = getenv('NEXTCLOUD_ROOT') ?: '';
if ($root === '' || !is_file($root . '/lib/composer/autoload.php')) {
	fwrite(STDERR, "Set NEXTCLOUD_ROOT to a Nextcloud 35.0.4 tree (see apps/nextcloud/scripts/run-tests.sh)\n");
	exit(2);
}
require $root . '/lib/composer/autoload.php';
require $root . '/3rdparty/autoload.php';

spl_autoload_register(static function (string $class): void {
	$tests = 'OCA\\Gonq\\Tests\\';
	if (str_starts_with($class, $tests)) {
		$file = __DIR__ . '/' . str_replace('\\', '/', substr($class, strlen($tests))) . '.php';
		if (is_file($file)) {
			require $file;
		}
		return;
	}
	$prefix = 'OCA\\Gonq\\';
	if (str_starts_with($class, $prefix)) {
		$file = dirname(__DIR__) . '/lib/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
		if (is_file($file)) {
			require $file;
		}
	}
});
