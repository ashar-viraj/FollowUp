"use client";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { useNow } from "./useNow";

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dueLabel(due: Date, now: number): string {
  const diff = Math.round((startOfDay(due.getTime()) - startOfDay(now)) / DAY);
  if (diff === 0) return "Due today";
  if (diff === 1) return "Due tomorrow";
  if (diff === -1) return "Due yesterday";
  const sameYear = due.getFullYear() === new Date(now).getFullYear();
  return `Due ${due.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  })}`;
}

/**
 * "Due today" / "Due tomorrow" / "Due Jan 5", red when overdue. `overdue` overrides the
 * local check (pass the server-derived task status); otherwise it's `!done && dueAt < now`.
 */
export function DueDate({
  dueAt,
  overdue,
  done = false,
  className,
}: {
  dueAt: Date | string | null;
  overdue?: boolean;
  done?: boolean;
  className?: string;
}) {
  const now = useNow();
  if (!dueAt) return null;
  const due = new Date(dueAt);
  const iso = due.toISOString();
  if (now === null) {
    return <time dateTime={iso} className={cn("inline-block h-4 w-20", className)} aria-hidden />;
  }
  const isOverdue = overdue ?? (!done && due.getTime() < now);
  return (
    <time
      dateTime={iso}
      title={due.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}
      className={cn(
        "inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground",
        isOverdue && "font-medium text-destructive",
        className,
      )}
    >
      <CalendarDays className="size-3.5 shrink-0" aria-hidden />
      {dueLabel(due, now)}
      {isOverdue && <span className="sr-only"> (overdue)</span>}
    </time>
  );
}
