"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resetSocket } from "@/hooks/useSocket";
import { authClient } from "@/lib/auth-client";
import { signUpSchema } from "@/lib/validation";
import { FieldError } from "./FieldError";

export function SignUpForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const parsed = signUpSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setPending(true);
    const { error } = await authClient.signUp.email(parsed.data);
    setPending(false);
    if (error) {
      const msg = error.message ?? "Could not create account";
      if (/username/i.test(msg)) setErrors({ username: msg });
      else if (/email|user already exists/i.test(msg)) setErrors({ email: "An account with this email already exists" });
      else setFormError(msg);
      return;
    }
    resetSocket(); // never reuse a socket opened under a previous session
    router.replace("/");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Create your account</CardTitle>
        <CardDescription>Split tasks with friends and keep everyone on track.</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit} noValidate>
        <CardContent className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name">Name</Label>
            <Input id="name" name="name" autoComplete="name" autoFocus aria-invalid={!!errors.name} />
            <FieldError message={errors.name} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="username">Username</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">@</span>
              <Input id="username" name="username" autoComplete="username" className="pl-6" aria-invalid={!!errors.username} />
            </div>
            <p className="text-xs text-muted-foreground">Friends tag you with this in chat. 3–20 letters, numbers or _.</p>
            <FieldError message={errors.username} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" aria-invalid={!!errors.email} />
            <FieldError message={errors.email} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} />
            <FieldError message={errors.password} />
          </div>
          {formError && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{formError}</p>}
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" size="lg" disabled={pending}>
            {pending ? "Creating account…" : "Create account"}
          </Button>
          <p className="text-sm text-muted-foreground">
            Already have an account? <Link href="/login" className="font-medium text-foreground underline underline-offset-4">Log in</Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
