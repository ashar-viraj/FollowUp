"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { assignPartAction } from "@/app/(app)/tasks/[taskId]/actions";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { endOfLocalDay, toDateInputValue } from "@/lib/due-date";
import { LIMITS } from "@/lib/validation";
import type { PartDTO, Priority, PublicUser } from "@/server/services/types";
import { PRIORITY_LABELS } from "./PriorityBadge";

/**
 * Owner only. Without `part`: assign a new part to one of `candidates` (members without a part).
 * With `part`: edit it. `assignPart` replaces the whole part, so every field is always sent.
 */
export function AssignPartDialog({
  taskId,
  candidates = [],
  part,
  trigger,
}: {
  taskId: string;
  candidates?: PublicUser[];
  part?: PartDTO;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{part ? `Edit ${part.assignee.name}’s part` : "Assign a part"}</DialogTitle>
          <DialogDescription>
            {part ? "Update what they need to do." : "Pick a member and describe what they need to do."}
          </DialogDescription>
        </DialogHeader>
        <PartForm taskId={taskId} candidates={candidates} part={part} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PartForm({
  taskId,
  candidates,
  part,
  onDone,
}: {
  taskId: string;
  candidates: PublicUser[];
  part?: PartDTO;
  onDone: () => void;
}) {
  const [assigneeId, setAssigneeId] = useState(part?.assignee.id ?? (candidates.length === 1 ? candidates[0].id : ""));
  const [description, setDescription] = useState(part?.description ?? "");
  const [due, setDue] = useState(toDateInputValue(part?.dueAt ? new Date(part.dueAt) : null));
  const [priority, setPriority] = useState<Priority | "none">(part?.priority ?? "none");
  const [pending, start] = useTransition();
  const idp = part ? `part-${part.id}` : "new-part";
  const noCandidates = !part && candidates.length === 0;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!assigneeId) {
      toast.error("Choose who this part is for");
      return;
    }
    start(async () => {
      const r = await assignPartAction(taskId, {
        assigneeId,
        description: description.trim() ? description : null,
        dueAt: due ? endOfLocalDay(due) : null,
        priority: priority === "none" ? null : priority,
      });
      if (!r.ok) return void toast.error(r.message);
      toast.success(part ? "Part updated" : `Part assigned to ${r.data.assignee.name}`);
      onDone();
    });
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idp}-assignee`}>Assignee</Label>
        {part ? (
          <div id={`${idp}-assignee`} className="flex items-center gap-2 text-sm">
            <UserAvatar user={part.assignee} size="sm" />
            {part.assignee.name}
            <span className="text-muted-foreground">@{part.assignee.username}</span>
          </div>
        ) : noCandidates ? (
          <p id={`${idp}-assignee`} className="text-sm text-muted-foreground">
            Everyone on this task already has a part. Add more members first.
          </p>
        ) : (
          <Select value={assigneeId} onValueChange={setAssigneeId}>
            <SelectTrigger id={`${idp}-assignee`} className="w-full">
              <SelectValue placeholder="Choose a member" />
            </SelectTrigger>
            <SelectContent position="popper">
              {candidates.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name} <span className="text-muted-foreground">@{m.username}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idp}-description`}>What should they do?</Label>
        <Textarea
          id={`${idp}-description`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={LIMITS.partDescriptionMax}
          rows={3}
          placeholder="Book the hotel for 3 nights"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${idp}-due`}>
            Due date <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input id={`${idp}-due`} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${idp}-priority`}>Priority</Label>
          <Select value={priority} onValueChange={(v) => setPriority(v as Priority | "none")}>
            <SelectTrigger id={`${idp}-priority`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              {(["HIGH", "MEDIUM", "LOW"] as const).map((p) => (
                <SelectItem key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || noCandidates || !assigneeId}>
          {pending ? "Saving…" : part ? "Save part" : "Assign part"}
        </Button>
      </DialogFooter>
    </form>
  );
}
