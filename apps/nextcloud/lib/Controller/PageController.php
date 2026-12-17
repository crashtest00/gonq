<?php

declare(strict_types=1);

/**
 * Serves /apps/gonq/f/{fileId}, the page the "Open in Gonq" action navigates to (templates/main.php).
 */

namespace OCA\Gonq\Controller;

use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;

class PageController extends Controller {
	public function __construct(string $appName, IRequest $request) {
		parent::__construct($appName, $request);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function open(int $fileId): TemplateResponse {
		return new TemplateResponse($this->appName, 'main', ['fileId' => $fileId]);
	}
}
