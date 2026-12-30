"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { addMemberAction, removeMemberAction } from "@/app/(app)/tasks/[taskId]/actions";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { PublicUser, TaskMemberDTO } from "@/server/services/types";

export function MembersPanel({
  taskId,
  members,
  viewerId,
  isOwner,
  addable,
  partDoneByUser,
}: {
  taskId: string;
  members: TaskMemberDTO[];
  viewerId: string;
  isOwner: boolean;
  /** Owner only: friends who aren't members yet. */
  addable: PublicUser[];
  /** userId → done, for members who have a part. */
  partDoneByUser: Record<string, boolean>;
}) {
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {members.length} member{members.length === 1 ? "" : "s"}
        </p>
        {isOwner && <AddFriendPicker taskId={taskId} addable={addable} />}
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {members.map((m) => {
          const done = partDoneByUser[m.id];
          return (
            <li key={m.id} className={cn("flex items-center gap-3 px-3 py-2.5 sm:px-4", m.id === viewerId && "bg-primary/5")}>
              <UserAvatar user={m} />
              <div className="grid min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium">{m.name}</span>
                  {m.id === viewerId && (
                    <span className="rounded-full bg-primary/10 px-1.5 text-[11px] font-medium text-primary">You</span>
                  )}
                </div>
                <span className="truncate text-xs text-muted-foreground">
                  @{m.username}
                  {done === undefined ? " · no part" : done ? " · part done" : " · part in progress"}
                </span>
              </div>
              <Badge variant={m.role === "OWNER" ? "secondary" : "outline"} className="shrink-0">
                {m.role === "OWNER" ? "Owner" : "Member"}
              </Badge>
              {isOwner && m.role !== "OWNER" && <RemoveMemberButton taskId={taskId} member={m} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AddFriendPicker({ taskId, addable }: { taskId: string; addable: PublicUser[] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  function add(user: PublicUser) {
    start(async () => {
      const r = await addMemberAction(taskId, user.id);
      if (!r.ok) return void toast.error(r.message);
      toast.success(`${user.name} added to the task`);
      setOpen(false);
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" disabled={pending}>
          <UserPlus aria-hidden /> {pending ? "Adding…" : "Add friend"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        {addable.length === 0 ? (
          <div className="grid gap-2 p-4 text-sm">
            <p className="text-muted-foreground">All your friends are already on this task, or you haven’t added any yet.</p>
            <Link href="/friends" className="font-medium text-primary underline-offset-4 hover:underline">
              Find friends
            </Link>
          </div>
        ) : (
          <Command>
            <CommandInput placeholder="Search friends…" aria-label="Search friends" />
            <CommandList>
              <CommandEmpty>No friends found.</CommandEmpty>
              <CommandGroup heading="Your friends">
                {addable.map((f) => (
                  <CommandItem
                    key={f.id}
                    value={`${f.name} ${f.username}`}
                    disabled={pending}
                    onSelect={() => add(f)}
                  >
                    <UserAvatar user={f} size="sm" />
                    <span className="truncate">{f.name}</span>
                    <span className="truncate text-xs text-muted-foreground">@{f.username}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}

function RemoveMemberButton({ taskId, member }: { taskId: string; member: TaskMemberDTO }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${member.name} from the task`}>
          <UserMinus />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {member.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            They’ll lose access to this task and its chat, and their part will be deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await removeMemberAction(taskId, member.id);
                if (!r.ok) return void toast.error(r.message);
                setOpen(false);
                toast.success(`${member.name} removed`);
              })
            }
          >
            {pending ? "Removing…" : "Remove"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
