/** Threads as the UI addresses them: listThreads/threadKey (id plus ordinal), openThreadsByMarker/stepThreadKey (Previous/Next order), relativeTime and preview for the sidebar. */
import { parseCommentMarkers, parseCommentThreads, type CommentThread } from '../comment-threads';

/**
 * A thread as the UI addresses it. Ids are not guaranteed unique, so the key
 * carries the ordinal among same-id blocks, which is also how the library pairs
 * blocks with markers.
 */
export interface ThreadItem {
  key: string;
  ordinal: number;
  thread: CommentThread;
}

export function threadKey(id: string, ordinal: number): string {
  return `${id}#${ordinal}`;
}

/** Every well-formed thread in the document, in document order. */
export function listThreads(text: string): ThreadItem[] {
  const seen = new Map<string, number>();
  return [...parseCommentThreads(text)]
    .sort((a, b) => a.from - b.from)
    .map((thread) => {
      const ordinal = seen.get(thread.id) ?? 0;
      seen.set(thread.id, ordinal + 1);
      return { key: threadKey(thread.id, ordinal), ordinal, thread };
    });
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5m ago", "2h ago", "3d ago", then a calendar date. Unparseable stamps are shown as written. */
export function relativeTime(timestamp: string, now: number = Date.now()): string {
  const at = Date.parse(timestamp);
  if (Number.isNaN(at)) return timestamp;
  const age = now - at;
  if (age < MINUTE) return 'just now';
  if (age < HOUR) return `${Math.floor(age / MINUTE)}m ago`;
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`;
  if (age < 30 * DAY) return `${Math.floor(age / DAY)}d ago`;
  return new Date(at).toISOString().slice(0, 10);
}

export function preview(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > 50 ? `${flat.slice(0, 50)}…` : flat;
}

/**
 * Open (unresolved) threads ordered by where their marker sits in `text` now, not by block order. A thread whose
 * marker is missing (orphaned block) is left out. Recomputed from the text on every call.
 */
export function openThreadsByMarker(text: string): ThreadItem[] {
  const markers = parseCommentMarkers(text);
  return listThreads(text)
    .filter((t) => t.thread.status === 'open')
    .flatMap((item) => {
      const from = markers.get(item.thread.id)?.[item.ordinal]?.from;
      return from === undefined ? [] : [{ item, from }];
    })
    .sort((a, b) => a.from - b.from)
    .map((e) => e.item);
}

/**
 * The key Next/Previous should open, wrapping around. With no shown thread, Next is the first open thread and Previous
 * the last. A shown thread that is not in the order (resolved, orphaned) steps from its marker when it has one
 * (Next: first open marker after it; Previous: last before it) and otherwise falls back to first/last. Null when
 * there is no open thread.
 */
export function stepThreadKey(text: string, shownKey: string | null, direction: 'next' | 'previous'): string | null {
  const order = openThreadsByMarker(text);
  if (order.length === 0) return null;
  const first = order[0].key;
  const last = order[order.length - 1].key;
  const wrapTo = direction === 'next' ? first : last;
  if (shownKey === null) return wrapTo;
  const at = order.findIndex((t) => t.key === shownKey);
  if (at >= 0) return order[(at + (direction === 'next' ? 1 : order.length - 1)) % order.length].key;
  const shown = listThreads(text).find((t) => t.key === shownKey);
  const pos = shown && parseCommentMarkers(text).get(shown.thread.id)?.[shown.ordinal]?.from;
  if (pos === undefined) return wrapTo;
  const markers = parseCommentMarkers(text);
  const posOf = (t: ThreadItem) => markers.get(t.thread.id)![t.ordinal].from;
  const target = direction === 'next' ? order.find((t) => posOf(t) > pos) : [...order].reverse().find((t) => posOf(t) < pos);
  return (target ?? { key: wrapTo }).key;
}
