/** Registers Gonq's Markdown context action with the public Nextcloud Files API. */
import { getCurrentUser } from '@nextcloud/auth';
import { FileType, Permission, registerFileAction, type IFileAction } from '@nextcloud/files';
import { translate } from '@nextcloud/l10n';
import { generateUrl } from '@nextcloud/router';

const extensions = new Set(['md', 'markdown', 'mdown', 'mkd']);
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M5 3h9l5 5v13H5zm8 1.5V9h4.5zM8 12v6h1.5v-3.5l1.5 2 1.5-2V18H14v-6h-1.5L11 14l-1.5-2z"/></svg>';

const enabled: NonNullable<IFileAction['enabled']> = ({ nodes }) => {
  if (!getCurrentUser()?.uid || nodes.length !== 1) return false;
  const [node] = nodes;
  const dot = node.basename.lastIndexOf('.');
  return node.type === FileType.File
    && typeof node.fileid === 'number' && Number.isSafeInteger(node.fileid) && node.fileid > 0
    && (node.permissions & Permission.READ) !== 0
    && (node.mime === 'text/markdown' || (dot >= 0 && extensions.has(node.basename.slice(dot + 1).toLowerCase())));
};

registerFileAction({
  id: 'gonq-open',
  displayName: () => translate('gonq', 'Open in Gonq'),
  iconSvgInline: () => icon,
  order: -5,
  enabled,
  async exec(context) {
    if (!enabled(context)) return null;
    const url = generateUrl('/apps/gonq/f/{id}', { id: context.nodes[0].fileid });
    window.open(url, '_blank', 'noopener');
    return null;
  },
});
