// Shared, pure formatting helpers for chat, follow-ups, notifications and attachments.
// No date library: everything goes through Intl. Functions take an optional `timeZone`
// so the server render (and the hydration pass) can use a fixed zone; see LocalTime.tsx.

import type { AttachmentDTO, MessageDTO } from "@/server/services/types";

export const GROUP_WINDOW_MS = 5 * 60 * 1000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function toDate(d: Date | string | number): Date {
  return d instanceof Date ? d : new Date(d);
}

/** "512 B", "14 KB", "2.3 MB". */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1).replace(/\.0$/, "") : Math.round(v)} ${units[i]}`;
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });

/** "now", "5 min. ago", "yesterday", "3 wk. ago"; falls back to a date after ~a year. */
export function formatRelative(d: Date | string, now: number = Date.now()): string {
  const diff = toDate(d).getTime() - now;
  const abs = Math.abs(diff);
  if (abs < 45_000) return "now";
  if (abs < HOUR) return rtf.format(Math.round(diff / MINUTE), "minute");
  if (abs < DAY) return rtf.format(Math.round(diff / HOUR), "hour");
  if (abs < 7 * DAY) return rtf.format(Math.round(diff / DAY), "day");
  if (abs < 30 * DAY) return rtf.format(Math.round(diff / (7 * DAY)), "week");
  if (abs < 365 * DAY) return rtf.format(Math.round(diff / (30 * DAY)), "month");
  return rtf.format(Math.round(diff / (365 * DAY)), "year");
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions, timeZone?: string, locale?: string): Intl.DateTimeFormat {
  const key = JSON.stringify([opts, timeZone ?? "", locale ?? ""]);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { ...opts, timeZone });
    fmtCache.set(key, f);
  }
  return f;
}

/** "Wed, Dec 30, 2026, 2:05 PM" — for tooltips. */
export function formatFull(d: Date | string, timeZone?: string, locale?: string): string {
  return fmt({ dateStyle: "full", timeStyle: "short" }, timeZone, locale).format(toDate(d));
}

/** "2:05 PM". */
export function formatClock(d: Date | string, timeZone?: string, locale?: string): string {
  return fmt({ hour: "numeric", minute: "2-digit" }, timeZone, locale).format(toDate(d));
}

/** "2:05" — clock time without the day period, for the narrow grouped-message gutter. */
export function formatClockShort(d: Date | string, timeZone?: string, locale?: string): string {
  return fmt({ hour: "numeric", minute: "2-digit" }, timeZone, locale)
    .formatToParts(toDate(d))
    .filter((p) => p.type === "hour" || p.type === "minute" || (p.type === "literal" && p.value.trim() !== ""))
    .map((p) => p.value)
    .join("");
}

/** Calendar-day key (YYYY-MM-DD) in the given zone. */
export function dayKey(d: Date | string, timeZone?: string): string {
  return fmt({ year: "numeric", month: "2-digit", day: "2-digit" }, timeZone, "en-CA").format(toDate(d));
}

/** "2:05 PM" today, "Mon 2:05 PM" this week, else "Dec 12, 2:05 PM" (year added when different). */
export function formatMessageTime(d: Date | string, now: number = Date.now(), timeZone?: string, locale?: string): string {
  const date = toDate(d);
  if (dayKey(date, timeZone) === dayKey(new Date(now), timeZone)) return formatClock(date, timeZone, locale);
  if (Math.abs(now - date.getTime()) < 6 * DAY) {
    return fmt({ weekday: "short", hour: "numeric", minute: "2-digit" }, timeZone, locale).format(date);
  }
  const sameYear =
    fmt({ year: "numeric" }, timeZone, "en-CA").format(date) ===
    fmt({ year: "numeric" }, timeZone, "en-CA").format(new Date(now));
  return fmt(
    { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" },
    timeZone,
    locale,
  ).format(date);
}

/** "Today", "Yesterday", or "Monday, December 28" (year added when different). */
export function formatDayHeading(d: Date | string, now: number = Date.now(), timeZone?: string, locale?: string): string {
  const date = toDate(d);
  const key = dayKey(date, timeZone);
  if (key === dayKey(new Date(now), timeZone)) return "Today";
  if (key === dayKey(new Date(now - DAY), timeZone)) return "Yesterday";
  const sameYear = key.slice(0, 4) === dayKey(new Date(now), timeZone).slice(0, 4);
  return fmt(
    { weekday: "long", month: "long", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) },
    timeZone,
    locale,
  ).format(date);
}

/** Collapse whitespace and cut to `max` chars with an ellipsis. */
export function excerpt(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

// ---- JSON revival: route handlers and socket events carry dates as ISO strings. ----

type Jsonish<T> = { [K in keyof T]: T[K] extends Date ? Date | string : T[K] extends Date | null ? Date | string | null : T[K] };

export function reviveAttachment(a: Jsonish<AttachmentDTO>): AttachmentDTO {
  return { ...a, createdAt: toDate(a.createdAt) };
}

export function reviveMessage(m: Omit<Jsonish<MessageDTO>, "attachments"> & { attachments: Jsonish<AttachmentDTO>[] }): MessageDTO {
  return { ...m, createdAt: toDate(m.createdAt), attachments: m.attachments.map(reviveAttachment) };
}

/** Sort by (createdAt, id) ascending — the server's page order. */
export function compareMessages(a: MessageDTO, b: MessageDTO): number {
  const d = a.createdAt.getTime() - b.createdAt.getTime();
  if (d !== 0) return d;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Merge message lists, deduplicated by id (incoming wins), sorted ascending. */
export function mergeMessages(current: MessageDTO[], incoming: MessageDTO[]): MessageDTO[] {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((m) => [m.id, m]));
  let changed = false;
  for (const m of incoming) {
    if (byId.get(m.id) !== m) {
      byId.set(m.id, m);
      changed = true;
    }
  }
  if (!changed) return current;
  return [...byId.values()].sort(compareMessages);
}
