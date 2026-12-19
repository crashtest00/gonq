/**
 * Error surface of the Nextcloud host: `noticeFor` turns anything a host service throws (an ApiError of any kind, or a plain error)
 * into the `Notice` the page shows in its error banner, plus its effect on saving and whether a write may have committed.
 * Exports Notice and noticeFor; useGonqFile and App are the only consumers.
 */
import { ApiError } from '../api';

export type Notice =
  | { kind: 'conflict'; message: string }
  | { kind: 'permission' | 'gone' | 'identity' | 'signed-out' | 'offline' | 'unavailable' | 'failed'; message: string };

export function noticeFor(e: unknown): { notice: Notice; canWrite?: false; blocked?: true; uncertain?: true } {
  const message = e instanceof Error ? e.message : String(e);
  const kind = e instanceof ApiError ? e.kind : 'server';
  switch (kind) {
    case 'conflict':
      return { notice: { kind: 'conflict', message } };
    case 'permission':
      return { notice: { kind: 'permission', message }, canWrite: false };
    case 'not-found':
      return { notice: { kind: 'gone', message }, canWrite: false };
    case 'identity-changed':
      return { notice: { kind: 'identity', message }, canWrite: false, blocked: true };
    case 'unauthenticated':
      return { notice: { kind: 'signed-out', message } };
    case 'network':
      return { notice: { kind: 'offline', message }, uncertain: true };
    case 'unavailable':
      return { notice: { kind: 'unavailable', message }, uncertain: true };
    case 'server':
      return { notice: { kind: 'failed', message }, uncertain: true };
    default:
      return { notice: { kind: 'failed', message } };
  }
}

export { usableVersion } from '../api';
