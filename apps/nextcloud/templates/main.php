<?php

declare(strict_types=1);

/**
 * Host page for the Gonq editor of one file; the editor bundle mounts on #gonq-root (frontend work item).
 * @var array $_ template variables: fileId
 */
?>
<div id="gonq-root" data-file-id="<?php p($_['fileId']); ?>"></div>
