import { UserAvatar } from "@/components/UserAvatar";
import { Progress } from "@/components/ui/progress";
import type { TaskDetail } from "@/server/services/types";
import { DueDate } from "./DueDate";
import { PriorityBadge } from "./PriorityBadge";
import { StatusBadge } from "./StatusBadge";
import { TaskActions } from "./TaskActions";

export function TaskHeader({ task, viewerId }: { task: TaskDetail; viewerId: string }) {
  const isOwner = task.viewerRole === "OWNER";
  const pct = task.partsTotal ? Math.round((task.partsDone / task.partsTotal) * 100) : 0;
  return (
    <header className="grid gap-4">
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={task.status} />
            <PriorityBadge priority={task.priority} />
            <DueDate dueAt={task.dueAt} overdue={task.status === "OVERDUE"} />
          </div>
          <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">{task.title}</h1>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <UserAvatar user={task.owner} size="sm" />
            <span className="truncate">
              Created by {task.owner.id === viewerId ? "you" : task.owner.name}
            </span>
          </div>
        </div>
        <TaskActions
          isOwner={isOwner}
          task={{
            id: task.id,
            title: task.title,
            description: task.description,
            dueAt: task.dueAt,
            priority: task.priority,
          }}
        />
      </div>

      {task.description && (
        <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{task.description}</p>
      )}

      <div className="grid gap-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Progress</span>
          <span className="tabular-nums">
            {task.partsDone}/{task.partsTotal} parts done
          </span>
        </div>
        <Progress value={pct} aria-label={`${task.partsDone} of ${task.partsTotal} parts done`} className="h-1.5" />
      </div>
    </header>
  );
}
