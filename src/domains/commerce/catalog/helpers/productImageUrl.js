/**
 * Resolve public product image URLs without duplicating
 * the backend origin or upload path.
 */
export function resolveProductImageUrl(value, baseUrl = process.env.URL_BACKEND) {
  if (typeof value !== 'string') return null;

  const image = value.trim();

  if (!image) return null;

  if (/^https?:\/\//i.test(image)) {
    try {
      const url = new URL(image);

      if (url.username || url.password) return null;

      return url.href;
    } catch {
      return null;
    }
  }

  // Local uploads must contain a filename, not an arbitrary path.
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(image)) {
    return null;
  }

  if (!/\.(png|jpe?g|webp|gif|avif)$/i.test(image)) {
    return null;
  }

  try {
    const base = new URL(baseUrl);

    if (!['http:', 'https:'].includes(base.protocol)) {
      return null;
    }

    if (base.username || base.password) return null;

    return new URL(
      `/api/products/uploads/product/${encodeURIComponent(image)}`,
      base.origin
    ).href;
  } catch {
    return null;
  }
}
