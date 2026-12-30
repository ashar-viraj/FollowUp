"use server";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import type { TaskInput } from "@/lib/validation";
import { toActionResult } from "@/server/errors";
import { createTask } from "@/server/services/tasks";

export async function createTaskAction(input: TaskInput) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const task = await createTask(userId, input);
    revalidatePath("/");
    return task;
  });
}
