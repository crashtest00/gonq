/** Validates external navigation for the Nextcloud editor and its link insertion dialog. */
import { t } from '../l10n';

export const REPO_URL = 'https://github.com/crashtest00/gonq';

export function externalUrl(value: string): string | undefined {
  if (!/^https:\/\//i.test(value) || /[\\\x00-\x1f\x7f]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

export function opensExternallyNatively(): boolean {
  return false;
}

export async function openExternal(url: string): Promise<void> {
  const href = externalUrl(url);
  if (!href) throw new Error(t("Only HTTPS links without credentials can be opened."));
  window.open(href, '_blank', 'noopener,noreferrer');
}
