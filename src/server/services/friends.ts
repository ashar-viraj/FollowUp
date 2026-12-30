import { db, type Tx } from "@/lib/db";
import { AppError } from "@/server/errors";
import { notify } from "./notifications";
import { publicUserSelect, type PublicUser } from "./types";

// A friendship is one row per unordered pair: PENDING (requester → addressee) or ACCEPTED.

const pairWhere = (a: string, b: string) => ({
  OR: [
    { requesterId: a, addresseeId: b },
    { requesterId: b, addresseeId: a },
  ],
});

/** Serialise concurrent writes for one unordered pair (prevents crossing requests creating two rows). */
async function lockPair(tx: Tx, a: string, b: string): Promise<void> {
  const key = a < b ? `friend:${a}:${b}` : `friend:${b}:${a}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

/**
 * Send a friend request. If the target already asked us, accept theirs instead.
 * Self → VALIDATION, unknown user → NOT_FOUND, already friends / already requested → CONFLICT.
 */
export async function sendFriendRequest(
  actorId: string,
  targetUserId: string,
): Promise<{ status: "PENDING" | "ACCEPTED" }> {
  if (actorId === targetUserId) throw new AppError("VALIDATION", "You can't add yourself as a friend");
  const target = await db.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
  if (!target) throw new AppError("NOT_FOUND", "User not found");

  let status: "PENDING" | "ACCEPTED";
  try {
    status = await db.$transaction(async (tx) => {
      await lockPair(tx, actorId, targetUserId);
      const existing = await tx.friendship.findFirst({ where: pairWhere(actorId, targetUserId) });
      if (existing?.status === "ACCEPTED") throw new AppError("CONFLICT", "You're already friends");
      if (existing && existing.requesterId === actorId) {
        throw new AppError("CONFLICT", "Friend request already sent");
      }
      if (existing) {
        await tx.friendship.update({ where: { id: existing.id }, data: { status: "ACCEPTED" } });
        return "ACCEPTED" as const;
      }
      await tx.friendship.create({ data: { requesterId: actorId, addresseeId: targetUserId } });
      return "PENDING" as const;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("CONFLICT", "Friend request already sent");
    throw e;
  }

  await notify(
    status === "PENDING"
      ? { userId: targetUserId, type: "FRIEND_REQUEST", actorId }
      : { userId: targetUserId, type: "FRIEND_ACCEPTED", actorId },
  );
  return { status };
}

/** Only the addressee of a PENDING request may respond (anyone else → NOT_FOUND). Declining deletes the row. */
export async function respondFriendRequest(actorId: string, requestId: string, accept: boolean): Promise<void> {
  const requesterId = await db.$transaction(async (tx) => {
    const req = await tx.friendship.findFirst({
      where: { id: requestId, addresseeId: actorId, status: "PENDING" },
      select: { id: true, requesterId: true },
    });
    if (!req) throw new AppError("NOT_FOUND", "Friend request not found");
    if (accept) {
      await tx.friendship.update({ where: { id: req.id }, data: { status: "ACCEPTED" } });
    } else {
      await tx.friendship.delete({ where: { id: req.id } });
    }
    return req.requesterId;
  });
  if (accept) await notify({ userId: requesterId, type: "FRIEND_ACCEPTED", actorId });
}

/** The requester withdraws a PENDING request. */
export async function cancelFriendRequest(actorId: string, requestId: string): Promise<void> {
  const { count } = await db.friendship.deleteMany({
    where: { id: requestId, requesterId: actorId, status: "PENDING" },
  });
  if (count === 0) throw new AppError("NOT_FOUND", "Friend request not found");
}

/** Unfriend. Task memberships are kept. */
export async function removeFriend(actorId: string, friendId: string): Promise<void> {
  const { count } = await db.friendship.deleteMany({
    where: { status: "ACCEPTED", ...pairWhere(actorId, friendId) },
  });
  if (count === 0) throw new AppError("NOT_FOUND", "Friend not found");
}

/** Accepted friends, sorted by name. */
export async function listFriends(actorId: string, client: Tx | typeof db = db): Promise<PublicUser[]> {
  const rows = await client.friendship.findMany({
    where: { status: "ACCEPTED", OR: [{ requesterId: actorId }, { addresseeId: actorId }] },
    select: {
      requesterId: true,
      requester: { select: publicUserSelect },
      addressee: { select: publicUserSelect },
    },
  });
  return rows
    .map((r) => (r.requesterId === actorId ? r.addressee : r.requester))
    .sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
}

/** Pending requests to me (incoming) and from me (outgoing), newest first. */
export async function listFriendRequests(actorId: string): Promise<{
  incoming: { id: string; from: PublicUser }[];
  outgoing: { id: string; to: PublicUser }[];
}> {
  const [incoming, outgoing] = await Promise.all([
    db.friendship.findMany({
      where: { addresseeId: actorId, status: "PENDING" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, requester: { select: publicUserSelect } },
    }),
    db.friendship.findMany({
      where: { requesterId: actorId, status: "PENDING" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, addressee: { select: publicUserSelect } },
    }),
  ]);
  return {
    incoming: incoming.map((r) => ({ id: r.id, from: r.requester })),
    outgoing: outgoing.map((r) => ({ id: r.id, to: r.addressee })),
  };
}

export async function areFriends(a: string, b: string, client: Tx | typeof db = db): Promise<boolean> {
  const row = await client.friendship.findFirst({
    where: { status: "ACCEPTED", ...pairWhere(a, b) },
    select: { id: true },
  });
  return !!row;
}
