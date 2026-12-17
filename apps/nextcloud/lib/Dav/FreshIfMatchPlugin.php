<?php

declare(strict_types=1);

/**
 * Sabre plugin that makes a DAV PUT honour its own If-Match header at the moment it matters.
 *
 * Nextcloud 35.0.4 compares If-Match against the ETag its DAV node memoized BEFORE the request took the file's
 * lock, so two concurrent PUTs with the same If-Match can both return 204 (and a PUT can silently overwrite a Gonq
 * save made in between). On `beforeWriteContent` the request already holds the shared lock (OCA\DAV LockPlugin), so
 * no writer can finish a write until this request does; re-reading the ETag from the storage cache here and
 * answering 412 on a mismatch closes the gap. It only ever rejects requests whose own precondition is false.
 */

namespace OCA\Gonq\Dav;

use OCA\DAV\Connector\Sabre\File;
use Sabre\DAV\Exception\PreconditionFailed;
use Sabre\DAV\INode;
use Sabre\DAV\Server;
use Sabre\DAV\ServerPlugin;

class FreshIfMatchPlugin extends ServerPlugin {
	private Server $server;

	public function initialize(Server $server): void {
		$this->server = $server;
		$server->on('beforeWriteContent', [$this, 'beforeWriteContent'], 90);
	}

	/** @param mixed $data @param mixed $modified */
	public function beforeWriteContent(string $uri, INode $node, &$data, &$modified): void {
		$header = $this->server->httpRequest->getHeader('If-Match');
		if ($header === null || $header === '' || trim($header) === '*' || !$node instanceof File) {
			return;
		}
		$info = $node->getFileInfo();
		$entry = $info->getStorage()->getCache()->get($info->getInternalPath());
		if ($entry === false) {
			return;
		}
		$current = trim((string)$entry->getEtag(), '"');
		foreach (explode(',', $header) as $candidate) {
			if (trim(preg_replace('/^\s*W\//', '', $candidate), " \t\"") === $current) {
				return;
			}
		}
		throw new PreconditionFailed('An If-Match header was specified, but none of the specified the ETags matched.', 'If-Match');
	}

	public function getPluginName(): string {
		return 'gonq-fresh-if-match';
	}
}
