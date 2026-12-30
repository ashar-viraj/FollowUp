"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { MessagesSquare } from "lucide-react";
import { toast } from "sonner";
import {
  listTaskFollowUpsAction,
  resolveFollowUpAction,
  type OpenFollowUpRef,
} from "@/app/(app)/follow-ups/actions";
import { Card } from "@/components/ui/card";
import { useSocket } from "@/hooks/useSocket";
import { TASK_JOINED_EVENT } from "@/hooks/useTaskChannel";
import { readErrorMessage } from "@/lib/upload";
import type { MessageDTO, PublicUser, TaskMemberDTO } from "@/server/services/types";
import { Composer } from "./Composer";
import { mergeMessages, reviveMessage } from "./format";
import { MessageList } from "./MessageList";

type Page = { messages: MessageDTO[]; nextCursor: string | null };

/** Max pages fetched when catching up after a reconnect before giving up on finding overlap. */
const CATCH_UP_MAX_PAGES = 5;

async function fetchPage(taskId: string, cursor: string | null): Promise<Page> {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/messages${qs}`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readErrorMessage(res, "Couldn't load messages"));
  const json = (await res.json()) as { messages: Parameters<typeof reviveMessage>[0][]; nextCursor: string | null };
  return { messages: json.messages.map(reviveMessage), nextCursor: json.nextCursor };
}

export function ChatPanel({
  taskId,
  viewer,
  members,
  initialMessages,
  initialCursor,
  initialFollowUps,
}: {
  taskId: string;
  viewer: PublicUser;
  members: TaskMemberDTO[];
  initialMessages: MessageDTO[];
  initialCursor: string | null;
  initialFollowUps: OpenFollowUpRef[];
}) {
  const socket = useSocket();
  const [messages, setMessages] = useState(initialMessages);
  const [nextCursor, setNextCursor] = useState(initialCursor);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [followUps, setFollowUps] = useState(initialFollowUps);
  const loadingOlderRef = useRef(false);

  // A server re-render (router.refresh after task:changed) brings a fresh newest page
  // and fresh follow-ups: fold them in instead of discarding local state.
  const [prevInitialMessages, setPrevInitialMessages] = useState(initialMessages);
  if (prevInitialMessages !== initialMessages) {
    setPrevInitialMessages(initialMessages);
    setMessages((cur) => mergeMessages(cur, initialMessages));
  }
  const [prevInitialFollowUps, setPrevInitialFollowUps] = useState(initialFollowUps);
  if (prevInitialFollowUps !== initialFollowUps) {
    setPrevInitialFollowUps(initialFollowUps);
    setFollowUps(initialFollowUps);
  }

  const followUpByMessage = useMemo(() => new Map(followUps.map((f) => [f.messageId, f.id])), [followUps]);

  const refreshFollowUps = useCallback(async () => {
    const r = await listTaskFollowUpsAction(taskId);
    if (r.ok) setFollowUps(r.data);
  }, [taskId]);

  /** New messages from the socket, the composer or a catch-up fetch. */
  const receive = useCallback(
    (incoming: MessageDTO[]) => {
      if (incoming.length === 0) return;
      setMessages((cur) => mergeMessages(cur, incoming));
      // Posting in the task answers all of the viewer's open follow-ups here.
      if (incoming.some((m) => m.author.id === viewer.id)) setFollowUps([]);
      if (incoming.some((m) => m.author.id !== viewer.id && m.mentions.some((u) => u.id === viewer.id))) {
        void refreshFollowUps();
      }
    },
    [viewer.id, refreshFollowUps],
  );

  const onSocketMessage = useEffectEvent((raw: Parameters<typeof reviveMessage>[0]) => {
    if (raw?.taskId !== taskId) return;
    receive([reviveMessage(raw)]);
  });

  // After a reconnect, fetch newest pages until they overlap what we have.
  const catchUp = useEffectEvent(async () => {
    const known = new Set(messages.map((m) => m.id));
    try {
      let collected: MessageDTO[] = [];
      let cursor: string | null = null;
      let overlapped = false;
      for (let i = 0; i < CATCH_UP_MAX_PAGES; i++) {
        const page = await fetchPage(taskId, cursor);
        collected = [...page.messages, ...collected];
        cursor = page.nextCursor;
        if (known.size === 0 || !cursor || page.messages.some((m) => known.has(m.id))) {
          overlapped = true;
          break;
        }
      }
      if (overlapped) {
        setMessages((cur) => mergeMessages(cur, collected));
      } else {
        // Too far behind: restart from the freshly fetched window.
        setMessages(collected);
        setNextCursor(cursor);
      }
      void refreshFollowUps();
    } catch (e) {
      console.error("[chat] catch-up failed", e);
    }
  });

  useEffect(() => {
    if (!socket) return;
    const onMessage = (raw: Parameters<typeof reviveMessage>[0]) => onSocketMessage(raw);
    socket.on("message:new", onMessage);
    return () => {
      socket.off("message:new", onMessage);
    };
  }, [socket]);

  // After EVERY successful room join (first one included), fetch what we may have
  // missed: messages posted between the server render and the join, or while
  // disconnected. Merging by id makes this idempotent.
  useEffect(() => {
    const onJoined = (e: Event) => {
      if ((e as CustomEvent<{ taskId: string }>).detail?.taskId === taskId) void catchUp();
    };
    window.addEventListener(TASK_JOINED_EVENT, onJoined);
    return () => window.removeEventListener(TASK_JOINED_EVENT, onJoined);
  }, [taskId]);

  /** Load the next older page. Resolves to how many messages were added. */
  const loadOlder = useCallback(async (): Promise<number> => {
    if (!nextCursor || loadingOlderRef.current) return 0;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await fetchPage(taskId, nextCursor);
      setMessages((cur) => mergeMessages(cur, page.messages));
      setNextCursor(page.nextCursor);
      return page.messages.length;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load older messages");
      return 0;
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [taskId, nextCursor]);

  const resolve = useCallback(
    async (mentionId: string) => {
      setFollowUps((cur) => cur.filter((f) => f.id !== mentionId));
      const r = await resolveFollowUpAction(mentionId);
      if (r.ok) toast.success("Marked as answered");
      else {
        toast.error(r.message);
        void refreshFollowUps();
      }
    },
    [refreshFollowUps],
  );

  return (
    <Card className="flex h-full min-h-96 flex-col gap-0 py-0">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <MessagesSquare className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="font-medium">Chat</h2>
        <span className="text-xs text-muted-foreground">
          {members.length} {members.length === 1 ? "member" : "members"}
        </span>
      </div>
      <MessageList
        messages={messages}
        viewerId={viewer.id}
        followUpByMessage={followUpByMessage}
        hasOlder={nextCursor !== null}
        loadingOlder={loadingOlder}
        onLoadOlder={loadOlder}
        onResolve={resolve}
      />
      <Composer taskId={taskId} viewer={viewer} members={members} onSent={(m) => receive([m])} />
    </Card>
  );
}
