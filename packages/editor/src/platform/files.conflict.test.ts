/** files.saveDocument on a plain file (desktop path, content://): changed, unchanged, deleted, unreadable, force, line endings. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});
vi.mock('./bindings', async () => (await import('../testing/mockBindings')).bindingsMock(() => undefined));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
const readFile = vi.fn();
const writeTextFile = vi.fn();
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile: (...a: unknown[]) => readFile(...a), writeTextFile: (...a: unknown[]) => writeTextFile(...a), stat: vi.fn() }));

import { files } from './files';

const URI = 'content://com.android.providers.downloads.documents/document/primary%3ADocuments%2Fnotes.md';
const bytes = (t: string) => new TextEncoder().encode(t);

beforeEach(() => {
  readFile.mockReset();
  writeTextFile.mockReset();
});

describe.each([
  ['a desktop path', '/d/a.md'],
  ['a content:// file', URI],
])('saving %s', (_label, path) => {
  const doc = (over: { original?: string } = {}) => ({ name: 'a.md', path, text: 'mine', original: 'base', ...over });
  /** What the controller does: the check, then the write. */
  const save = async (d: ReturnType<typeof doc>, force = false) => {
    if (!force) await files.assertUnchanged!(d.path, d.name, d.original);
    return files.saveDocument({ name: d.name, path: d.path, text: d.text });
  };

  it('writes without asking when the file is as it was read', async () => {
    readFile.mockResolvedValue(bytes('base'));
    await save(doc());
    expect(writeTextFile).toHaveBeenCalledWith(path, 'mine');
  });

  it('rejects with a conflict, writing nothing, when another program changed it', async () => {
    readFile.mockResolvedValue(bytes('theirs'));
    await expect(save(doc())).rejects.toMatchObject({ name: 'RemoteConflictError', deleted: false });
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('writes over a changed file when forced, without reading it', async () => {
    await save(doc(), true);
    expect(readFile).not.toHaveBeenCalled();
    expect(writeTextFile).toHaveBeenCalledWith(path, 'mine');
  });

  it('rejects with a deletion conflict when the file is gone; forcing recreates it', async () => {
    readFile.mockRejectedValue(new Error('No such file or directory (os error 2)'));
    await expect(save(doc())).rejects.toMatchObject({ name: 'RemoteConflictError', deleted: true });
    expect(writeTextFile).not.toHaveBeenCalled();
    await save(doc(), true);
    expect(writeTextFile).toHaveBeenCalledWith(path, 'mine');
  });

  it('writes nothing and reports an unreadable file', async () => {
    readFile.mockRejectedValue(new Error('permission denied'));
    await expect(save(doc())).rejects.toThrow(/could not be checked before saving.*permission denied/);
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('ignores a line-ending-only change but not a trailing newline', async () => {
    readFile.mockResolvedValue(bytes('a\r\nb\r\n'));
    await save(doc({ original: 'a\nb\n' }));
    expect(writeTextFile).toHaveBeenCalledTimes(1);
    readFile.mockResolvedValue(bytes('a\nb'));
    await expect(save(doc({ original: 'a\nb\n' }))).rejects.toMatchObject({ name: 'RemoteConflictError' });
  });
});
