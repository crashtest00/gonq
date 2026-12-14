/** Covers openLink: a native open that fails reports "Could not open <url>" to the registered error handler. */
import { expect, it, vi } from 'vitest';

const openExternal = vi.hoisted(() => vi.fn());
vi.mock('@gonq/editor/platform/external', () => ({ openExternal, opensExternallyNatively: () => true, REPO_URL: '' }));

import { openLink, setLinkErrorHandler } from '@gonq/editor/editor/openLink';

it('reports a failed open to the error handler', async () => {
  const handler = vi.fn();
  setLinkErrorHandler(handler);
  openExternal.mockRejectedValue(new Error('not allowed'));
  openLink('https://example.com/a');
  await vi.waitFor(() => expect(handler).toHaveBeenCalledWith('Could not open https://example.com/a: not allowed'));
});

it('opens an arbitrary https link without an error', async () => {
  const handler = vi.fn();
  setLinkErrorHandler(handler);
  openExternal.mockResolvedValue(undefined);
  openLink('https://example.org/x?y=1');
  await Promise.resolve();
  expect(openExternal).toHaveBeenCalledWith('https://example.org/x?y=1');
  expect(handler).not.toHaveBeenCalled();
});
