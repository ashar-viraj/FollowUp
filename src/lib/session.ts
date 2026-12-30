import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AppError } from "@/server/errors";
import { getUserIdFromHeaders } from "@/lib/session-core";
import type { PublicUser } from "@/server/services/types";

export { getUserIdFromHeaders };

/** Current user id or null (server components, actions, route handlers). */
export async function getUserId(): Promise<string | null> {
  return getUserIdFromHeaders(await headers());
}

/** For server actions & route handlers: throws AppError('NOT_FOUND') when signed out. */
export async function requireUserId(): Promise<string> {
  const id = await getUserId();
  if (!id) throw new AppError("NOT_FOUND", "Not signed in");
  return id;
}

/** For pages/layouts: redirects to /login when signed out. */
export async function requirePageUser(): Promise<PublicUser> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const u = session.user as typeof session.user & { username?: string | null };
  return { id: u.id, name: u.name, username: u.username ?? "" };
}
