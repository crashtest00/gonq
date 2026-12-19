/** Covers the Files action's public registration, eligibility, translation and file-ID navigation. */
import { FileType, Permission, type ActionContext, type ActionContextSingle, type IFileAction } from '@nextcloud/files';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ register: vi.fn<(action: IFileAction) => void>(), currentUser: vi.fn(() => ({ uid: 'alice' } as { uid: string } | null)) }));
vi.mock('@nextcloud/auth', () => ({ getCurrentUser: mocks.currentUser }));
vi.mock('@nextcloud/files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nextcloud/files')>()),
  registerFileAction: mocks.register,
}));
vi.mock('@nextcloud/l10n', () => ({ translate: (app: string, label: string) => `${app}: ${label}` }));
vi.mock('@nextcloud/router', () => ({
  generateUrl: (route: string, { id }: { id: number }) => '/cloud/index.php' + route.replace('{id}', String(id)),
}));
await import('./filesAction');

const action = mocks.register.mock.calls[0][0];
const file = { type: FileType.File, fileid: 7, basename: 'a.md', mime: 'text/markdown', permissions: Permission.READ };
const context = (node: Omit<typeof file, "type" | "permissions"> & { type: string; permissions: number } = file) => ({ nodes: [node] }) as ActionContextSingle;

afterEach(() => vi.restoreAllMocks());

it.each([
  ['README.md', 'text/markdown'],
  ['README.MARKDOWN', 'application/octet-stream'],
  ['README.mdown', 'text/plain'],
  ['README.mkd', 'text/plain'],
  ['README', 'text/markdown'],
])('shows the action on readable files matching the server rule (%s, %s)', (basename, mime) => {
  expect(action.enabled?.(context({ ...file, basename, mime }))).toBe(true);
});

it.each([
  { basename: 'a.txt', mime: 'text/plain' },
  { basename: 'md', mime: 'text/plain' },
  { permissions: Permission.UPDATE },
  { type: FileType.Folder },
  { fileid: 0 },
])('rejects an ineligible node (%j)', (overrides) => {
  expect(action.enabled?.(context({ ...file, ...overrides }))).toBe(false);
});

it('rejects a selection of several files and an anonymous session', async () => {
  expect(action.enabled?.({ nodes: [file, file] } as ActionContext)).toBe(false);
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  mocks.currentUser.mockReturnValue(null);
  try {
    expect(action.enabled?.(context())).toBe(false);
    await action.exec(context());
    expect(open).not.toHaveBeenCalled();
  } finally {
    mocks.currentUser.mockReturnValue({ uid: 'alice' });
  }
});

it('translates the label and opens the numeric file ID in a new tab', async () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  const originalUrl = location.href;
  const actionContext = { ...context(), returnUrl: 'https://example.org/' };
  expect(action.displayName(actionContext)).toBe('gonq: Open in Gonq');
  await action.exec(actionContext);
  expect(open).toHaveBeenCalledWith('/cloud/index.php/apps/gonq/f/7', '_blank', 'noopener');
  expect(location.href).toBe(originalUrl);
});
