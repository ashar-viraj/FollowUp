import { db, type Tx } from "@/lib/db";
import { requireMember } from "./access";
import { publicUserSelect, type ActivityDTO, type ActivityType } from "./types";

export async function logActivity(
  tx: Tx,
  e: { taskId: string; actorId: string; type: ActivityType; data?: Record<string, unknown> },
): Promise<void> {
  await tx.activityEvent.create({
    data: { taskId: e.taskId, actorId: e.actorId, type: e.type, data: (e.data ?? {}) as object },
  });
}

/** Activity timeline for a task, newest first (max 200). */
export async function listActivity(actorId: string, taskId: string): Promise<ActivityDTO[]> {
  await requireMember(actorId, taskId);
  const rows = await db.activityEvent.findMany({
    where: { taskId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    include: { actor: { select: publicUserSelect } },
  });
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    actor: r.actor,
    data: (r.data ?? {}) as Record<string, unknown>,
    createdAt: r.createdAt,
  }));
}
