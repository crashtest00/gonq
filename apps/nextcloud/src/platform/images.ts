/** Nextcloud image policy and bounded rendering of raster responses from the document API. */
const MAX_BYTES = 5 * 1024 * 1024;
const TOO_LARGE = 'This image exceeds Nextcloud’s 5 MiB limit.';

export async function loadImage(src: string, _docPath: string | null): Promise<string> {
  assertRelativeImage(src);
  throw new Error('Open the document from Nextcloud Files to display its images.');
}

export function assertRelativeImage(src: string): void {
  if (!src || /^[\s]*([a-z][a-z\d+.-]*:|[\/\\])/i.test(src)) {
    throw new Error('Only relative images stored with this Nextcloud document can be displayed.');
  }
}

export async function rasterDataUrl(response: Response): Promise<string> {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!type || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type)) {
    await response.body?.cancel();
    throw new Error('Nextcloud returned an unsupported image type.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Nextcloud returned an empty image.');
  const parts: ArrayBuffer[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error(TOO_LARGE);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error(TOO_LARGE);
      parts.push(Uint8Array.from(value).buffer);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!size) throw new Error('Nextcloud returned an empty image.');
  // These bytes come from the endpoint that checks the raster signature against its stored MIME type.
  return new Promise((resolve, reject) => {
    const file = new FileReader();
    file.onload = () => resolve(String(file.result));
    file.onerror = () => reject(new Error('The Nextcloud image could not be displayed.'));
    file.readAsDataURL(new Blob(parts, { type }));
  });
}
