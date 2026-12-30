import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { safeNextPath } from "@/lib/safe-redirect";
import { getUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const safeNext = safeNextPath(next);
  // Only a *valid* session skips the form (a stale cookie must still be able to log in).
  if (await getUserId()) redirect(safeNext);
  return <LoginForm next={safeNext} />;
}
