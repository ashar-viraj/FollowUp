"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateProfileAction } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PublicUser } from "@/server/services/types";

export function ProfileForm({ user }: { user: PublicUser }) {
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [pending, start] = useTransition();
  const dirty = name !== user.name || username !== user.username;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateProfileAction({ name, username });
          if (r.ok) {
            toast.success("Profile saved");
            setUsername(r.data.username);
          } else toast.error(r.message);
        });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="name">Name</Label>
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="username">Username</Label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">@</span>
          <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} className="pl-6" maxLength={20} />
        </div>
      </div>
      <div>
        <Button type="submit" disabled={!dirty || pending}>{pending ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
