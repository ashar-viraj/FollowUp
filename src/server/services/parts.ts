import { db } from "@/lib/db";
import { partInputSchema, type PartInput } from "@/lib/validation";
import { AppError, parseOrThrow } from "@/server/errors";
import { emitToTask } from "@/server/realtime/emit";
import { lockTask, requireMember, requireOwner } from "./access";
import { logActivity } from "./activity";
import { notify } from "./notifications";
import { partInclude, toPartDTO, touchTask } from "./tasks";
import type { PartDTO } from "./types";

/**
 * Owner only. Creates the assignee's part, or replaces its description / due date /
 * priority if they already have one (done state is kept). The assignee must be a member
 * (the owner may assign to themselves); otherwise VALIDATION.
 */
export async function assignPart(actorId: string, taskId: string, input: PartInput): Promise<PartDTO> {
  const data = parseOrThrow(partInputSchema, input);
  const fields = {
    description: data.description ?? null,
    dueAt: data.dueAt ?? null,
    priority: data.priority ?? null,
  };

  const { part, created, taskTitle } = await db.$transaction(async (tx) => {
    // Serialise with removeMember: the membership check below must see a committed removal.
    await lockTask(tx, taskId);
    await requireOwner(actorId, taskId, tx);
    const member = await tx.taskMember.findUnique({
      where: { taskId_userId: { taskId, userId: data.assigneeId } },
      select: { id: true, task: { select: { title: true } } },
    });
    if (!member) throw new AppError("VALIDATION", "Parts can only be assigned to task members");

    const existing = await tx.taskPart.findUnique({
      where: { taskId_assigneeId: { taskId, assigneeId: data.assigneeId } },
      select: { id: true },
    });
    const part = existing
      ? await tx.taskPart.update({ where: { id: existing.id }, data: fields, include: partInclude })
      : await tx.taskPart.create({
          data: { taskId, assigneeId: data.assigneeId, ...fields },
          include: partInclude,
        });
    await logActivity(tx, {
      taskId,
      actorId,
      type: existing ? "PART_UPDATED" : "PART_ASSIGNED",
      data: { partId: part.id, assignee: part.assignee, description: part.description },
    });
    await touchTask(tx, taskId);
    return { part, created: !existing, taskTitle: member.task.title };
  });

  if (data.assigneeId !== actorId) {
    await notify({
      userId: data.assigneeId,
      type: "PART_ASSIGNED",
      actorId,
      taskId,
      data: { partId: part.id, partDescription: part.description, taskTitle, updated: !created },
    });
  }
  emitToTask(taskId, "task:changed", { taskId });
  return toPartDTO(part);
}

/** Owner only. Non-members (and unknown parts) get NOT_FOUND. */
export async function removePart(actorId: string, partId: string): Promise<void> {
  const taskId = await db.$transaction(async (tx) => {
    const part = await tx.taskPart.findUnique({ where: { id: partId }, include: partInclude });
    if (!part) throw new AppError("NOT_FOUND", "Part not found");
    await requireOwner(actorId, part.taskId, tx);
    await tx.taskPart.delete({ where: { id: part.id } });
    await logActivity(tx, {
      taskId: part.taskId,
      actorId,
      type: "PART_REMOVED",
      data: { partId: part.id, assignee: part.assignee, description: part.description },
    });
    await touchTask(tx, part.taskId);
    return part.taskId;
  });
  emitToTask(taskId, "task:changed", { taskId });
}

/**
 * Only the assignee toggles their part (other members → FORBIDDEN, non-members → NOT_FOUND).
 * Setting the state it already has is a no-op.
 */
export async function setPartDone(actorId: string, partId: string, done: boolean): Promise<PartDTO> {
  const result = await db.$transaction(async (tx) => {
    const part = await tx.taskPart.findUnique({
      where: { id: partId },
      include: { ...partInclude, task: { select: { ownerId: true, title: true } } },
    });
    if (!part) throw new AppError("NOT_FOUND", "Part not found");
    await requireMember(actorId, part.taskId, tx);
    if (part.assigneeId !== actorId) {
      throw new AppError("FORBIDDEN", "Only the assignee can mark this part done");
    }
    if (part.done === done) return { part, changed: false };

    const updated = await tx.taskPart.update({
      where: { id: part.id },
      data: { done, doneAt: done ? new Date() : null },
      include: { ...partInclude, task: { select: { ownerId: true, title: true } } },
    });
    await logActivity(tx, {
      taskId: part.taskId,
      actorId,
      type: done ? "PART_DONE" : "PART_REOPENED",
      data: { partId: part.id, assignee: part.assignee, description: part.description },
    });
    await touchTask(tx, part.taskId);
    return { part: updated, changed: true };
  });

  const { part, changed } = result;
  if (changed) {
    if (done && part.task.ownerId !== actorId) {
      await notify({
        userId: part.task.ownerId,
        type: "PART_COMPLETED",
        actorId,
        taskId: part.taskId,
        data: { partId: part.id, partDescription: part.description, taskTitle: part.task.title },
      });
    }
    emitToTask(part.taskId, "task:changed", { taskId: part.taskId });
  }
  return toPartDTO(part);
}
