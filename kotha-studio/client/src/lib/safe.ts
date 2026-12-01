/**
 * Small guards for anything a person can type into a profile.
 *
 * The product has no image host: pictures are either an https link or a local
 * data URL. Everything else — `javascript:`, `file:`, arbitrary blobs, an
 * inline SVG document — is dropped before it reaches an <img> or an <a>.
 */

const RASTER_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

/** Accept only a plain https(s) URL or a raster image data URL. */
export function safeImageSrc(value?: string | null): string | null {
  if (!value) return null;
  const src = value.trim();
  if (!src) return null;
  if (RASTER_DATA_URL.test(src)) return src;
  if (/^https?:\/\/[^\s]+$/i.test(src)) return src;
  return null;
}

/** Keep a link to http(s); add https:// to a bare domain. */
export function safeLink(value?: string | null): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  return /^https?:\/\//i.test(withScheme) ? withScheme : null;
}
