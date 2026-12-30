"use client";
import { cn } from "@/lib/utils";
import { useNow } from "./useNow";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function formatRelative(date: Date, now: number): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  if (Math.abs(seconds) < 60) return "just now";
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** "5 minutes ago", "yesterday"… with the exact time in a tooltip. Renders in the browser only. */
export function RelativeTime({ date, className }: { date: Date | string; className?: string }) {
  const now = useNow();
  const d = new Date(date);
  return (
    <time
      dateTime={d.toISOString()}
      title={now === null ? undefined : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      className={cn("text-xs whitespace-nowrap text-muted-foreground", className)}
    >
      {now === null ? "\u00a0" : formatRelative(d, now)}
    </time>
  );
}
