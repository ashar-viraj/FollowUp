"use client";
import { useState, useTransition } from "react";
import { Check, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import {
  cancelFriendRequestAction,
  removeFriendAction,
  respondFriendRequestAction,
  sendFriendRequestAction,
} from "@/app/(app)/friends/actions";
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
import type { PublicUser } from "@/server/services/types";

export function AddFriendButton({ user }: { user: PublicUser }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await sendFriendRequestAction(user.id);
          if (!r.ok) return void toast.error(r.message);
          toast.success(r.data.status === "ACCEPTED" ? `You and ${user.name} are now friends` : "Friend request sent");
        })
      }
    >
      <UserPlus aria-hidden /> {pending ? "Sending…" : "Add friend"}
    </Button>
  );
}

export function RespondButtons({ requestId, user }: { requestId: string; user: PublicUser }) {
  const [pending, start] = useTransition();
  const respond = (accept: boolean) =>
    start(async () => {
      const r = await respondFriendRequestAction(requestId, accept);
      if (!r.ok) return void toast.error(r.message);
      toast.success(accept ? `You and ${user.name} are now friends` : "Request declined");
    });
  return (
    <>
      <Button size="sm" disabled={pending} onClick={() => respond(true)}>
        <Check aria-hidden /> Accept
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => respond(false)}
        aria-label={`Decline ${user.name}’s request`}
      >
        <X aria-hidden /> <span className="hidden sm:inline">Decline</span>
      </Button>
    </>
  );
}

export function AcceptButton({ requestId, user }: { requestId: string; user: PublicUser }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await respondFriendRequestAction(requestId, true);
          if (!r.ok) return void toast.error(r.message);
          toast.success(`You and ${user.name} are now friends`);
        })
      }
    >
      <Check aria-hidden /> {pending ? "Accepting…" : "Accept"}
    </Button>
  );
}

export function CancelRequestButton({ requestId }: { requestId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await cancelFriendRequestAction(requestId);
          if (!r.ok) return void toast.error(r.message);
          toast.success("Request cancelled");
        })
      }
    >
      {pending ? "Cancelling…" : "Cancel"}
    </Button>
  );
}

export function RemoveFriendButton({ user }: { user: PublicUser }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Remove ${user.name} from friends`}>
          <X aria-hidden /> <span className="hidden sm:inline">Remove</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {user.name} from your friends?</AlertDialogTitle>
          <AlertDialogDescription>
            You won’t be able to add each other to new tasks. Tasks you already share aren’t affected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await removeFriendAction(user.id);
                if (!r.ok) return void toast.error(r.message);
                setOpen(false);
                toast.success(`${user.name} removed from friends`);
              })
            }
          >
            {pending ? "Removing…" : "Remove friend"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
