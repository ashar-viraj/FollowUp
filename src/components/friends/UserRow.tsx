import { UserAvatar } from "@/components/UserAvatar";
import type { PublicUser } from "@/server/services/types";

/** Avatar, name and @username, with actions on the right. */
export function UserRow({ user, children }: { user: PublicUser; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
      <UserAvatar user={user} />
      <div className="grid min-w-0 flex-1">
        <span className="truncate text-sm font-medium">{user.name}</span>
        <span className="truncate text-xs text-muted-foreground">@{user.username}</span>
      </div>
      {children && <div className="flex shrink-0 items-center gap-1.5">{children}</div>}
    </li>
  );
}
