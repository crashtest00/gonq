/**
 * Entry loaded by the Files app: registers "Open in Gonq" for Markdown files (legacy OCA.Files file-action API, no dependency on a
 * Nextcloud package). The file opens in a tab named after its id, so a second open of the same file focuses that tab instead of
 * starting a second editor, and another file gets its own tab. Exports gonqEditorUrl (the page URL for a file id).
 */
export function gonqEditorUrl(fileId: number | string, base = '/apps/gonq'): string {
  return `${base}/?fileId=${encodeURIComponent(String(fileId))}`;
}

interface FileInfo {
  id?: number;
}
interface LegacyFileActions {
  registerAction(action: { name: string; displayName: string; mime: string; permissions: number; iconClass?: string; actionHandler(fileName: string, ctx: { fileInfoModel?: { attributes?: FileInfo } }): void }): void;
  setDefault?: (mime: string, name: string) => void;
}

const fileActions = (window as unknown as { OCA?: { Files?: { fileActions?: LegacyFileActions } } }).OCA?.Files?.fileActions;
fileActions?.registerAction({
  name: 'gonq-open',
  displayName: 'Open in Gonq',
  mime: 'text/markdown',
  permissions: 1, // OC.PERMISSION_READ
  iconClass: 'icon-edit',
  actionHandler: (_name, ctx) => {
    const id = ctx.fileInfoModel?.attributes?.id;
    if (id !== undefined) window.open(gonqEditorUrl(id), `gonq-file-${id}`);
  },
});
