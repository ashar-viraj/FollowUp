"use client";

import { cn } from "@/lib/utils";
import { formatClockShort, formatFull, formatMessageTime, formatRelative, toDate } from "./format";
import { useHydrated } from "./useHydrated";
import { useNow } from "./useNow";

/**
 * A <time> in the viewer's time zone with the full date on hover.
 * Before hydration it renders in UTC so server HTML and the hydration pass agree;
 * the local value replaces it right after hydration.
 */
export function LocalTime({
  date,
  variant = "relative",
  className,
}: {
  date: Date | string;
  /** relative: "5 min. ago" · message: "2:05 PM" / "Mon 2:05 PM" / "Dec 12, 2:05 PM" · clock: "2:05" */
  variant?: "relative" | "message" | "clock";
  className?: string;
}) {
  const hydrated = useHydrated();
  const now = useNow();
  const d = toDate(date);
  const tz = hydrated ? undefined : "UTC";
  const locale = hydrated ? undefined : "en-US";
  const text =
    variant === "relative"
      ? formatRelative(d, now)
      : variant === "clock"
        ? formatClockShort(d, tz, locale)
        : formatMessageTime(d, now, tz, locale);
  return (
    <time
      dateTime={d.toISOString()}
      title={hydrated ? formatFull(d) : undefined}
      className={cn("tabular-nums", className)}
      suppressHydrationWarning
    >
      {text}
    </time>
  );
}
