import type { NotificationDTO } from "@/server/services/types";

/** A sentence as segments; `strong` marks the actor's name and the task title. */
export type Segment = { text: string; strong?: boolean };

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

/** "Ann mentioned you in Plan trip", "Your part in Plan trip is due soon", … */
export function notificationSegments(n: Pick<NotificationDTO, "type" | "actor" | "taskTitle" | "data">): Segment[] {
  const actor: Segment = { text: n.actor?.name ?? "Someone", strong: true };
  const task: Segment = { text: n.taskTitle ?? str(n.data.taskTitle) ?? "a task", strong: true };
  switch (n.type) {
    case "MENTION":
      return [actor, { text: " mentioned you in " }, task];
    case "ADDED_TO_TASK":
      return [actor, { text: " added you to " }, task];
    case "PART_ASSIGNED":
      return n.data.updated === true
        ? [actor, { text: " updated your part in " }, task]
        : [actor, { text: " assigned you a part in " }, task];
    case "PART_COMPLETED":
      return [actor, { text: " completed their part in " }, task];
    case "DUE_SOON":
      return [{ text: "Your part in " }, task, { text: " is due soon" }];
    case "FRIEND_REQUEST":
      return [actor, { text: " sent you a friend request" }];
    case "FRIEND_ACCEPTED":
      return [actor, { text: " accepted your friend request" }];
    default:
      return [{ text: "New notification" }];
  }
}

export function notificationText(n: Pick<NotificationDTO, "type" | "actor" | "taskTitle" | "data">): string {
  return notificationSegments(n)
    .map((s) => s.text)
    .join("");
}

/** A secondary line: the message excerpt for mentions, the part description for part events. */
export function notificationDetail(n: Pick<NotificationDTO, "type" | "data">): string | null {
  if (n.type === "MENTION") return str(n.data.excerpt);
  if (n.type === "PART_ASSIGNED" || n.type === "PART_COMPLETED") return str(n.data.partDescription);
  return null;
}
