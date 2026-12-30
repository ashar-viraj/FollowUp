import { db, type Tx } from "@/lib/db";
import { AppError } from "@/server/errors";
import type { TaskRole } from "./types";

/**
 * Ensure the actor is a member of the task. Non-members (and missing tasks) get
 * NOT_FOUND so task ids can't be probed.
 */
export async function requireMember(
  actorId: string,
  taskId: string,
  client: Tx | typeof db = db,
): Promise<{ role: TaskRole }> {
  const m = await client.taskMember.findUnique({
    where: { taskId_userId: { taskId, userId: actorId } },
    select: { role: true },
  });
  if (!m) throw new AppError("NOT_FOUND", "Task not found");
  return { role: m.role };
}

/** Owner-only actions: NOT_FOUND for non-members, FORBIDDEN for plain members. */
export async function requireOwner(
  actorId: string,
  taskId: string,
  client: Tx | typeof db = db,
): Promise<void> {
  const { role } = await requireMember(actorId, taskId, client);
  if (role !== "OWNER") throw new AppError("FORBIDDEN", "Only the task owner can do that");
}

export async function isMember(userId: string, taskId: string): Promise<boolean> {
  const m = await db.taskMember.findUnique({
    where: { taskId_userId: { taskId, userId } },
    select: { id: true },
  });
  return !!m;
}

/**
 * Serialise membership-sensitive writes on one task (remove member vs. assign part /
 * post a mention). Call first in the transaction, before reading membership; the lock
 * is released when the transaction ends.
 */
export async function lockTask(tx: Tx, taskId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('task:' || ${taskId}::text))`;
}
