"use server";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { toActionResult } from "@/server/errors";
import { assertIds } from "@/server/action-args";
import { listFollowUps, resolveFollowUp } from "@/server/services/followups";

/** Mark a follow-up answered (the mentioned user or the requester). */
export async function resolveFollowUpAction(mentionId: string) {
  return toActionResult(async () => {
    assertIds(mentionId);
    const userId = await requireUserId();
    const f = await resolveFollowUp(userId, mentionId);
    revalidatePath("/follow-ups");
    return { id: f.id, messageId: f.message.id, resolvedAt: f.resolvedAt };
  });
}

export type OpenFollowUpRef = { id: string; messageId: string };

/** The viewer's open received follow-ups in one task (for the chat's "Waiting on you" badges). */
export async function listTaskFollowUpsAction(taskId: string) {
  return toActionResult(async (): Promise<OpenFollowUpRef[]> => {
    assertIds(taskId);
    const userId = await requireUserId();
    const all = await listFollowUps(userId, { direction: "received", status: "open" });
    return all.filter((f) => f.taskId === taskId).map((f) => ({ id: f.id, messageId: f.message.id }));
  });
}
