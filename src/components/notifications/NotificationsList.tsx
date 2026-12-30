"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { markNotificationsReadAction } from "@/app/(app)/notifications/actions";
import { dayKey, formatDayHeading } from "@/components/chat/format";
import { useHydrated } from "@/components/chat/useHydrated";
import { useNow } from "@/components/chat/useNow";
import { Button } from "@/components/ui/button";
import { useUserEvents } from "@/hooks/useUserEvents";
import type { NotificationDTO } from "@/server/services/types";
import { emitNotificationsChanged, onNotificationsChanged } from "./events";
import { NotificationItem } from "./NotificationItem";

/** The full notification list grouped by day (in the viewer's time zone), kept live. */
export function NotificationsList({ items, emptyText }: { items: NotificationDTO[]; emptyText: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const now = useNow();
  // Before hydration group in UTC so the server HTML matches; local zone right after.
  const tz = hydrated ? undefined : "UTC";
  const locale = hydrated ? undefined : "en-US";

  useUserEvents({ onNotification: () => router.refresh() });
  useEffect(() => onNotificationsChanged("page", () => router.refresh()), [router]);

  if (items.length === 0) {
    return <p className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  const groups: { key: string; heading: string; items: NotificationDTO[] }[] = [];
  for (const n of items) {
    const key = dayKey(n.createdAt, tz);
    const last = groups.at(-1);
    if (last && last.key === key) last.items.push(n);
    else groups.push({ key, heading: formatDayHeading(n.createdAt, now, tz, locale), items: [n] });
  }

  const open = (n: NotificationDTO) => {
    if (n.readAt !== null) return;
    void markNotificationsReadAction([n.id]).then((r) => {
      if (!r.ok) toast.error(r.message);
      else emitNotificationsChanged("page");
    });
  };

  return (
    <div className="grid gap-6">
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`day-${g.key}`}>
          <h2 id={`day-${g.key}`} className="mb-1 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {g.heading}
          </h2>
          <ul className="grid gap-0.5">
            {g.items.map((n) => (
              <li key={n.id}>
                <NotificationItem notification={n} onOpen={open} className={n.readAt === null ? "bg-primary/5" : undefined} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || pending}
      onClick={async () => {
        setPending(true);
        const r = await markNotificationsReadAction("all");
        setPending(false);
        if (!r.ok) toast.error(r.message);
        else emitNotificationsChanged("page");
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCheck aria-hidden />}
      Mark all read
    </Button>
  );
}
