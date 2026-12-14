/**
 * Profile input guards: only https links or raster image data URLs reach an
 * <img>/<a>; javascript:, file:, blobs and inline SVG are dropped.
 */

const RASTER_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

/** Allow only https or raster data URLs: plain http can be swapped or leak referrers. */
export function safeImageSrc(value?: string | null): string | null {
  if (!value) return null;
  const src = value.trim();
  if (!src) return null;
  if (RASTER_DATA_URL.test(src)) return src;
  if (/^https:\/\/[^\s]+$/i.test(src)) return src;
  return null;
}

/** Keep a link to HTTPS (upgrading plain http); add https:// to a bare domain. */
export function safeLink(value?: string | null): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  if (!/^https?:\/\//i.test(withScheme)) return null;
  return withScheme.replace(/^http:\/\//i, 'https://');
}
