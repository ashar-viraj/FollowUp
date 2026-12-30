"use client";

import { useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";

let shared: Socket | null = null;

/** The tab-wide socket, created on first use. Browser only. */
export function getSocket(): Socket {
  if (!shared) {
    shared = io({ withCredentials: true, transports: ["websocket", "polling"] });
  }
  return shared;
}

// The socket instance never changes once created, so there is nothing to subscribe to.
const subscribe = () => () => {};
const getServerSnapshot = (): Socket | null => null;

/** One shared Socket.IO connection per browser tab. Returns null during SSR and hydration. */
export function useSocket(): Socket | null {
  return useSyncExternalStore<Socket | null>(subscribe, getSocket, getServerSnapshot);
}
