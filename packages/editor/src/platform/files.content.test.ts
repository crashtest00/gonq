/** Opening a content:// file from the Android picker or Open Recent: the folder grant is best-effort, lost access is named, desktop still asks for the grant. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});
const allow = vi.fn();
vi.mock('./bindings', async () => (await import('../testing/mockBindings')).bindingsMock((cmd: string, args?: Record<string, unknown>) => allow(cmd, args)));
const open = vi.fn();
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: (...a: unknown[]) => open(...a), save: vi.fn() }));
const readFile = vi.fn();
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile: (...a: unknown[]) => readFile(...a), writeTextFile: vi.fn(), stat: vi.fn() }));

import { NotUtf8Error, contentFileName, files } from './files';
import { clearImageCache, loadImage } from './images';

const URI = 'content://com.android.providers.downloads.documents/document/primary%3ADocuments%2Fnotes.md';
const bytes = (t: string) => new TextEncoder().encode(t);
const refuseGrant = () =>
  allow.mockImplementation((cmd: string) => (cmd === 'allow_document_folder' ? Promise.reject('not a user-chosen file') : undefined));

beforeEach(() => {
  allow.mockReset();
  open.mockReset();
  readFile.mockReset();
  clearImageCache();
});

it('names a content:// file from the end of its URI', () => {
  expect(contentFileName(URI)).toBe('notes.md');
});

it('File > Open opens a content:// pick although the folder grant is refused', async () => {
  refuseGrant();
  open.mockResolvedValue(URI);
  readFile.mockResolvedValue(bytes('# Hi'));
  expect(await files.pickDocument()).toEqual({ name: 'notes.md', path: URI, text: '# Hi' });
});

it('Open Recent opens a content:// file although the folder grant is refused', async () => {
  refuseGrant();
  readFile.mockResolvedValue(bytes('# Hi'));
  expect(await files.openPath!(URI)).toEqual({ name: 'notes.md', path: URI, text: '# Hi' });
});

it('a desktop pick and recent still request the folder grant', async () => {
  open.mockResolvedValue('/d/a.md');
  readFile.mockResolvedValue(bytes('# A'));
  expect(await files.pickDocument()).toEqual({ name: 'a.md', path: '/d/a.md', text: '# A' });
  await files.openPath!('/d/b.md');
  expect(allow).toHaveBeenCalledWith('allow_document_folder', { path: '/d/a.md' });
  expect(allow).toHaveBeenCalledWith('allow_document_folder', { path: '/d/b.md' });
});

it('a content:// file whose access was lost fails with an error naming the file', async () => {
  readFile.mockRejectedValue(new Error('permission denied'));
  await expect(files.openPath!(URI)).rejects.toThrow(/notes\.md could not be opened: access to it was lost/);
});

it('a desktop read failure keeps its own error', async () => {
  readFile.mockRejectedValue(new Error('No such file'));
  await expect(files.openPath!('/d/gone.md')).rejects.toThrow('No such file');
});

it('a content:// file that is not UTF-8 text is refused by name', async () => {
  readFile.mockResolvedValue(new Uint8Array([0xff, 0xfe]));
  await expect(files.openPath!(URI)).rejects.toThrow(NotUtf8Error);
});

it('relative images in a content:// document fail to load without reading anything', async () => {
  await expect(loadImage('pic.png', URI)).rejects.toThrow(/cannot be shown/);
  expect(readFile).not.toHaveBeenCalled();
});
