/**
 * Nextcloud adapter for the shared editor's `platform/external` (vite.config.ts swaps it in): links open in a new browser tab,
 * never through a native opener.
 */
export const REPO_URL = 'https://github.com/crashtest00/gonq';

/** Nothing opens natively in the browser, so the editor uses a normal new tab. */
export function opensExternallyNatively(): boolean {
  return false;
}

export async function openExternal(url: string): Promise<void> {
  window.open(url, '_blank', 'noopener,noreferrer');
}
