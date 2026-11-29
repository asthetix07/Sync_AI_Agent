const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidSessionId(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

/**
 * Allow only safe HTTPS/HTTP image URLs (and optional local blob: previews)
 * so untrusted schemes like javascript: or data: cannot be rendered in <img>.
 */
export function isSafeImageUrl(
  url: string | null | undefined,
  options?: { allowBlob?: boolean }
): url is string {
  if (!url) return false;
  if (options?.allowBlob && url.startsWith("blob:")) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validate markdown link hrefs to prevent javascript:, vbscript:, or data: XSS.
 */
export function isSafeLinkHref(href: string | undefined): href is string {
  if (!href) return false;
  if (href.startsWith("/") || href.startsWith("#")) return true;
  try {
    const parsed = new URL(href);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}
