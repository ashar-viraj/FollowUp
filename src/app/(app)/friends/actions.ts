"use server";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { toActionResult } from "@/server/errors";
import {
  cancelFriendRequest,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
} from "@/server/services/friends";
import { searchUsers } from "@/server/services/users";

export async function searchUsersAction(q: string) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    return searchUsers(userId, String(q ?? "").slice(0, 200));
  });
}

export async function sendFriendRequestAction(targetUserId: string) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const r = await sendFriendRequest(userId, targetUserId);
    revalidatePath("/friends");
    return r;
  });
}

export async function respondFriendRequestAction(requestId: string, accept: boolean) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    await respondFriendRequest(userId, requestId, accept);
    revalidatePath("/friends");
  });
}

export async function cancelFriendRequestAction(requestId: string) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    await cancelFriendRequest(userId, requestId);
    revalidatePath("/friends");
  });
}

export async function removeFriendAction(friendId: string) {
  return toActionResult(async () => {
    const userId = await requireUserId();
    await removeFriend(userId, friendId);
    revalidatePath("/friends");
  });
}
