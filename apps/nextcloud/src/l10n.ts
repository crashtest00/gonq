/** Nextcloud translation domain for the document page, with named placeholders for user data. */
import { translate } from '@nextcloud/l10n';

export function t(source: string, values?: Record<string, string | number>): string {
  return translate('gonq', source, values, { escape: false, sanitize: false });
}

export function localDate(value: string | number): string {
  return new Date(value).toLocaleString(document.documentElement.lang.replace(/_/g, '-') || undefined);
}
