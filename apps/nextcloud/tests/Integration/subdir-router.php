<?php

declare(strict_types=1);

/**
 * Router script for a second PHP built-in server that plays "a reverse proxy mounting Nextcloud at /cloud": it strips
 * the /cloud prefix and runs the matching Nextcloud script or static file, while the instance (started with
 * GONQ_WEBROOT=/cloud, see scripts/run-tests.sh) has overwritewebroot=/cloud and so generates /cloud/... URLs.
 */

$root = getenv('NEXTCLOUD_ROOT');
$prefix = '/cloud';
$full = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
if ($full !== $prefix && !str_starts_with($full, $prefix . '/')) {
	http_response_code(404);
	echo 'not under ' . $prefix;
	return true;
}
$path = substr($full, strlen($prefix)) ?: '/';
$query = parse_url($_SERVER['REQUEST_URI'], PHP_URL_QUERY);

if (preg_match('#^(.*?\.php)(/.*)?$#', $path, $m)) {
	$script = $m[1];
	$_SERVER['PATH_INFO'] = $m[2] ?? '';
} else {
	$file = realpath($root . $path);
	if ($file !== false && is_file($file) && str_starts_with($file, $root . '/')) {
		$types = ['js' => 'text/javascript', 'css' => 'text/css', 'svg' => 'image/svg+xml', 'json' => 'application/json'];
		header('Content-Type: ' . ($types[pathinfo($file, PATHINFO_EXTENSION)] ?? 'application/octet-stream'));
		readfile($file);
		return true;
	}
	$script = '/index.php';
	$_SERVER['PATH_INFO'] = $path;
}
$_SERVER['REQUEST_URI'] = $path . ($query !== null && $query !== '' ? '?' . $query : '');
$_SERVER['SCRIPT_NAME'] = $script;
$_SERVER['PHP_SELF'] = $script . $_SERVER['PATH_INFO'];
$_SERVER['SCRIPT_FILENAME'] = $root . $script;
chdir(dirname($_SERVER['SCRIPT_FILENAME']));
require $_SERVER['SCRIPT_FILENAME'];
return true;
