"use client";

import { useEffect, useRef } from "react";
import type { NotificationType } from "@/server/services/types";
import { useSocket } from "./useSocket";

export type NotificationNewPayload = { id: string; type: NotificationType; unreadCount: number };

export type UserEventHandlers = {
  onNotification?(p: NotificationNewPayload): void;
};

/** Subscribe to events sent to the signed-in user's room (`user:<id>`). */
export function useUserEvents(handlers: UserEventHandlers): void {
  const socket = useSocket();
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    if (!socket) return;
    const onNotification = (p: NotificationNewPayload) => ref.current.onNotification?.(p);
    socket.on("notification:new", onNotification);
    return () => {
      socket.off("notification:new", onNotification);
    };
  }, [socket]);
}
