import type { Metadata } from "next";
import Link from "next/link";
import { MarkAllReadButton, NotificationsList } from "@/components/notifications/NotificationsList";
import { requirePageUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { listNotifications, unreadCount } from "@/server/services/notifications";

export const metadata: Metadata = { title: "Notifications" };

const FILTERS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
] as const;

export default async function NotificationsPage(props: PageProps<"/notifications">) {
  const user = await requirePageUser();
  const sp = await props.searchParams;
  const filter = sp.filter === "unread" ? "unread" : "all";
  const [items, unread] = await Promise.all([
    listNotifications(user.id, { unreadOnly: filter === "unread", limit: 100 }),
    unreadCount(user.id),
  ]);

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="text-sm text-muted-foreground">
            {unread > 0 ? `${unread} unread` : "You're all caught up."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <nav aria-label="Filter notifications" className="inline-flex h-8 items-center rounded-lg bg-muted p-[3px]">
            {FILTERS.map((f) => {
              const active = f.value === filter;
              return (
                <Link
                  key={f.value}
                  href={f.value === "all" ? "/notifications" : `/notifications?filter=${f.value}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-full items-center rounded-md px-3 text-sm font-medium text-foreground/60 transition-colors hover:text-foreground",
                    active && "bg-background text-foreground shadow-sm dark:bg-input/30",
                  )}
                >
                  {f.label}
                </Link>
              );
            })}
          </nav>
          <MarkAllReadButton disabled={unread === 0} />
        </div>
      </div>
      <NotificationsList
        items={items}
        emptyText={filter === "unread" ? "No unread notifications." : "No notifications yet."}
      />
    </div>
  );
}
