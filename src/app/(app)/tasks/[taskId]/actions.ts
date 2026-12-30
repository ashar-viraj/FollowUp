"use server";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import type { PartInput, TaskInput } from "@/lib/validation";
import { toActionResult } from "@/server/errors";
import { assertBool, assertIds, assertObject } from "@/server/action-args";
import { addMember, removeMember } from "@/server/services/members";
import { assignPart, removePart, setPartDone } from "@/server/services/parts";
import { deleteTask, updateTask } from "@/server/services/tasks";

function revalidateTask(taskId: string) {
  revalidatePath(`/tasks/${taskId}`);
  revalidatePath("/");
}

export async function updateTaskAction(taskId: string, patch: Partial<TaskInput>) {
  return toActionResult(async () => {
    assertIds(taskId);
    assertObject(patch);
    const userId = await requireUserId();
    await updateTask(userId, taskId, patch);
    revalidateTask(taskId);
  });
}

export async function deleteTaskAction(taskId: string) {
  return toActionResult(async () => {
    assertIds(taskId);
    const userId = await requireUserId();
    await deleteTask(userId, taskId);
    revalidatePath("/");
  });
}

/** The viewer leaves the task (members only; the owner gets VALIDATION). */
export async function leaveTaskAction(taskId: string) {
  return toActionResult(async () => {
    assertIds(taskId);
    const userId = await requireUserId();
    await removeMember(userId, taskId, userId);
    revalidatePath("/");
  });
}

export async function addMemberAction(taskId: string, userId: string) {
  return toActionResult(async () => {
    assertIds(taskId, userId);
    const actorId = await requireUserId();
    await addMember(actorId, taskId, userId);
    revalidateTask(taskId);
  });
}

export async function removeMemberAction(taskId: string, userId: string) {
  return toActionResult(async () => {
    assertIds(taskId, userId);
    const actorId = await requireUserId();
    await removeMember(actorId, taskId, userId);
    revalidateTask(taskId);
  });
}

export async function assignPartAction(taskId: string, input: PartInput) {
  return toActionResult(async () => {
    assertIds(taskId);
    assertObject(input);
    const actorId = await requireUserId();
    const part = await assignPart(actorId, taskId, input);
    revalidateTask(taskId);
    return part;
  });
}

export async function removePartAction(taskId: string, partId: string) {
  return toActionResult(async () => {
    assertIds(taskId, partId);
    const actorId = await requireUserId();
    await removePart(actorId, partId);
    revalidateTask(taskId);
  });
}

export async function setPartDoneAction(taskId: string, partId: string, done: boolean) {
  return toActionResult(async () => {
    assertIds(taskId, partId);
    assertBool(done);
    const actorId = await requireUserId();
    const part = await setPartDone(actorId, partId, done);
    revalidateTask(taskId);
    return part;
  });
}
