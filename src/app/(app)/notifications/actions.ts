"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/session";
import { parseOrThrow, toActionResult } from "@/server/errors";
import { listNotifications, markNotificationsRead, unreadCount } from "@/server/services/notifications";

const BELL_LIMIT = 10;
const idsSchema = z.union([z.literal("all"), z.array(z.string().min(1)).max(200)]);

/** Data for the top-bar bell: unread count and the latest items. */
export async function getBellDataAction() {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const [count, items] = await Promise.all([
      unreadCount(userId),
      listNotifications(userId, { limit: BELL_LIMIT }),
    ]);
    return { unreadCount: count, items };
  });
}

/** Mark some (or all) of the viewer's notifications read. Returns how many changed. */
export async function markNotificationsReadAction(ids: string[] | "all") {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const changed = await markNotificationsRead(userId, parseOrThrow(idsSchema, ids));
    revalidatePath("/notifications");
    return changed;
  });
}
