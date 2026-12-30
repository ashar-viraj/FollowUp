import { db } from "@/lib/db";
import { AppError, parseOrThrow } from "@/server/errors";
import { profileSchema } from "@/lib/validation";
import { publicUserSelect, type PublicUser } from "./types";

export async function getPublicUser(id: string): Promise<PublicUser> {
  const u = await db.user.findUnique({ where: { id }, select: publicUserSelect });
  if (!u) throw new AppError("NOT_FOUND", "User not found");
  return u;
}

export async function updateProfile(
  actorId: string,
  input: { name?: string; username?: string },
): Promise<PublicUser> {
  const data = parseOrThrow(profileSchema, input);
  if (data.username) {
    const taken = await db.user.findFirst({
      where: { username: data.username, NOT: { id: actorId } },
      select: { id: true },
    });
    if (taken) throw new AppError("CONFLICT", "That username is taken");
  }
  return db.user.update({
    where: { id: actorId },
    data: { ...data, ...(data.username ? { displayUsername: data.username } : {}) },
    select: publicUserSelect,
  });
}

/** Exact email match OR username prefix (case-insensitive). Excludes the actor. Max 10. */
export async function searchUsers(actorId: string, q: string): Promise<PublicUser[]> {
  const query = q.trim().toLowerCase().replace(/^@/, "");
  if (query.length < 2) return [];
  return db.user.findMany({
    where: {
      NOT: { id: actorId },
      OR: [{ email: query }, { username: { startsWith: query } }],
    },
    select: publicUserSelect,
    orderBy: { username: "asc" },
    take: 10,
  });
}
