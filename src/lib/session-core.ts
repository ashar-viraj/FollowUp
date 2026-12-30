import { auth } from "@/auth";

/** Resolve the signed-in user id from request headers (cookie). Used by Socket.IO too. */
export async function getUserIdFromHeaders(h: Headers): Promise<string | null> {
  const session = await auth.api.getSession({ headers: h });
  return session?.user.id ?? null;
}
