import Link from "next/link";
import { CheckCheck } from "lucide-react";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/40 p-4">
      <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <CheckCheck className="size-4" />
        </span>
        FollowUp
      </Link>
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
