import Link from "next/link";
import { Check } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { TaskSummary } from "@/server/services/types";
import { DueDate } from "./DueDate";
import { PriorityBadge } from "./PriorityBadge";
import { StatusBadge } from "./StatusBadge";

export function TaskList({ tasks }: { tasks: TaskSummary[] }) {
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {tasks.map((t) => (
        <li key={t.id}>
          <TaskRow task={t} />
        </li>
      ))}
    </ul>
  );
}

function TaskRow({ task: t }: { task: TaskSummary }) {
  const overdue = t.status === "OVERDUE";
  return (
    <Link
      href={`/tasks/${t.id}`}
      className={cn(
        "group flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none",
        overdue && "border-l-2 border-l-destructive pl-[14px]",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
        <UserAvatar user={t.owner} size="sm" className="shrink-0" />
        <span className="sr-only">Owner: {t.owner.name}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <StatusBadge status={t.status} />
        <PriorityBadge priority={t.priority} />
        <DueDate dueAt={t.dueAt} overdue={overdue} />
        {t.myPart && (
          <span
            className={cn(
              "inline-flex h-5 items-center gap-1 rounded-full bg-primary/10 px-2 text-xs font-medium text-primary",
              t.myPart.done && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
            )}
          >
            {t.myPart.done && <Check className="size-3" aria-hidden />}
            Your part{t.myPart.done ? " done" : ""}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
          {t.partsTotal > 0 ? (
            <>
              <Progress
                value={(t.partsDone / t.partsTotal) * 100}
                className="w-16"
                aria-label={`${t.partsDone} of ${t.partsTotal} parts done`}
              />
              {t.partsDone}/{t.partsTotal} parts
            </>
          ) : (
            "0 parts"
          )}
        </span>
      </div>
    </Link>
  );
}
