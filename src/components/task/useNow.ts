"use client";
import { useSyncExternalStore } from "react";

// One shared clock for every date label on the page, ticking once a minute.
let cached: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function tick() {
  cached = Date.now();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    cached = Date.now();
    timer = setInterval(tick, 60_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

function getSnapshot() {
  if (cached === null) cached = Date.now();
  return cached;
}

/**
 * The current time in ms, refreshed every minute. `null` during SSR and hydration,
 * so labels that depend on the viewer's clock and time zone only render in the browser.
 */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}
