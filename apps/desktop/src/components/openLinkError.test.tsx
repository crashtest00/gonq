/** Covers openLink: a failed native open or a non-https link (http:, file:, custom scheme) reports "Could not open <url>" to the registered error handler and never reaches the opener. */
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

it.each(['http://example.com/', 'file:///etc/passwd', 'myapp://x'])('refuses %s without calling the opener', (href) => {
  const handler = vi.fn();
  setLinkErrorHandler(handler);
  openExternal.mockClear();
  openLink(href);
  expect(handler).toHaveBeenCalledWith(`Could not open ${href}: only https links can be opened`);
  expect(openExternal).not.toHaveBeenCalled();
});
