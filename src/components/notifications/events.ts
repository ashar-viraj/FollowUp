// A same-tab signal so the bell and the /notifications page stay in sync after
// either one marks notifications read (the server sends no event for reads).

export const NOTIFICATIONS_CHANGED = "followup:notifications-changed";

export type NotificationsChangedSource = "bell" | "page";

export function emitNotificationsChanged(source: NotificationsChangedSource): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED, { detail: { source } }));
}

/** Listen for changes made by the other side; returns an unsubscribe function. */
export function onNotificationsChanged(ignore: NotificationsChangedSource, cb: () => void): () => void {
  const listener = (e: Event) => {
    if ((e as CustomEvent<{ source?: string }>).detail?.source !== ignore) cb();
  };
  window.addEventListener(NOTIFICATIONS_CHANGED, listener);
  return () => window.removeEventListener(NOTIFICATIONS_CHANGED, listener);
}
