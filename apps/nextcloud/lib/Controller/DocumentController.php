<?php

declare(strict_types=1);

/**
 * Authenticated JSON API of Gonq: GET /apps/gonq/api/v1/files/{fileId} (open) and PUT the same URL (explicit save).
 * All routes compare the expected account with the authenticated UID before calling the document service.
 * The image route serves a bounded raster attachment for an account-bound document.
 * Errors are `{code, message, ...details}` with the status from DocumentException; a version conflict carries `current`
 * (content, version, permissions) so the client keeps its draft and can merge.
 */

namespace OCA\Gonq\Controller;

use OCA\Gonq\Service\DocumentException;
use OCA\Gonq\Service\DocumentService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\Files\ForbiddenException;
use OCP\Files\GenericFileException;
use OCP\Files\InvalidPathException;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\Files\StorageNotAvailableException;
use OCP\IRequest;
use OCP\IUserSession;
use OCP\Lock\LockedException;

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
		return $this->run($expectedUser, $fileId, $path,
			fn (string $uid, int $id) => $this->documents->read($uid, $id, $path));
	}

	#[NoAdminRequired]
	public function save(mixed $fileId, mixed $content = null, mixed $expectedVersion = '', mixed $path = null, mixed $expectedUser = null): JSONResponse {
		return $this->run($expectedUser, $fileId, $path, function (string $uid, int $id) use ($path, $content, $expectedVersion) {
			if (!is_string($content) || !is_string($expectedVersion)) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Invalid content or expectedVersion');
			}
			return $this->documents->save($uid, $id, $path, $content, $expectedVersion);
		});
	}

	#[NoAdminRequired]
	public function image(mixed $fileId, mixed $path = null, mixed $expectedUser = null, mixed $src = null): Response {
		$response = $this->run($expectedUser, $fileId, $path, function (string $uid, int $id) use ($path, $expectedUser, $src) {
			if ($expectedUser === null || !is_string($path) || trim($path, '/') === '' || !is_string($src)) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Expected account, opened path and image source are required');
			}
			$image = $this->documents->readImage($uid, $id, $path, $src);
			return new DataDownloadResponse($image['bytes'], 'image', $image['type']);
		});
		$response->addHeader('Cache-Control', 'private, no-store');
		$response->addHeader('X-Content-Type-Options', 'nosniff');
		return $response;
	}

	private function run(mixed $expectedUser, mixed $fileId, mixed $path, callable $op): Response {
		$user = $this->session->getUser();
		if ($user === null) {
			return new JSONResponse(['code' => 'unauthorized', 'message' => 'Not signed in'], 401);
		}
		$uid = $user->getUID();
		try {
			if ($expectedUser !== null && !is_string($expectedUser)) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Invalid expectedUser');
			}
			if ($expectedUser !== null && $expectedUser !== $uid) {
				throw new DocumentException(409, 'account_mismatch', 'You are now signed in as a different user', ['userId' => $uid]);
			}
			$id = (is_string($fileId) || is_int($fileId))
				? filter_var($fileId, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]])
				: false;
			if ($id === false || ($path !== null && (!is_string($path) || str_contains($path, "\0")))) {
				throw new DocumentException(400, DocumentException::BAD_REQUEST, 'Invalid file id or path');
			}
			$result = $op($uid, $id);
			return $result instanceof Response ? $result : new JSONResponse($result);
		} catch (DocumentException $e) {
			$res = new JSONResponse(['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->details, $e->status);
			if ($e->status === 423) {
				$res->addHeader('Retry-After', '1');
			}
			return $res;
		} catch (NotFoundException | InvalidPathException) {
			return new JSONResponse(['code' => 'not_found', 'message' => 'File not found'], 404);
		} catch (NotPermittedException | ForbiddenException) {
			return new JSONResponse(['code' => 'forbidden', 'message' => 'File access denied'], 403);
		} catch (StorageNotAvailableException | GenericFileException) {
			return new JSONResponse(['code' => 'storage_unavailable', 'message' => 'File storage is unavailable'], 503);
		} catch (LockedException) {
			$res = new JSONResponse(['code' => 'locked', 'message' => 'The file is busy'], 423);
			$res->addHeader('Retry-After', '1');
			return $res;
		}
	}
}
