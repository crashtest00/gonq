<?php

declare(strict_types=1);

/**
 * Routes of the Gonq app: the editor page for one file and the authenticated read/save and image API.
 * The save route is PUT on purpose NOT a DAV path: see lib/Service/DocumentService.php.
 */

$requirements = ['fileId' => '\d+'];

return [
	'routes' => [
		['name' => 'page#open', 'url' => '/f/{fileId}', 'verb' => 'GET', 'requirements' => $requirements],
		['name' => 'document#read', 'url' => '/api/v1/files/{fileId}', 'verb' => 'GET', 'requirements' => $requirements],
		['name' => 'document#image', 'url' => '/api/v1/files/{fileId}/image', 'verb' => 'GET', 'requirements' => $requirements],
		['name' => 'document#save', 'url' => '/api/v1/files/{fileId}', 'verb' => 'PUT', 'requirements' => $requirements],
	],
];
