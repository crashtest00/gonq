<?php

declare(strict_types=1);

/**
 * Host page for the Gonq editor of one file: loads the built editor (dist/assets/gonq-editor.js and .css) and hands it the
 * runtime settings on #gonq-root (file id, signed-in user, the generated URL of this file's API endpoint).
 * @var array $_ template variables: fileId, userId, displayName, fileUrl, filesUrl, scriptUrl, styleUrl, cspNonce
 */
?>
<?php \OCP\Util::addTranslations('gonq'); ?>
<link rel="stylesheet" href="<?php p($_['styleUrl']); ?>">
<div id="gonq-root"
	data-file-id="<?php p($_['fileId']); ?>"
	data-user-id="<?php p($_['userId']); ?>"
	data-display-name="<?php p($_['displayName']); ?>"
	data-files-url="<?php p($_['filesUrl']); ?>"
	data-file-url="<?php p($_['fileUrl']); ?>"></div>
<script type="module" nonce="<?php p($_['cspNonce']); ?>" src="<?php p($_['scriptUrl']); ?>"></script>
