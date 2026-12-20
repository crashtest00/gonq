/**
 * Current-user identity of the Nextcloud host: the user id the page was rendered for is captured when the file opens (`openedUser`),
 * and every server answer that names a user is compared with it (`sameUser`; api.ts turns a mismatch into an `identity-changed` ApiError,
 * which blocks saving). Drafts stay keyed by the opened user. Exports sameUser and the comment author fallback.
 */
/** True when the server names no user (older backend) or names the opened one; an empty opened user cannot be compared. */
export function sameUser(opened: string, current: unknown): boolean {
  if (typeof current !== 'string' || current === '' || opened === '') return true;
  return current === opened;
}

/** Use the first authenticated label that can be written safely into a Markdown message header. */
export function commentAuthor(displayName: string | undefined, userId: string): string {
  for (const candidate of [displayName, userId]) {
    const label = candidate?.trim();
    if (label && !/[|\]\u0000-\u001f\u007f\u2028\u2029]|-->/.test(label)) return label;
  }
  return 'Nextcloud user';
}
