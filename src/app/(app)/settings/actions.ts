"use server";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { toActionResult } from "@/server/errors";
import { updateProfile } from "@/server/services/users";

export async function updateProfileAction(input: { name: string; username: string }) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const user = await updateProfile(userId, input);
    revalidatePath("/", "layout");
    return user;
  });
}
