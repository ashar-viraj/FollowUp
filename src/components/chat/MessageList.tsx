"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, Loader2, MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MessageDTO } from "@/server/services/types";
import { GROUP_WINDOW_MS } from "./format";
import { MessageItem } from "./MessageItem";

/** Within this many px of the bottom counts as "at the bottom". */
const NEAR_BOTTOM_PX = 80;

export function MessageList({
  messages,
  viewerId,
  followUpByMessage,
  hasOlder,
  loadingOlder,
  onLoadOlder,
  onResolve,
}: {
  messages: MessageDTO[];
  viewerId: string;
  /** messageId → open follow-up (mention) id addressed to the viewer */
  followUpByMessage: Map<string, string>;
  hasOlder: boolean;
  loadingOlder: boolean;
  /** Loads the next older page; resolves to the number of messages added. */
  onLoadOlder(): Promise<number>;
  onResolve(mentionId: string): Promise<void>;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  /** Scroll geometry captured before prepending an older page, restored after it renders. */
  const anchorRef = useRef<{ height: number; top: number } | null>(null);
  const prevLastIdRef = useRef<string | null>(null);

  const last = messages.at(-1);
  const lastId = last?.id ?? null;
  const [atBottom, setAtBottom] = useState(true);
  /** Id of the newest message the viewer has seen while at the bottom. */
  const [seenLastId, setSeenLastId] = useState(lastId);
  const showNewPill = !atBottom && lastId !== null && lastId !== seenLastId && last?.author.id !== viewerId;

  // Start at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    prevLastIdRef.current = lastId;
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep position when older messages are prepended; stick to the bottom for new ones.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const anchor = anchorRef.current;
    if (anchor) {
      anchorRef.current = null;
      el.scrollTop = anchor.top + (el.scrollHeight - anchor.height);
    }
    const prevLast = prevLastIdRef.current;
    prevLastIdRef.current = lastId;
    if (lastId !== null && lastId !== prevLast) {
      const own = messages.at(-1)?.author.id === viewerId;
      if (atBottomRef.current || own) el.scrollTop = el.scrollHeight;
    }
  }, [messages, lastId, viewerId]);

  // Stay pinned to the bottom when the viewport changes size: the chat column being
  // shown after starting hidden (mobile tab), or the composer growing.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let hidden = false;
    let stickOnShow = true;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight === 0) {
        // display:none (e.g. the Details tab on mobile): remember whether we were pinned.
        if (!hidden) stickOnShow = atBottomRef.current;
        hidden = true;
        return;
      }
      const stick = hidden ? stickOnShow : atBottomRef.current;
      hidden = false;
      if (stick) {
        atBottomRef.current = true;
        el.scrollTop = el.scrollHeight;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const loadOlder = async () => {
    const el = scrollRef.current;
    if (!el || !hasOlder || loadingOlder) return;
    anchorRef.current = { height: el.scrollHeight, top: el.scrollTop };
    const added = await onLoadOlder();
    if (added === 0) anchorRef.current = null;
  };
  const onSentinelVisible = useEffectEvent(() => void loadOlder());

  // Load older pages when the top sentinel scrolls into view.
  useEffect(() => {
    const root = scrollRef.current;
    const target = sentinelRef.current;
    if (!root || !target || !hasOlder) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onSentinelVisible();
      },
      { root, rootMargin: "200px 0px 0px 0px" },
    );
    io.observe(target);
    return () => io.disconnect();
  }, [hasOlder]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || el.clientHeight === 0) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    // Leaving the bottom: everything up to now has been seen.
    if (near || atBottomRef.current) setSeenLastId(lastId);
    atBottomRef.current = near;
    setAtBottom(near);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} onScroll={onScroll} className="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain">
        {hasOlder && (
          <div ref={sentinelRef} className="flex justify-center px-4 pt-3">
            <Button variant="ghost" size="xs" disabled={loadingOlder} onClick={() => void loadOlder()}>
              {loadingOlder ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {loadingOlder ? "Loading…" : "Load older messages"}
            </Button>
          </div>
        )}
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <MessagesSquare className="size-8 text-muted-foreground/60" aria-hidden />
            <p className="max-w-64 text-sm text-muted-foreground">
              No messages yet. Tag someone with @ to ask for an update.
            </p>
          </div>
        ) : (
          <ol className="flex flex-col py-3" aria-live="polite" aria-relevant="additions" aria-label="Messages">
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const grouped =
                prev !== undefined &&
                prev.author.id === m.author.id &&
                m.createdAt.getTime() - prev.createdAt.getTime() <= GROUP_WINDOW_MS;
              return (
                <MessageItem
                  key={m.id}
                  message={m}
                  showHeader={!grouped}
                  viewerId={viewerId}
                  followUpId={followUpByMessage.get(m.id) ?? null}
                  onResolve={onResolve}
                />
              );
            })}
          </ol>
        )}
      </div>
      {showNewPill && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button size="sm" className="pointer-events-auto rounded-full shadow-md" onClick={scrollToBottom}>
            New messages <ArrowDown aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
