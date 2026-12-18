<?php

declare(strict_types=1);

/**
 * Authenticated JSON API of Gonq: GET /apps/gonq/api/v1/files/{fileId} (open) and PUT the same URL (explicit save).
 * Both routes check the expected account against the session UID before resolving files.
 * Errors are `{code, message, ...details}` with the status from DocumentException; a 409 carries `current`
 * (content, version, permissions) so the client keeps its draft and can merge.
 */

namespace OCA\Gonq\Controller;

use OCA\Gonq\Service\DocumentException;
use OCA\Gonq\Service\DocumentService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\Files\GenericFileException;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\Files\StorageNotAvailableException;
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
	public function read(mixed $fileId, mixed $path = null, mixed $expectedUser = null): JSONResponse {
		return $this->run($expectedUser, fn (string $uid) => $this->documents->read($uid, $this->fileId($fileId), $this->path($path)));
	}

	#[NoAdminRequired]
	public function save(mixed $fileId, mixed $content = null, mixed $expectedVersion = null, mixed $path = null, mixed $expectedUser = null): JSONResponse {
		return $this->run($expectedUser, function (string $uid) use ($fileId, $content, $expectedVersion, $path): array {
			if (!is_string($content) || !is_string($expectedVersion)) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'content and expectedVersion must be strings');
			}
			return $this->documents->save($uid, $this->fileId($fileId), $this->path($path), $content, $expectedVersion);
		});
	}

	private function fileId(mixed $value): int {
		$id = (is_string($value) || is_int($value))
			? filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]])
			: false;
		// Nextcloud merges JSON into the named parameters, including route parameters.
		if ($id === false || (string)$value !== basename((string)$this->request->getPathInfo())) {
			throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Invalid file id');
		}
		return $id;
	}

	private function path(mixed $path): ?string {
		if ($path !== null && (!is_string($path) || str_contains($path, "\0") || preg_match('~(?:^|/)\.{1,2}(?:/|$)~', $path))) {
			throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Invalid file path');
		}
		return $path;
	}

	private function run(mixed $expectedUser, callable $op): JSONResponse {
		$user = $this->session->getUser();
		if ($user === null) {
			return new JSONResponse(['code' => 'unauthorized', 'message' => 'Not signed in'], 401);
		}
		try {
			$uid = $user->getUID();
			if ($expectedUser !== null && !is_string($expectedUser)) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'expectedUser must be a string');
			}
			if ($expectedUser !== null && $expectedUser !== $uid) {
				throw new DocumentException(409, DocumentException::ACCOUNT_CHANGED, 'You are now signed in as a different user', ['userId' => $uid]);
			}
			return new JSONResponse($op($uid));
		} catch (DocumentException $e) {
			$res = new JSONResponse(['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->details, $e->status);
			if ($e->status === 423) {
				$res->addHeader('Retry-After', '1');
			}
			return $res;
		} catch (NotFoundException) {
			return new JSONResponse(['code' => DocumentException::NOT_FOUND, 'message' => 'File not found'], 404);
		} catch (NotPermittedException) {
			return new JSONResponse(['code' => DocumentException::FORBIDDEN, 'message' => 'Permission denied'], 403);
		} catch (StorageNotAvailableException | GenericFileException) {
			return new JSONResponse(['code' => DocumentException::UNAVAILABLE, 'message' => 'The file could not be accessed'], 503);
		}
	}
}
