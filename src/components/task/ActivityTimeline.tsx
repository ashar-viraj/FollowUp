import {
  CheckCircle2,
  CircleDot,
  ClipboardPen,
  ClipboardPlus,
  ClipboardX,
  Paperclip,
  Pencil,
  RotateCcw,
  Sparkles,
  UserMinus,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ActivityDTO, ActivityType, PublicUser } from "@/server/services/types";
import { RelativeTime } from "./RelativeTime";

const ICONS: Record<ActivityType, LucideIcon> = {
  TASK_CREATED: Sparkles,
  TASK_UPDATED: Pencil,
  MEMBER_ADDED: UserPlus,
  MEMBER_REMOVED: UserMinus,
  PART_ASSIGNED: ClipboardPlus,
  PART_UPDATED: ClipboardPen,
  PART_REMOVED: ClipboardX,
  PART_DONE: CheckCircle2,
  PART_REOPENED: RotateCcw,
  ATTACHMENT_ADDED: Paperclip,
};

const FIELD_LABELS: Record<string, string> = {
  title: "title",
  description: "description",
  dueAt: "due date",
  priority: "priority",
};

function asUser(v: unknown): PublicUser | null {
  if (v && typeof v === "object" && "id" in v && "name" in v) return v as PublicUser;
  return null;
}

function asString(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const quote = (s: string) => `“${s.length > 80 ? `${s.slice(0, 79)}…` : s}”`;

/** One human sentence per event. Names of the viewer become "You"/"your". */
export function describeActivity(e: ActivityDTO, viewerId: string): string {
  const name = (u: PublicUser | null, fallback = "someone") => (u ? (u.id === viewerId ? "you" : u.name) : fallback);
  const possessive = (u: PublicUser | null) =>
    u ? (u.id === viewerId ? "your" : u.id === e.actor.id ? "their" : `${u.name}’s`) : "a";
  const actor = e.actor.id === viewerId ? "You" : e.actor.name;
  const d = e.data ?? {};
  const user = asUser(d.user);
  const assignee = asUser(d.assignee);
  const desc = asString(d.description);

  switch (e.type) {
    case "TASK_CREATED":
      return `${actor} created the task`;
    case "TASK_UPDATED": {
      const fields = Array.isArray(d.fields)
        ? d.fields.filter((f): f is string => typeof f === "string").map((f) => FIELD_LABELS[f] ?? f)
        : [];
      return fields.length ? `${actor} changed the ${joinList(fields)}` : `${actor} updated the task`;
    }
    case "MEMBER_ADDED":
      return `${actor} added ${name(user)}`;
    case "MEMBER_REMOVED":
      return d.left === true ? `${actor} left the task` : `${actor} removed ${name(user)}`;
    case "PART_ASSIGNED":
      return desc
        ? `${actor} assigned ${quote(desc)} to ${name(assignee)}`
        : `${actor} assigned a part to ${name(assignee)}`;
    case "PART_UPDATED":
      return `${actor} updated ${possessive(assignee)} part${desc ? ` to ${quote(desc)}` : ""}`;
    case "PART_REMOVED":
      return `${actor} removed ${possessive(assignee)} part${desc ? ` ${quote(desc)}` : ""}`;
    case "PART_DONE":
      return desc ? `${actor} marked ${quote(desc)} as done` : `${actor} marked ${possessive(assignee)} part as done`;
    case "PART_REOPENED":
      return desc ? `${actor} reopened ${quote(desc)}` : `${actor} reopened ${possessive(assignee)} part`;
    case "ATTACHMENT_ADDED": {
      const filename = asString(d.filename);
      return filename ? `${actor} attached ${filename}` : `${actor} added an attachment`;
    }
    default:
      return `${actor} updated the task`;
  }
}

export function ActivityTimeline({ events, viewerId }: { events: ActivityDTO[]; viewerId: string }) {
  if (events.length === 0) {
    return <p className="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">No activity yet</p>;
  }
  return (
    <ol className="relative grid gap-0">
      {events.map((e, i) => {
        const Icon = ICONS[e.type] ?? CircleDot;
        const last = i === events.length - 1;
        return (
          <li key={e.id} className="relative flex gap-3 pb-4">
            {!last && <span className="absolute top-7 bottom-0 left-[13px] w-px bg-border" aria-hidden />}
            <span
              className={cn(
                "relative flex size-7 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground",
                e.type === "PART_DONE" && "border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
              )}
              aria-hidden
            >
              <Icon className="size-3.5" />
            </span>
            <div className="grid min-w-0 gap-0.5 pt-1">
              <p className="text-sm break-words">{describeActivity(e, viewerId)}</p>
              <RelativeTime date={e.createdAt} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
