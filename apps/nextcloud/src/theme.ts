/**
 * Follows the Nextcloud theme: useNextcloudTheme sets `.dark` on <html> (the shared tokens swap on it) from the body's
 * `data-theme-dark`/`data-theme-light`, falling back to the OS scheme for Nextcloud's "default" theme. nextcloudIsDark is the pure rule.
 */
import { useEffect } from 'react';
import { applyTheme, systemScheme } from '@gonq/editor/lib/theme';

export function nextcloudIsDark(body: HTMLElement, systemDark: boolean): boolean {
  if (body.hasAttribute('data-theme-dark') || body.getAttribute('data-themes')?.split(',').includes('dark')) return true;
  if (body.hasAttribute('data-theme-light')) return false;
  return systemDark;
}

export function useNextcloudTheme(): void {
  useEffect(() => {
    const mql = systemScheme();
    const sync = () => applyTheme(nextcloudIsDark(document.body, mql?.matches === true));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.body, { attributes: true });
    mql?.addEventListener('change', sync);
    return () => {
      obs.disconnect();
      mql?.removeEventListener('change', sync);
    };
  }, []);
}
