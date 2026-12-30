"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AtSign, ListTodo, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Tasks", icon: ListTodo, match: (p: string) => p === "/" || p.startsWith("/tasks") },
  { href: "/follow-ups", label: "Follow-ups", icon: AtSign, match: (p: string) => p.startsWith("/follow-ups") },
  { href: "/friends", label: "Friends", icon: Users, match: (p: string) => p.startsWith("/friends") },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-0.5">
      {LINKS.map(({ href, label, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              active && "bg-muted text-foreground",
            )}
          >
            <Icon className="size-4" />
            <span className="hidden md:inline">{label}</span>
            <span className="sr-only md:hidden">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
