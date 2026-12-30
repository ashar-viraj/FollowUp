"use client";

import { UserAvatar } from "@/components/UserAvatar";
import { cn } from "@/lib/utils";
import type { PublicUser } from "@/server/services/types";

const MAX_CANDIDATES = 8;

/** Members whose username or name starts with `query` (case-insensitive); all when empty. */
export function filterMentionCandidates(members: PublicUser[], query: string): PublicUser[] {
  const q = query.toLowerCase();
  const hits = q
    ? members.filter(
        (m) =>
          m.username.toLowerCase().startsWith(q) ||
          m.name
            .toLowerCase()
            .split(/\s+/)
            .some((w) => w.startsWith(q)),
      )
    : members;
  return hits.slice(0, MAX_CANDIDATES);
}

export function mentionOptionId(listId: string, userId: string): string {
  return `${listId}-${userId}`;
}

/**
 * A small listbox of task members shown above the composer while typing `@…`.
 * Keyboard handling lives in the composer (focus stays in the textarea); this
 * component renders the options and handles pointer picks.
 */
export function MentionPicker({
  id,
  candidates,
  activeIndex,
  onPick,
  onHover,
}: {
  id: string;
  candidates: PublicUser[];
  activeIndex: number;
  onPick(user: PublicUser): void;
  onHover(index: number): void;
}) {
  return (
    <div className="absolute bottom-full left-0 z-20 mb-2 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
      <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">Tag a member</p>
      <ul id={id} role="listbox" aria-label="Task members">
        {candidates.map((u, i) => (
          <li
            key={u.id}
            id={mentionOptionId(id, u.id)}
            role="option"
            aria-selected={i === activeIndex}
            // Keep focus in the textarea.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(u)}
            onMouseMove={() => onHover(i)}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm",
              i === activeIndex && "bg-muted",
            )}
          >
            <UserAvatar user={u} size="sm" />
            <span className="min-w-0 truncate font-medium">{u.name}</span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">@{u.username}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
