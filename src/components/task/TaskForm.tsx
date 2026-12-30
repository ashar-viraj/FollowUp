"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createTaskAction } from "@/app/(app)/tasks/actions";
import { updateTaskAction } from "@/app/(app)/tasks/[taskId]/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { endOfLocalDay, toDateInputValue } from "@/lib/due-date";
import { LIMITS } from "@/lib/validation";
import type { Priority } from "@/server/services/types";
import { PRIORITY_LABELS } from "./PriorityBadge";

export type TaskFormValues = {
  id: string;
  title: string;
  description: string | null;
  dueAt: Date | string | null;
  priority: Priority;
};

/** Create a task (no `task`) or edit one (`task` given; calls `onSaved` when done). */
export function TaskForm({
  task,
  onSaved,
  onCancel,
}: {
  task?: TaskFormValues;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [due, setDue] = useState(toDateInputValue(task?.dueAt ? new Date(task.dueAt) : null));
  const [priority, setPriority] = useState<Priority>(task?.priority ?? "MEDIUM");
  const [pending, start] = useTransition();
  const idPrefix = task ? `edit-${task.id}` : "new-task";

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Title is required");
      return;
    }
    const input = {
      title,
      description: description.trim() ? description : null,
      dueAt: due ? endOfLocalDay(due) : null,
      priority,
    };
    start(async () => {
      if (task) {
        const r = await updateTaskAction(task.id, input);
        if (!r.ok) return void toast.error(r.message);
        toast.success("Task updated");
        onSaved?.();
      } else {
        const r = await createTaskAction(input);
        if (!r.ok) return void toast.error(r.message);
        toast.success("Task created", { description: "Next, add friends and assign parts." });
        router.push(`/tasks/${r.data.id}`);
      }
    });
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-title`}>Title</Label>
        <Input
          id={`${idPrefix}-title`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={LIMITS.titleMax}
          placeholder="Plan the team offsite"
          required
          autoFocus={!task}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-description`}>
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id={`${idPrefix}-description`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={LIMITS.taskDescriptionMax}
          rows={4}
          placeholder="What needs to happen, and any details people should know"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-due`}>
            Due date <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input id={`${idPrefix}-due`} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-priority`}>Priority</Label>
          <Select value={priority} onValueChange={(v) => setPriority(v as Priority)}>
            <SelectTrigger id={`${idPrefix}-priority`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["HIGH", "MEDIUM", "LOW"] as const).map((p) => (
                <SelectItem key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={pending || !title.trim()}>
          {pending ? (task ? "Saving…" : "Creating…") : task ? "Save changes" : "Create task"}
        </Button>
      </div>
    </form>
  );
}
