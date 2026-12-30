"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell as BellIcon, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { getBellDataAction, markNotificationsReadAction } from "@/app/(app)/notifications/actions";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserEvents } from "@/hooks/useUserEvents";
import type { NotificationDTO } from "@/server/services/types";
import { emitNotificationsChanged, onNotificationsChanged } from "./events";
import { NotificationItem } from "./NotificationItem";
import { notificationText } from "./sentence";

/** Top-bar bell: live unread badge and a popover with the latest notifications. */
export function Bell() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<NotificationDTO[] | null>(null);
  const [stale, setStale] = useState(false);

  const load = useCallback(async (): Promise<NotificationDTO[] | null> => {
    const r = await getBellDataAction();
    if (!r.ok) {
      toast.error(r.message);
      return null;
    }
    setCount(r.data.unreadCount);
    setItems(r.data.items);
    setStale(false);
    return r.data.items;
  }, []);

  useEffect(() => {
    let cancelled = false;
    getBellDataAction().then((r) => {
      if (cancelled || !r.ok) return;
      setCount(r.data.unreadCount);
      setItems(r.data.items);
    });
    // The /notifications page marked something read.
    const unsubscribe = onNotificationsChanged("bell", () => void load());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [load]);

  useUserEvents({
    onNotification: (p) => {
      setCount(p.unreadCount);
      if (open || p.type === "MENTION") {
        void load().then((list) => {
          if (p.type !== "MENTION") return;
          const n = list?.find((x) => x.id === p.id);
          // Already looking at that task's chat: no toast needed.
          if (!n || (n.taskId && pathname === `/tasks/${n.taskId}`)) return;
          toast(notificationText(n), {
            description: typeof n.data.excerpt === "string" ? n.data.excerpt : undefined,
            action: { label: "Open", onClick: () => router.push(n.href) },
          });
        });
      } else {
        setStale(true);
      }
    },
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && (stale || items === null)) void load();
  };

  const openItem = (n: NotificationDTO) => {
    setOpen(false);
    if (n.readAt !== null) return;
    setItems((cur) => cur?.map((x) => (x.id === n.id ? { ...x, readAt: new Date() } : x)) ?? cur);
    setCount((c) => Math.max(0, c - 1));
    void markNotificationsReadAction([n.id]).then((r) => {
      if (!r.ok) toast.error(r.message);
      else emitNotificationsChanged("bell");
    });
  };

  const markAll = async () => {
    const now = new Date();
    setItems((cur) => cur?.map((x) => (x.readAt ? x : { ...x, readAt: now })) ?? cur);
    setCount(0);
    const r = await markNotificationsReadAction("all");
    if (!r.ok) {
      toast.error(r.message);
      void load();
    } else emitNotificationsChanged("bell");
  };

  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} className="relative">
          <BellIcon />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background"
            >
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1rem))] gap-0 p-0">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <h2 className="text-sm font-medium">Notifications</h2>
          <Button variant="ghost" size="xs" disabled={count === 0} onClick={() => void markAll()}>
            <CheckCheck aria-hidden /> Mark all read
          </Button>
        </div>
        <div className="max-h-[min(24rem,60svh)] overflow-y-auto p-1">
          {items === null ? (
            <div className="grid gap-2 p-2" aria-busy="true" aria-label="Loading notifications">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="size-8 rounded-full" />
                  <div className="grid flex-1 gap-1.5">
                    <Skeleton className="h-3.5 w-4/5" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
          ) : (
            <ul>
              {items.map((n) => (
                <li key={n.id}>
                  <NotificationItem notification={n} onOpen={openItem} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t p-1">
          <Button asChild variant="ghost" size="sm" className="w-full">
            <Link href="/notifications" onClick={() => setOpen(false)}>
              View all
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
