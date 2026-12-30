import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import type { Priority, PublicUser } from "@/server/services/types";

let seq = 0;
const nextSeq = () => `${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`;

/** Insert a user directly (no password). Fast; use for service tests. */
export async function makeUser(
  o: Partial<{ username: string; name: string; email: string }> = {},
): Promise<PublicUser> {
  const s = nextSeq();
  const username = (o.username ?? `user_${s}`).toLowerCase();
  return db.user.create({
    data: {
      id: randomUUID(),
      username,
      displayUsername: username,
      name: o.name ?? `User ${s}`,
      email: o.email ?? `${username}@example.com`,
    },
    select: { id: true, username: true, name: true },
  });
}

/** Create an ACCEPTED friendship between a and b. */
export async function makeFriends(a: string, b: string): Promise<void> {
  await db.friendship.create({ data: { requesterId: a, addresseeId: b, status: "ACCEPTED" } });
}

/** Create a task owned by ownerId (owner membership included). Optionally add members. */
export async function makeTask(
  ownerId: string,
  o: Partial<{ title: string; dueAt: Date | null; priority: Priority; memberIds: string[] }> = {},
): Promise<{ id: string }> {
  return db.task.create({
    data: {
      title: o.title ?? `Task ${nextSeq()}`,
      dueAt: o.dueAt ?? null,
      priority: o.priority ?? "MEDIUM",
      ownerId,
      members: {
        create: [
          { userId: ownerId, role: "OWNER" },
          ...(o.memberIds ?? []).map((userId) => ({ userId, role: "MEMBER" as const })),
        ],
      },
    },
    select: { id: true },
  });
}

/** Create a part directly. */
export async function makePart(
  taskId: string,
  assigneeId: string,
  o: Partial<{ done: boolean; dueAt: Date | null; description: string }> = {},
): Promise<{ id: string }> {
  return db.taskPart.create({
    data: {
      taskId,
      assigneeId,
      done: o.done ?? false,
      doneAt: o.done ? new Date() : null,
      dueAt: o.dueAt ?? null,
      description: o.description ?? null,
    },
    select: { id: true },
  });
}

/** Sign up through Better Auth and return the user plus a Cookie header value. */
export async function signUpWithCookie(
  o: Partial<{ username: string; name: string; email: string; password: string }> = {},
): Promise<{ user: PublicUser; cookie: string }> {
  const s = nextSeq();
  const username = (o.username ?? `auth_${s}`).toLowerCase();
  const res = await auth.api.signUpEmail({
    body: {
      email: o.email ?? `${username}@example.com`,
      password: o.password ?? "password123",
      name: o.name ?? `Auth ${s}`,
      username,
    },
    asResponse: true,
  });
  if (!res.ok) throw new Error(`signUp failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const user = await db.user.findUniqueOrThrow({
    where: { username },
    select: { id: true, username: true, name: true },
  });
  return { user, cookie };
}
