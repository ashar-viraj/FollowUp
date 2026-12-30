"use client";

import Link from "next/link";
import { BellRing, Clock } from "lucide-react";
import { LocalTime } from "@/components/chat/LocalTime";
import { UserAvatar } from "@/components/UserAvatar";
import { cn } from "@/lib/utils";
import type { NotificationDTO } from "@/server/services/types";
import { notificationDetail, notificationSegments } from "./sentence";

/** One notification as a link; `onOpen` runs on click (used to mark it read). */
export function NotificationItem({
  notification: n,
  onOpen,
  className,
}: {
  notification: NotificationDTO;
  onOpen?(n: NotificationDTO): void;
  className?: string;
}) {
  const unread = n.readAt === null;
  const detail = notificationDetail(n);
  return (
    <Link
      href={n.href}
      onClick={() => onOpen?.(n)}
      className={cn(
        "flex min-w-0 items-start gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        className,
      )}
    >
      {n.actor ? (
        <UserAvatar user={n.actor} />
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          {n.type === "DUE_SOON" ? <Clock className="size-4" aria-hidden /> : <BellRing className="size-4" aria-hidden />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn("block break-words", unread ? "text-foreground" : "text-muted-foreground")}>
          {notificationSegments(n).map((s, i) =>
            s.strong ? (
              <span key={i} className="font-medium text-foreground">
                {s.text}
              </span>
            ) : (
              <span key={i}>{s.text}</span>
            ),
          )}
        </span>
        {detail && <span className="mt-0.5 line-clamp-2 block text-xs break-words text-muted-foreground">“{detail}”</span>}
        <LocalTime date={n.createdAt} className="mt-0.5 block text-xs text-muted-foreground" />
      </span>
      {unread ? (
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
          <span className="sr-only">Unread</span>
        </span>
      ) : (
        <span className="size-2 shrink-0" aria-hidden />
      )}
    </Link>
  );
}
