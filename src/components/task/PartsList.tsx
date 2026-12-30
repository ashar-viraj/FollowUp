"use client";
import { useOptimistic, useState, useTransition } from "react";
import { ClipboardList, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { removePartAction, setPartDoneAction } from "@/app/(app)/tasks/[taskId]/actions";
import { UserAvatar } from "@/components/UserAvatar";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import type { PartDTO, TaskMemberDTO } from "@/server/services/types";
import { AssignPartDialog } from "./AssignPartDialog";
import { DueDate } from "./DueDate";
import { PriorityBadge } from "./PriorityBadge";

export function PartsList({
  taskId,
  parts,
  members,
  viewerId,
  isOwner,
}: {
  taskId: string;
  parts: PartDTO[];
  members: TaskMemberDTO[];
  viewerId: string;
  isOwner: boolean;
}) {
  const [optimisticParts, setOptimisticDone] = useOptimistic(
    parts,
    (state, u: { id: string; done: boolean }) => state.map((p) => (p.id === u.id ? { ...p, done: u.done } : p)),
  );
  const [toggling, startToggle] = useTransition();
  const withPart = new Set(parts.map((p) => p.assignee.id));
  const candidates = members.filter((m) => !withPart.has(m.id));

  function toggle(part: PartDTO, done: boolean) {
    startToggle(async () => {
      setOptimisticDone({ id: part.id, done });
      const r = await setPartDoneAction(taskId, part.id, done);
      if (!r.ok) toast.error(r.message);
    });
  }

  return (
    <div className="grid gap-3">
      {isOwner && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {candidates.length > 0
              ? `${candidates.length} member${candidates.length === 1 ? "" : "s"} without a part`
              : "Everyone has a part"}
          </p>
          <AssignPartDialog
            taskId={taskId}
            candidates={candidates}
            trigger={
              <Button size="sm">
                <Plus aria-hidden /> Assign part
              </Button>
            }
          />
        </div>
      )}

      {optimisticParts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center">
          <ClipboardList className="size-5 text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">
            {isOwner ? "Assign parts so everyone knows what to do" : "No parts assigned yet"}
          </p>
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {optimisticParts.map((p) => {
            const mine = p.assignee.id === viewerId;
            return (
              <li key={p.id} className={cn("flex items-start gap-3 px-3 py-3 sm:px-4", mine && "bg-primary/5")}>
                <Checkbox
                  className="mt-1.5"
                  checked={p.done}
                  disabled={!mine || toggling}
                  onCheckedChange={(v) => toggle(p, v === true)}
                  aria-label={
                    mine
                      ? p.done
                        ? "Mark your part as not done"
                        : "Mark your part as done"
                      : `${p.assignee.name}’s part is ${p.done ? "done" : "not done"}`
                  }
                />
                <UserAvatar user={p.assignee} size="sm" className="mt-0.5 shrink-0" />
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-sm font-medium">{p.assignee.name}</span>
                    {mine && (
                      <span className="rounded-full bg-primary/10 px-1.5 text-[11px] font-medium text-primary">You</span>
                    )}
                    {p.done && <span className="text-xs text-emerald-700 dark:text-emerald-400">Done</span>}
                  </div>
                  {p.description ? (
                    <p
                      className={cn(
                        "text-sm break-words whitespace-pre-wrap",
                        p.done && "text-muted-foreground line-through decoration-muted-foreground/50",
                      )}
                    >
                      {p.description}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">No description</p>
                  )}
                  {(p.dueAt || p.priority) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <DueDate dueAt={p.dueAt} done={p.done} />
                      <PriorityBadge priority={p.priority} />
                    </div>
                  )}
                </div>
                {isOwner && (
                  <div className="flex shrink-0 items-center">
                    <AssignPartDialog
                      taskId={taskId}
                      part={p}
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${p.assignee.name}’s part`}>
                          <Pencil />
                        </Button>
                      }
                    />
                    <RemovePartButton taskId={taskId} part={p} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RemovePartButton({ taskId, part }: { taskId: string; part: PartDTO }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${part.assignee.name}’s part`}>
          <Trash2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {part.assignee.name}’s part?</AlertDialogTitle>
          <AlertDialogDescription>
            They stay on the task, but their part{part.done ? " and its done state" : ""} will be removed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await removePartAction(taskId, part.id);
                if (!r.ok) return void toast.error(r.message);
                setOpen(false);
                toast.success("Part removed");
              })
            }
          >
            {pending ? "Removing…" : "Remove part"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
