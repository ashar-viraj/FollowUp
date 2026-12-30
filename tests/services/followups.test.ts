import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));

import { db } from "@/lib/db";
import { postMessage } from "@/server/services/chat";
import { listFollowUps, resolveFollowUp } from "@/server/services/followups";
import { resetDb } from "../helpers/db";
import { makeTask, makeUser } from "../helpers/factories";

async function setup() {
  const ann = await makeUser({ username: "ann" });
  const bob = await makeUser({ username: "bob" });
  const carol = await makeUser({ username: "carol" });
  const task = await makeTask(ann.id, { memberIds: [bob.id, carol.id], title: "Trip" });
  return { ann, bob, carol, task };
}

const open = { status: "open" } as const;
const resolved = { status: "resolved" } as const;

describe("followups", () => {
  beforeEach(resetDb);

  it("ann mentions bob → bob received/open and ann sent/open", async () => {
    const { ann, bob, carol, task } = await setup();
    const msg = await postMessage(ann.id, task.id, { body: "@bob can you send the file?" });

    const received = await listFollowUps(bob.id, { direction: "received", ...open });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      taskId: task.id,
      taskTitle: "Trip",
      requester: { id: ann.id, username: "ann" },
      mentioned: { id: bob.id, username: "bob" },
      resolvedAt: null,
    });
    expect(received[0].message).toMatchObject({ id: msg.id, body: msg.body });
    expect(received[0].message.mentions.map((u) => u.id)).toEqual([bob.id]);

    const sent = await listFollowUps(ann.id, { direction: "sent", ...open });
    expect(sent.map((f) => f.id)).toEqual([received[0].id]);

    expect(await listFollowUps(bob.id, { direction: "sent", ...open })).toEqual([]);
    expect(await listFollowUps(ann.id, { direction: "received", ...open })).toEqual([]);
    expect(await listFollowUps(carol.id, { direction: "received", ...open })).toEqual([]);
  });

  it("bob posting any message in that task resolves it for both sides", async () => {
    const { ann, bob, task } = await setup();
    await postMessage(ann.id, task.id, { body: "@bob ping" });
    await postMessage(bob.id, task.id, { body: "done" });

    expect(await listFollowUps(bob.id, { direction: "received", ...open })).toEqual([]);
    expect(await listFollowUps(ann.id, { direction: "sent", ...open })).toEqual([]);
    const r = await listFollowUps(bob.id, { direction: "received", ...resolved });
    expect(r).toHaveLength(1);
    expect(r[0].resolvedAt).toBeInstanceOf(Date);
    expect(await listFollowUps(ann.id, { direction: "sent", ...resolved })).toHaveLength(1);
  });

  it("lists newest first", async () => {
    const { ann, bob, task } = await setup();
    await postMessage(ann.id, task.id, { body: "@bob one" });
    await new Promise((r) => setTimeout(r, 5));
    await postMessage(ann.id, task.id, { body: "@bob two" });
    const list = await listFollowUps(bob.id, { direction: "received", ...open });
    expect(list.map((f) => f.message.body)).toEqual(["@bob two", "@bob one"]);
  });

  it("resolveFollowUp: mentioned user or requester may resolve; others get NOT_FOUND", async () => {
    const { ann, bob, carol, task } = await setup();
    await postMessage(ann.id, task.id, { body: "@bob a" });
    await postMessage(ann.id, task.id, { body: "@bob b" });
    const [second, first] = await listFollowUps(bob.id, { direction: "received", ...open });

    await expect(resolveFollowUp(carol.id, first.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(resolveFollowUp(bob.id, "missing")).rejects.toMatchObject({ code: "NOT_FOUND" });

    const r1 = await resolveFollowUp(bob.id, first.id);
    expect(r1.resolvedAt).toBeInstanceOf(Date);
    const r2 = await resolveFollowUp(ann.id, second.id);
    expect(r2.resolvedAt).toBeInstanceOf(Date);

    // Idempotent: resolving again keeps the original timestamp.
    const again = await resolveFollowUp(bob.id, first.id);
    expect(again.resolvedAt!.getTime()).toBe(r1.resolvedAt!.getTime());

    expect(await listFollowUps(bob.id, { direction: "received", ...open })).toEqual([]);
    expect(await listFollowUps(bob.id, { direction: "received", ...resolved })).toHaveLength(2);
  });

  it("after bob is removed from the task, its follow-ups disappear from bob's lists", async () => {
    const { ann, bob, task } = await setup();
    await postMessage(ann.id, task.id, { body: "@bob ping" });
    await postMessage(bob.id, task.id, { body: "@ann pong" });
    const [f] = await listFollowUps(bob.id, { direction: "received", ...resolved });

    await db.taskMember.delete({ where: { taskId_userId: { taskId: task.id, userId: bob.id } } });

    for (const direction of ["received", "sent"] as const) {
      for (const status of ["open", "resolved"] as const) {
        expect(await listFollowUps(bob.id, { direction, status })).toEqual([]);
      }
    }
    await expect(resolveFollowUp(bob.id, f.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Ann is still a member and still sees both.
    expect(await listFollowUps(ann.id, { direction: "sent", ...resolved })).toHaveLength(1);
    expect(await listFollowUps(ann.id, { direction: "received", ...open })).toHaveLength(1);
  });

  it("rejects an invalid filter with VALIDATION", async () => {
    const { ann } = await setup();
    await expect(
      listFollowUps(ann.id, { direction: "sideways" as "sent", status: "open" }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("resolveFollowUp hardening (review finding #1)", () => {
  beforeEach(resetDb);

  it("a non-string mentionId cannot resolve other people's follow-ups", async () => {
    const mallory = await makeUser();
    const ann = await makeUser();
    const bob = await makeUser();
    // Mallory has a follow-up of her own somewhere.
    const own = await makeTask(mallory.id, { memberIds: [ann.id] });
    const m1 = await db.message.create({ data: { taskId: own.id, authorId: ann.id, body: "hi" } });
    await db.mention.create({ data: { messageId: m1.id, taskId: own.id, mentionedUserId: mallory.id, requesterId: ann.id } });
    // A victim task Mallory is not part of.
    const victim = await makeTask(ann.id, { memberIds: [bob.id] });
    const m2 = await db.message.create({ data: { taskId: victim.id, authorId: ann.id, body: "hey" } });
    await db.mention.create({ data: { messageId: m2.id, taskId: victim.id, mentionedUserId: bob.id, requesterId: ann.id } });

    await expect(
      resolveFollowUp(mallory.id, { not: "x" } as unknown as string),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.mention.count({ where: { taskId: victim.id, resolvedAt: null } })).toBe(1);
    expect(await db.mention.count({ where: { taskId: own.id, resolvedAt: null } })).toBe(1);
  });
});
