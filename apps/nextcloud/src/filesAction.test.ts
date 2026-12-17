/** Covers js/gonq-files-action.js: the Markdown "Open in Gonq" action opens the editor in a new tab and leaves the current tab alone. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

type Action = { id: string; exec: (c: unknown) => Promise<null>; enabled: (c: unknown) => boolean };

afterEach(() => vi.unstubAllGlobals());

it('opens the file in a new tab without navigating the current one', async () => {
  const open = vi.fn();
  const assign = vi.fn();
  const win: Record<string, unknown> = { open, location: { assign }, OC: { generateUrl: (p: string, v: { id: string }) => p.replace('{id}', v.id) } };
  vi.stubGlobal('window', win);
  new Function('window', readFileSync(resolve(__dirname, '../js/gonq-files-action.js'), 'utf8'))(win);
  const action = (win._nc_fileactions as Action[]).find((a) => a.id === 'gonq-open')!;
  const node = { type: 'file', fileid: 7, basename: 'a.md', mime: 'text/markdown' };
  expect(action.enabled({ nodes: [node] })).toBe(true);
  await action.exec({ nodes: [node] });
  expect(open).toHaveBeenCalledWith('/apps/gonq/f/7', '_blank', 'noopener');
  expect(assign).not.toHaveBeenCalled();
});
