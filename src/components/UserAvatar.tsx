import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import type { PublicUser } from "@/server/services/types";

const COLORS = [
  "bg-rose-500", "bg-orange-500", "bg-amber-500", "bg-lime-600", "bg-emerald-600",
  "bg-teal-600", "bg-sky-600", "bg-indigo-500", "bg-violet-500", "bg-fuchsia-600",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Initials avatar with a stable colour per user. */
export function UserAvatar({
  user,
  size = "default",
  className,
}: {
  user: Pick<PublicUser, "id" | "name">;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  const dim = size === "sm" ? "size-6 text-[10px]" : size === "lg" ? "size-10 text-sm" : "size-8 text-xs";
  return (
    <Avatar className={cn(dim, className)} title={user.name}>
      <AvatarFallback className={cn("font-medium text-white", COLORS[hash(user.id) % COLORS.length])}>
        {initials(user.name)}
      </AvatarFallback>
    </Avatar>
  );
}
