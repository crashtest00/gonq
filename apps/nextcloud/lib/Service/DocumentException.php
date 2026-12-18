<?php

declare(strict_types=1);

/**
 * Failure of a Gonq open/save with the HTTP status and machine code the controller returns.
 * Carries optional `details` (e.g. the current content/version on a conflict) so a client can keep its draft
 * and offer the user a merge instead of losing data.
 */

namespace OCA\Gonq\Service;

class DocumentException extends \RuntimeException {
	public const NOT_FOUND = 'not_found';
	public const IDENTITY_CHANGED = 'identity_changed';
	public const FORBIDDEN = 'forbidden';
	public const CONFLICT = 'conflict';
	public const LOCKED = 'locked';
	public const BAD_REQUEST = 'bad_request';
	public const UNSUPPORTED = 'unsupported_type';
	public const ACCOUNT_CHANGED = 'account_changed';
	public const INVALID_ENCODING = 'invalid_encoding';
	public const UNAVAILABLE = 'storage_unavailable';
	public const TOO_LARGE = 'too_large';

	/** @param array<string,mixed> $details */
	public function __construct(
		public readonly int $status,
		public readonly string $errorCode,
		string $message,
		public readonly array $details = [],
	) {
		parent::__construct($message);
	}
}
