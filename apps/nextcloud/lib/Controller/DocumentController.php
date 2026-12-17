<?php

declare(strict_types=1);

/**
 * Authenticated JSON API of Gonq: GET /apps/gonq/api/v1/files/{fileId} (open) and PUT the same URL (explicit save).
 * Errors are `{code, message, ...details}` with the status from DocumentException; a 409 carries `current`
 * (content, version, permissions) so the client keeps its draft and can merge.
 */

namespace OCA\Gonq\Controller;

use OCA\Gonq\Service\DocumentException;
use OCA\Gonq\Service\DocumentService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use OCP\IUserSession;

class DocumentController extends Controller {
	public function __construct(
		string $appName,
		IRequest $request,
		private DocumentService $documents,
		private IUserSession $session,
	) {
		parent::__construct($appName, $request);
	}

	#[NoAdminRequired]
	public function read(int $fileId, ?string $path = null): JSONResponse {
		return $this->run(fn (string $uid) => $this->documents->read($uid, $fileId, $path));
	}

	#[NoAdminRequired]
	public function save(int $fileId, string $content = '', string $expectedVersion = '', ?string $path = null): JSONResponse {
		return $this->run(fn (string $uid) => $this->documents->save($uid, $fileId, $path, $content, $expectedVersion));
	}

	private function run(callable $op): JSONResponse {
		$user = $this->session->getUser();
		if ($user === null) {
			return new JSONResponse(['code' => 'unauthorized', 'message' => 'Not signed in'], 401);
		}
		try {
			return new JSONResponse($op($user->getUID()));
		} catch (DocumentException $e) {
			$res = new JSONResponse(['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->details, $e->status);
			if ($e->status === 423) {
				$res->addHeader('Retry-After', '1');
			}
			return $res;
		}
	}
}
