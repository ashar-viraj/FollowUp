const BASE = "http://followup.invalid";

/**
 * Return `next` only if it is a same-origin relative path; otherwise "/".
 * Rejects protocol-relative (`//evil.com`), backslash tricks (`/\evil.com`,
 * which browsers normalise to `//evil.com`), control characters (`/\t/evil.com`)
 * and anything that resolves to another origin.
 */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 2048) return "/";
  if (!next.startsWith("/") || next.startsWith("//")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  try {
    const url = new URL(next, BASE);
    if (url.origin !== BASE) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
