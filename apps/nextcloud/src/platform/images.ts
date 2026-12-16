/**
 * Nextcloud adapter for the shared editor's `platform/images` (vite.config.ts swaps it in): loadImage shows http(s), data and blob
 * images as they are and refuses pictures next to the file with a clear message, since the backend contract has no image endpoint.
 */
const DIRECT = /^(https?:|data:|blob:)/i;

/** A URL an <img> can show for `src`; rejects (the editor shows the message) for a path beside the document. */
export function loadImage(src: string, _docPath: string | null): Promise<string> {
  if (DIRECT.test(src)) return Promise.resolve(src);
  return Promise.reject(new Error('Pictures stored next to a Nextcloud file are not shown in Gonq yet.'));
}
