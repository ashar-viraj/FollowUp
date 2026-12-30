"use client";

import { useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";

let shared: Socket | null = null;
const listeners = new Set<() => void>();

/** The tab-wide socket, created on first use. Browser only. */
export function getSocket(): Socket {
  if (!shared) {
    shared = io({ withCredentials: true, transports: ["websocket", "polling"] });
  }
  return shared;
}

/**
 * Drop the tab-wide socket. Call on sign-out and sign-in: the socket authenticates
 * once at handshake, so it would otherwise keep acting as the previous user.
 * Components using useSocket() get a fresh connection (and re-join their rooms).
 */
export function resetSocket(): void {
  if (!shared) return;
  shared.removeAllListeners();
  shared.disconnect();
  shared = null;
  for (const l of listeners) l();
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
const getServerSnapshot = (): Socket | null => null;

/** One shared Socket.IO connection per browser tab. Returns null during SSR and hydration. */
export function useSocket(): Socket | null {
  return useSyncExternalStore<Socket | null>(subscribe, getSocket, getServerSnapshot);
}
