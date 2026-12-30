"use client";

import { useEffect, useRef } from "react";
import type { MessageDTO } from "@/server/services/types";
import { useSocket } from "./useSocket";

/** Window event fired after every successful `task:join` ack (detail: `{ taskId }`). */
export const TASK_JOINED_EVENT = "followup:task-joined";

export type TaskChannelHandlers = {
  onMessage?(m: MessageDTO): void;
  onChanged?(): void;
  onRemoved?(): void;
};

/**
 * Join `task:<taskId>` while mounted (re-joining after every reconnect) and route
 * its events to the handlers. Handlers live in a ref, so changing them doesn't re-join.
 */
export function useTaskChannel(taskId: string, handlers: TaskChannelHandlers): void {
  const socket = useSocket();
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    if (!socket || !taskId) return;

    const join = () => {
      socket.emit("task:join", { taskId }, (ack: { ok: boolean; error?: string } | undefined) => {
        if (ack && !ack.ok) ref.current.onRemoved?.();
        else if (ack?.ok) {
          // Tell listeners (the chat) the room is live, so they can fetch anything
          // posted between the server render / disconnect and this join.
          window.dispatchEvent(new CustomEvent(TASK_JOINED_EVENT, { detail: { taskId } }));
        }
      });
    };
    const onMessage = (m: MessageDTO) => {
      if (m.taskId === taskId) ref.current.onMessage?.(m);
    };
    const onChanged = (p: { taskId?: string } | undefined) => {
      if (!p?.taskId || p.taskId === taskId) ref.current.onChanged?.();
    };
    const onRemoved = (p: { taskId?: string } | undefined) => {
      if (!p?.taskId || p.taskId === taskId) ref.current.onRemoved?.();
    };

    socket.on("connect", join);
    socket.on("message:new", onMessage);
    socket.on("task:changed", onChanged);
    socket.on("task:removed", onRemoved);
    if (socket.connected) join();

    return () => {
      socket.off("connect", join);
      socket.off("message:new", onMessage);
      socket.off("task:changed", onChanged);
      socket.off("task:removed", onRemoved);
      socket.emit("task:leave", { taskId });
    };
  }, [socket, taskId]);
}
