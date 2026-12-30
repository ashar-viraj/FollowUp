import type { Metadata } from "next";
import Link from "next/link";
import { FollowUpRow } from "@/components/followups/FollowUpRow";
import { requirePageUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { listFollowUps } from "@/server/services/followups";

export const metadata: Metadata = { title: "Follow-ups" };

type Tab = "received" | "sent";
type Status = "open" | "resolved";

const TABS: { value: Tab; label: string }[] = [
  { value: "received", label: "Waiting on me" },
  { value: "sent", label: "I'm waiting on" },
];
const STATUSES: { value: Status; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
];

const EMPTY: Record<Tab, Record<Status, { title: string; hint?: string }>> = {
  received: {
    open: { title: "Nobody is waiting on you 🎉" },
    resolved: { title: "No answered follow-ups yet." },
  },
  sent: {
    open: {
      title: "You're not waiting on anyone.",
      hint: "Tag someone with @ in a task chat to ask for an update.",
    },
    resolved: { title: "None of your follow-ups have been answered yet." },
  },
};

function href(tab: Tab, status: Status) {
  return `/follow-ups?tab=${tab}&status=${status}`;
}

function Segmented<T extends string>({
  label,
  options,
  value,
  link,
  className,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  link(v: T): string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("inline-flex h-8 max-w-full items-center rounded-lg bg-muted p-[3px]", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Link
            key={o.value}
            href={link(o.value)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-full items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-foreground/60 transition-colors hover:text-foreground",
              active && "bg-background text-foreground shadow-sm dark:bg-input/30",
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default async function FollowUpsPage(props: PageProps<"/follow-ups">) {
  const user = await requirePageUser();
  const sp = await props.searchParams;
  const tab: Tab = sp.tab === "sent" ? "sent" : "received";
  const status: Status = sp.status === "resolved" ? "resolved" : "open";
  const items = await listFollowUps(user.id, { direction: tab, status });
  const empty = EMPTY[tab][status];

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Follow-ups</h1>
        <p className="text-sm text-muted-foreground">Questions you were tagged in, and the ones you&apos;re waiting on.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Direction" options={TABS} value={tab} link={(v) => href(v, status)} />
        <Segmented label="Status" options={STATUSES} value={status} link={(v) => href(tab, v)} />
      </div>
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed px-6 py-12 text-center">
          <p className="text-sm font-medium">{empty.title}</p>
          {empty.hint && <p className="mt-1 text-sm text-muted-foreground">{empty.hint}</p>}
        </div>
      ) : (
        <ul className="grid gap-2" aria-label={`${TABS.find((t) => t.value === tab)?.label} — ${status}`}>
          {items.map((f) => (
            <FollowUpRow key={f.id} followUp={f} direction={tab} />
          ))}
        </ul>
      )}
    </div>
  );
}
