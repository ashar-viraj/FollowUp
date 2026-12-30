import type { Metadata } from "next";
import { FriendSearch, type Relationships } from "@/components/friends/FriendSearch";
import { CancelRequestButton, RemoveFriendButton, RespondButtons } from "@/components/friends/FriendActions";
import { UserRow } from "@/components/friends/UserRow";
import { requirePageUser } from "@/lib/session";
import { listFriendRequests, listFriends } from "@/server/services/friends";

export const metadata: Metadata = { title: "Friends" };

function Section({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        {title}
        <span className="rounded-full bg-muted px-1.5 text-xs text-muted-foreground tabular-nums">{count}</span>
      </h2>
      {count === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">{children}</ul>
      )}
    </section>
  );
}

export default async function FriendsPage() {
  const user = await requirePageUser();
  const [friends, requests] = await Promise.all([listFriends(user.id), listFriendRequests(user.id)]);

  const relationships: Relationships = {
    friendIds: friends.map((f) => f.id),
    incoming: Object.fromEntries(requests.incoming.map((r) => [r.from.id, r.id])),
    outgoing: Object.fromEntries(requests.outgoing.map((r) => [r.to.id, r.id])),
  };

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-8">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Friends</h1>
        <p className="text-sm text-muted-foreground">
          Only friends can be added to your tasks. Find people by their @username or exact email.
        </p>
      </div>

      <FriendSearch relationships={relationships} />

      {requests.incoming.length > 0 && (
        <Section title="Friend requests" count={requests.incoming.length} empty="">
          {requests.incoming.map((r) => (
            <UserRow key={r.id} user={r.from}>
              <RespondButtons requestId={r.id} user={r.from} />
            </UserRow>
          ))}
        </Section>
      )}

      <Section title="Your friends" count={friends.length} empty="No friends yet. Search above to add someone.">
        {friends.map((f) => (
          <UserRow key={f.id} user={f}>
            <RemoveFriendButton user={f} />
          </UserRow>
        ))}
      </Section>

      {requests.outgoing.length > 0 && (
        <Section title="Sent requests" count={requests.outgoing.length} empty="">
          {requests.outgoing.map((r) => (
            <UserRow key={r.id} user={r.to}>
              <span className="hidden text-xs text-muted-foreground sm:inline">Pending</span>
              <CancelRequestButton requestId={r.id} />
            </UserRow>
          ))}
        </Section>
      )}
    </div>
  );
}
