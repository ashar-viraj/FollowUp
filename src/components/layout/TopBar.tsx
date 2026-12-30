import Link from "next/link";
import { CheckCheck, Plus } from "lucide-react";
import { Bell } from "@/components/notifications/Bell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/server/services/types";
import { NavLinks } from "./NavLinks";
import { UserMenu } from "./UserMenu";

export function TopBar({ user }: { user: PublicUser }) {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Link href="/" className="mr-2 flex items-center gap-2 font-semibold" aria-label="FollowUp home">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <CheckCheck className="size-4" />
          </span>
          <span className="hidden sm:inline">FollowUp</span>
        </Link>
        <NavLinks />
        <div className="ml-auto flex items-center gap-1">
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link href="/tasks/new"><Plus /> New task</Link>
          </Button>
          <Button asChild size="icon" variant="ghost" className="sm:hidden" aria-label="New task">
            <Link href="/tasks/new"><Plus /></Link>
          </Button>
          <Bell />
          <ThemeToggle />
          <UserMenu user={user} />
        </div>
      </div>
    </header>
  );
}
