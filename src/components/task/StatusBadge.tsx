import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TaskStatus } from "@/server/services/types";

const STATUS: Record<TaskStatus, { label: string; className: string; dot: string }> = {
  NO_PARTS: { label: "No parts yet", className: "border-border text-muted-foreground", dot: "bg-muted-foreground/50" },
  OPEN: { label: "In progress", className: "border-border text-foreground", dot: "bg-sky-500" },
  DONE: {
    label: "Done",
    className: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  OVERDUE: { label: "Overdue", className: "bg-destructive/10 text-destructive dark:bg-destructive/20", dot: "bg-destructive" },
};

export const STATUS_LABELS: Record<TaskStatus, string> = {
  NO_PARTS: STATUS.NO_PARTS.label,
  OPEN: STATUS.OPEN.label,
  DONE: STATUS.DONE.label,
  OVERDUE: STATUS.OVERDUE.label,
};

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <Badge variant="outline" className={cn(s.className, className)}>
      <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />
      {s.label}
    </Badge>
  );
}
