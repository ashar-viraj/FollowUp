import Link from "next/link";
import { MessagesSquare, Paperclip } from "lucide-react";
import { excerpt } from "@/components/chat/format";
import { LocalTime } from "@/components/chat/LocalTime";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import type { FollowUpDTO } from "@/server/services/types";
import { MarkAnsweredButton } from "./MarkAnsweredButton";

/** One follow-up: who asked whom, where, what, when, and what you can do about it. */
export function FollowUpRow({ followUp: f, direction }: { followUp: FollowUpDTO; direction: "received" | "sent" }) {
  const other = direction === "received" ? f.requester : f.mentioned;
  const resolved = f.resolvedAt !== null;
  const files = f.message.attachments.length;
  const text = f.message.body ? excerpt(f.message.body, 200) : null;

  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 gap-3">
        <UserAvatar user={other} />
        <div className="min-w-0 flex-1">
          <p className="text-sm break-words">
            {direction === "received" ? (
              <>
                <span className="font-medium">{other.name}</span>{" "}
                <span className="text-muted-foreground">{resolved ? "asked you in" : "is waiting on you in"}</span>{" "}
              </>
            ) : (
              <>
                <span className="text-muted-foreground">{resolved ? "You asked" : "Waiting on"}</span>{" "}
                <span className="font-medium">{other.name}</span>{" "}
                <span className="text-muted-foreground">in</span>{" "}
              </>
            )}
            <Link href={`/tasks/${f.taskId}`} className="font-medium hover:underline">
              {f.taskTitle}
            </Link>
          </p>
          {text && <p className="mt-1 line-clamp-2 text-sm break-words text-muted-foreground">“{text}”</p>}
          {files > 0 && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Paperclip className="size-3" aria-hidden /> {files} {files === 1 ? "file" : "files"}
            </p>
          )}
          <p className="mt-1.5 text-xs text-muted-foreground">
            Asked <LocalTime date={f.message.createdAt} />
            {f.resolvedAt && (
              <>
                {" · "}answered <LocalTime date={f.resolvedAt} />
              </>
            )}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 pl-11 sm:pl-0">
        {direction === "received" && !resolved && <MarkAnsweredButton mentionId={f.id} />}
        <Button asChild variant="ghost" size="sm">
          <Link href={`/tasks/${f.taskId}#chat`}>
            <MessagesSquare aria-hidden /> Open chat
          </Link>
        </Button>
      </div>
    </li>
  );
}
