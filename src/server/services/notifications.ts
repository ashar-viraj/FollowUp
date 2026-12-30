import { db } from "@/lib/db";
import { emitToUser } from "@/server/realtime/emit";
import type { NotificationDTO, NotificationType } from "./types";
import { publicUserSelect } from "./types";

export type NotifyInput = {
  userId: string;
  type: NotificationType;
  taskId?: string | null;
  actorId?: string | null;
  data?: Record<string, unknown>;
  dedupeKey?: string;
};

const TASK_TYPES: ReadonlySet<NotificationType> = new Set([
  "ADDED_TO_TASK",
  "PART_ASSIGNED",
  "PART_COMPLETED",
  "MENTION",
  "DUE_SOON",
]);

/** Where a notification links to in the UI. */
export function notificationHref(n: { type: NotificationType; taskId: string | null }): string {
  if (TASK_TYPES.has(n.type) && n.taskId) {
    return `/tasks/${n.taskId}${n.type === "MENTION" ? "#chat" : ""}`;
  }
  if (n.type === "FRIEND_REQUEST" || n.type === "FRIEND_ACCEPTED") return "/friends";
  return "/notifications";
}

/**
 * Create an in-app notification (skipped if dedupeKey already exists, or if the
 * recipient is the actor) and push `notification:new` to the recipient's sockets.
 */
export async function notify(input: NotifyInput): Promise<void> {
  await createNotification(input);
}

/** Same as `notify`, but returns the new notification's id, or null when nothing was created. */
export async function createNotification(input: NotifyInput): Promise<string | null> {
  const { userId, type, taskId = null, actorId = null, data = {}, dedupeKey } = input;
  if (actorId && userId === actorId) return null;

  const row = { userId, type, taskId, actorId, data: data as object };
  let id: string;
  if (dedupeKey) {
    // ON CONFLICT DO NOTHING: a duplicate dedupeKey is a silent no-op.
    const { count } = await db.notification.createMany({
      data: [{ ...row, dedupeKey }],
      skipDuplicates: true,
    });
    if (count !== 1) return null;
    const created = await db.notification.findUnique({ where: { dedupeKey }, select: { id: true } });
    if (!created) return null;
    id = created.id;
  } else {
    ({ id } = await db.notification.create({ data: row, select: { id: true } }));
  }

  emitToUser(userId, "notification:new", { id, type, unreadCount: await unreadCount(userId) });
  return id;
}

/** The actor's notifications, newest first. */
export async function listNotifications(
  actorId: string,
  opts: { unreadOnly?: boolean; limit?: number } = {},
): Promise<NotificationDTO[]> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 30), 1), 100);
  const rows = await db.notification.findMany({
    where: { userId: actorId, ...(opts.unreadOnly ? { readAt: null } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: {
      id: true,
      type: true,
      taskId: true,
      data: true,
      readAt: true,
      createdAt: true,
      actor: { select: publicUserSelect },
      // Live title only while the viewer is still a member (non-members learn nothing new about a task).
      task: { select: { title: true, members: { where: { userId: actorId }, select: { id: true } } } },
    },
  });
  return rows.map((n) => {
    const data = n.data && typeof n.data === "object" && !Array.isArray(n.data) ? (n.data as Record<string, unknown>) : {};
    const stillMember = !!n.task && n.task.members.length > 0;
    // Fall back to the title snapshotted when the notification was created.
    const snapshot = typeof data.taskTitle === "string" ? data.taskTitle : null;
    return {
    id: n.id,
    type: n.type,
    actor: n.actor,
    taskId: n.taskId,
    taskTitle: stillMember ? n.task!.title : snapshot,
    data,
    readAt: n.readAt,
    createdAt: n.createdAt,
    href: notificationHref(n),
    };
  });
}

/** Mark the actor's own unread notifications as read. Returns how many changed. */
export async function markNotificationsRead(actorId: string, ids: string[] | "all"): Promise<number> {
  if (ids !== "all" && ids.length === 0) return 0;
  const { count } = await db.notification.updateMany({
    where: { userId: actorId, readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
  return count;
}

export async function unreadCount(actorId: string): Promise<number> {
  return db.notification.count({ where: { userId: actorId, readAt: null } });
}
