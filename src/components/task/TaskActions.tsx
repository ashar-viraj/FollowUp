"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LogOut, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteTaskAction, leaveTaskAction } from "@/app/(app)/tasks/[taskId]/actions";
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cancelExpectedRemoval, expectRemoval } from "./realtime-suppress";
import { TaskForm, type TaskFormValues } from "./TaskForm";

/** Owner: Edit + Delete. Member: Leave task. */
export function TaskActions({ isOwner, task }: { isOwner: boolean; task: TaskFormValues }) {
  return isOwner ? <OwnerActions task={task} /> : <LeaveButton taskId={task.id} />;
}

function OwnerActions({ task }: { task: TaskFormValues }) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, start] = useTransition();

  function onDelete() {
    start(async () => {
      expectRemoval(task.id);
      const r = await deleteTaskAction(task.id);
      if (!r.ok) {
        cancelExpectedRemoval(task.id);
        toast.error(r.message);
        return;
      }
      setDeleteOpen(false);
      toast.success("Task deleted");
      router.replace("/");
    });
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Pencil aria-hidden /> Edit
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit task</DialogTitle>
            <DialogDescription>Changes are visible to everyone on this task.</DialogDescription>
          </DialogHeader>
          <TaskForm task={task} onSaved={() => setEditOpen(false)} onCancel={() => setEditOpen(false)} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={(o) => !pending && setDeleteOpen(o)}>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Delete task">
            <Trash2 />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this task?</AlertDialogTitle>
            <AlertDialogDescription>
              “{task.title}” and its parts, chat, files and activity will be deleted for everyone. This can’t be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={onDelete} disabled={pending}>
              {pending ? "Deleting…" : "Delete task"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LeaveButton({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  function onLeave() {
    start(async () => {
      expectRemoval(taskId);
      const r = await leaveTaskAction(taskId);
      if (!r.ok) {
        cancelExpectedRemoval(taskId);
        toast.error(r.message);
        return;
      }
      setOpen(false);
      toast.success("You left the task");
      router.replace("/");
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="shrink-0">
          <LogOut aria-hidden /> Leave task
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave this task?</AlertDialogTitle>
          <AlertDialogDescription>
            Your part will be removed and you’ll lose access to the chat. The owner can add you back later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onLeave} disabled={pending}>
            {pending ? "Leaving…" : "Leave task"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
