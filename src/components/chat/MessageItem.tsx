"use client";

import { memo, useTransition, type ReactNode } from "react";
import { AtSign, Check, Loader2 } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MENTION_RE } from "@/lib/mentions";
import { cn } from "@/lib/utils";
import type { MessageDTO, PublicUser } from "@/server/services/types";
import { FileChip } from "./FileChip";
import { LocalTime } from "./LocalTime";

/** Split a body into text and mention chips for users actually mentioned in the message. */
export function renderBody(body: string, mentions: PublicUser[], viewerId: string): ReactNode[] {
  if (mentions.length === 0) return [body];
  const byName = new Map(mentions.map((u) => [u.username.toLowerCase(), u]));
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of body.matchAll(MENTION_RE)) {
    const user = byName.get(match[2].toLowerCase());
    if (!user) continue;
    const start = (match.index ?? 0) + match[1].length;
    const end = start + 1 + match[2].length;
    if (start > last) out.push(body.slice(last, start));
    const isViewer = user.id === viewerId;
    out.push(
      <span
        key={start}
        title={user.name}
        className={cn(
          "rounded px-0.5 font-medium",
          isViewer ? "bg-primary/15 text-primary" : "bg-muted text-foreground",
        )}
      >
        @{match[2]}
      </span>,
    );
    last = end;
  }
  if (last < body.length) out.push(body.slice(last));
  return out;
}

export const MessageItem = memo(function MessageItem({
  message,
  showHeader,
  viewerId,
  followUpId,
  onResolve,
}: {
  message: MessageDTO;
  showHeader: boolean;
  viewerId: string;
  /** Open follow-up addressed to the viewer carried by this message, if any. */
  followUpId: string | null;
  onResolve(mentionId: string): Promise<void>;
}) {
  const [resolving, startResolve] = useTransition();
  const waiting = followUpId !== null;

  return (
    <li
      className={cn(
        "group/msg relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2.5 px-4 hover:bg-muted/40",
        showHeader ? "mt-3 pt-1 first:mt-0" : "pt-0.5",
        waiting && "bg-primary/5 shadow-[inset_2px_0_0_var(--primary)] hover:bg-primary/10",
      )}
    >
      <div className="pt-0.5">
        {showHeader ? (
          <UserAvatar user={message.author} />
        ) : (
          <LocalTime
            date={message.createdAt}
            variant="clock"
            className="invisible block text-right text-[10px] leading-5 whitespace-nowrap text-muted-foreground group-hover/msg:visible group-focus-within/msg:visible"
          />
        )}
      </div>
      <div className="min-w-0 pb-0.5">
        {showHeader && (
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-sm font-semibold">{message.author.name}</span>
            <LocalTime date={message.createdAt} variant="message" className="shrink-0 text-xs text-muted-foreground" />
          </div>
        )}
        {message.body && (
          <p className="text-sm leading-5 break-words whitespace-pre-wrap">
            {renderBody(message.body, message.mentions, viewerId)}
          </p>
        )}
        {message.attachments.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Attachments">
            {message.attachments.map((a) => (
              <li key={a.id} className="max-w-full min-w-0">
                <FileChip attachment={a} />
              </li>
            ))}
          </ul>
        )}
        {waiting && (
          <div className="mt-1.5 mb-1 flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="bg-primary/15 text-primary">
              <AtSign aria-hidden /> Waiting on you
            </Badge>
            <Button
              size="xs"
              variant="outline"
              disabled={resolving}
              onClick={() => startResolve(() => onResolve(followUpId))}
            >
              {resolving ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
              Mark answered
            </Button>
          </div>
        )}
      </div>
    </li>
  );
});
