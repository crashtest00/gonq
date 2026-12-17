/**
 * Current-user identity of the Nextcloud host: the user id the page was rendered for is captured when the file opens (`openedUser`),
 * and every server answer that names a user is compared with it (`sameUser`; api.ts turns a mismatch into an `identity-changed` ApiError,
 * which blocks saving). Drafts stay keyed by the opened user. Exports sameUser.
 */
/** True when the server names no user (older backend) or names the opened one; an empty opened user cannot be compared. */
export function sameUser(opened: string, current: unknown): boolean {
  if (typeof current !== 'string' || current === '' || opened === '') return true;
  return current === opened;
}
