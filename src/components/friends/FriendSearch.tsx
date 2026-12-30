"use client";
import { useEffect, useState } from "react";
import { Check, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { searchUsersAction } from "@/app/(app)/friends/actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PublicUser } from "@/server/services/types";
import { AcceptButton, AddFriendButton, CancelRequestButton } from "./FriendActions";
import { UserRow } from "./UserRow";

export type Relationships = {
  friendIds: string[];
  /** userId → requestId for requests they sent me */
  incoming: Record<string, string>;
  /** userId → requestId for requests I sent */
  outgoing: Record<string, string>;
};

const MIN_QUERY = 2;

export function FriendSearch({ relationships }: { relationships: Relationships }) {
  const [q, setQ] = useState("");
  const [result, setResult] = useState<{ query: string; users: PublicUser[] } | null>(null);
  const query = q.trim();
  const active = query.length >= MIN_QUERY;

  useEffect(() => {
    if (query.length < MIN_QUERY) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await searchUsersAction(query);
      if (cancelled) return;
      if (r.ok) setResult({ query, users: r.data });
      else toast.error(r.message);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  const loading = active && result?.query !== query;
  const users = active && result ? result.users : [];
  const friendIds = new Set(relationships.friendIds);

  return (
    <div className="grid gap-3">
      <Label htmlFor="friend-search" className="sr-only">
        Search people
      </Label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id="friend-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by username or exact email"
          autoComplete="off"
          className="pl-8"
        />
        {loading && (
          <Loader2
            className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
            aria-label="Searching"
          />
        )}
      </div>
      {active && !loading && users.length === 0 && (
        <p className="px-1 text-sm text-muted-foreground">No one found for “{query}”.</p>
      )}
      {active && users.length > 0 && (
        <ul aria-label="Search results" className="divide-y overflow-hidden rounded-xl border bg-card">
          {users.map((u) => (
            <UserRow key={u.id} user={u}>
              {friendIds.has(u.id) ? (
                <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                  <Check className="size-4" aria-hidden /> Friend
                </span>
              ) : relationships.outgoing[u.id] ? (
                <>
                  <span className="hidden text-xs text-muted-foreground sm:inline">Request sent</span>
                  <CancelRequestButton requestId={relationships.outgoing[u.id]} />
                </>
              ) : relationships.incoming[u.id] ? (
                <>
                  <span className="hidden text-xs text-muted-foreground sm:inline">Wants to be your friend</span>
                  <AcceptButton requestId={relationships.incoming[u.id]} user={u} />
                </>
              ) : (
                <AddFriendButton user={u} />
              )}
            </UserRow>
          ))}
        </ul>
      )}
    </div>
  );
}
