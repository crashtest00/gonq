/** Covers the Nextcloud theme rule: dark and light body attributes win, the "default" theme follows the OS. */
import { describe, expect, it } from 'vitest';
import { nextcloudIsDark } from './theme';

const body = (attrs: Record<string, string>) => {
  const el = document.createElement('body');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

describe('nextcloudIsDark', () => {
  it('follows the Nextcloud theme attributes', () => {
    expect(nextcloudIsDark(body({ 'data-theme-dark': '' }), false)).toBe(true);
    expect(nextcloudIsDark(body({ 'data-themes': 'default,dark' }), false)).toBe(true);
    expect(nextcloudIsDark(body({ 'data-theme-light': '' }), true)).toBe(false);
  });
  it('falls back to the OS scheme', () => {
    expect(nextcloudIsDark(body({}), true)).toBe(true);
    expect(nextcloudIsDark(body({}), false)).toBe(false);
  });
});
