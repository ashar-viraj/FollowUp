import { db } from "@/lib/db";
import { AppError } from "@/server/errors";
import { emitToTask, emitToUser, removeUserFromTaskRoom } from "@/server/realtime/emit";
import { lockTask, requireMember, requireOwner } from "./access";
import { logActivity } from "./activity";
import { areFriends, listFriends } from "./friends";
import { notify } from "./notifications";
import { touchTask } from "./tasks";
import { publicUserSelect, type PublicUser } from "./types";

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

/**
 * Owner adds one of their accepted friends to the task.
 * Not a friend → VALIDATION; already a member → CONFLICT.
 */
export async function addMember(actorId: string, taskId: string, userId: string): Promise<void> {
  let added: { user: PublicUser; taskTitle: string };
  try {
    added = await db.$transaction(async (tx) => {
      await requireOwner(actorId, taskId, tx);
      const existing = await tx.taskMember.findUnique({
        where: { taskId_userId: { taskId, userId } },
        select: { id: true },
      });
      if (existing) throw new AppError("CONFLICT", "Already a member of this task");
      if (!(await areFriends(actorId, userId, tx))) {
        throw new AppError("VALIDATION", "You can only add your friends to a task");
      }
      const m = await tx.taskMember.create({
        data: { taskId, userId, role: "MEMBER" },
        select: { user: { select: publicUserSelect }, task: { select: { title: true } } },
      });
      await logActivity(tx, { taskId, actorId, type: "MEMBER_ADDED", data: { user: m.user } });
      await touchTask(tx, taskId);
      return { user: m.user, taskTitle: m.task.title };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("CONFLICT", "Already a member of this task");
    throw e;
  }

  await notify({
    userId,
    type: "ADDED_TO_TASK",
    actorId,
    taskId,
    data: { taskTitle: added.taskTitle },
  });
  emitToTask(taskId, "task:changed", { taskId });
}

/**
 * The owner removes a member, or a member removes themselves (leaves).
 * The owner can't leave (VALIDATION). Deletes the user's part and their unresolved
 * mentions in the task, and drops their sockets from the task room.
 */
export async function removeMember(actorId: string, taskId: string, userId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    // Serialise with assignPart / postMessage so they can't add a part or an open
    // mention for this user after we've cleaned up.
    await lockTask(tx, taskId);
    const { role } = await requireMember(actorId, taskId, tx);
    if (actorId !== userId && role !== "OWNER") {
      throw new AppError("FORBIDDEN", "Only the task owner can remove members");
    }
    const target = await tx.taskMember.findUnique({
      where: { taskId_userId: { taskId, userId } },
      select: { id: true, role: true, user: { select: publicUserSelect } },
    });
    if (!target) throw new AppError("NOT_FOUND", "Member not found");
    if (target.role === "OWNER") {
      throw new AppError("VALIDATION", "The owner can't leave the task. Delete it instead.");
    }
    await tx.taskPart.deleteMany({ where: { taskId, assigneeId: userId } });
    await tx.mention.deleteMany({ where: { taskId, mentionedUserId: userId, resolvedAt: null } });
    await tx.taskMember.delete({ where: { id: target.id } });
    await logActivity(tx, {
      taskId,
      actorId,
      type: "MEMBER_REMOVED",
      data: { user: target.user, left: actorId === userId },
    });
    await touchTask(tx, taskId);
  });

  removeUserFromTaskRoom(userId, taskId);
  emitToUser(userId, "task:removed", { taskId });
  emitToTask(taskId, "task:changed", { taskId });
}

/** Owner only: the owner's accepted friends who aren't members of the task yet, sorted by name. */
export async function listAddableFriends(actorId: string, taskId: string): Promise<PublicUser[]> {
  await requireOwner(actorId, taskId);
  const [friends, members] = await Promise.all([
    listFriends(actorId),
    db.taskMember.findMany({ where: { taskId }, select: { userId: true } }),
  ]);
  const memberIds = new Set(members.map((m) => m.userId));
  return friends.filter((f) => !memberIds.has(f.id));
}
