// Pure @mention parsing, shared by the chat service and the chat UI.

/**
 * `@username` preceded by start-of-text or a character that can't be part of an
 * email/identifier, and not followed by another username character (so a
 * 21+ char word never matches a 20-char username prefix).
 */
export const MENTION_RE = /(^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_]{3,20})(?![a-zA-Z0-9_])/g;

/**
 * Return the ids of task members mentioned in `body`: matched case-insensitively
 * by username, author excluded, deduplicated, in order of first appearance.
 */
export function parseMentions(
  body: string,
  members: { id: string; username: string }[],
  authorId: string,
): string[] {
  const byUsername = new Map(members.map((m) => [m.username.toLowerCase(), m.id]));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of body.matchAll(MENTION_RE)) {
    const id = byUsername.get(match[2].toLowerCase());
    if (!id || id === authorId || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
