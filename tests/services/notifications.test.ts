import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as emit from "@/server/realtime/emit";
import {
  listNotifications,
  markNotificationsRead,
  notify,
  unreadCount,
} from "@/server/services/notifications";
import { resetDb } from "../helpers/db";
import { makeTask, makeUser } from "../helpers/factories";

describe("notifications", () => {
  beforeEach(resetDb);
  afterEach(() => vi.restoreAllMocks());

  it("notify twice with the same dedupeKey creates one row and emits once", async () => {
    const spy = vi.spyOn(emit, "emitToUser");
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    const task = await makeTask(ann.id, { memberIds: [bob.id] });
    const input = {
      userId: bob.id,
      type: "PART_ASSIGNED" as const,
      taskId: task.id,
      actorId: ann.id,
      dedupeKey: "k1",
    };
    await notify(input);
    await notify(input);
    expect(await db.notification.count({ where: { userId: bob.id } })).toBe(1);
    const row = await db.notification.findFirstOrThrow({ where: { userId: bob.id } });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(bob.id, "notification:new", {
      id: row.id,
      type: "PART_ASSIGNED",
      unreadCount: 1,
    });
  });

  it("notify without dedupeKey creates a row each time and emits the id", async () => {
    const spy = vi.spyOn(emit, "emitToUser");
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    await notify({ userId: bob.id, type: "FRIEND_REQUEST", actorId: ann.id });
    await notify({ userId: bob.id, type: "FRIEND_REQUEST", actorId: ann.id });
    const rows = await db.notification.findMany({ where: { userId: bob.id }, orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(2);
    expect(spy).toHaveBeenLastCalledWith(bob.id, "notification:new", {
      id: expect.any(String),
      type: "FRIEND_REQUEST",
      unreadCount: 2,
    });
    const emitted = spy.mock.calls.map((c) => (c[2] as { id: string }).id);
    expect(new Set(emitted)).toEqual(new Set(rows.map((r) => r.id)));
  });

  it("notify skips notifying the actor themselves", async () => {
    const spy = vi.spyOn(emit, "emitToUser");
    const ann = await makeUser({ username: "ann" });
    await notify({ userId: ann.id, type: "MENTION", actorId: ann.id });
    expect(await db.notification.count()).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it("markNotificationsRead('all') → unreadCount 0", async () => {
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    await notify({ userId: bob.id, type: "FRIEND_REQUEST", actorId: ann.id });
    await notify({ userId: bob.id, type: "FRIEND_ACCEPTED", actorId: ann.id });
    expect(await unreadCount(bob.id)).toBe(2);
    expect(await markNotificationsRead(bob.id, "all")).toBe(2);
    expect(await unreadCount(bob.id)).toBe(0);
    // Already-read rows aren't touched again.
    expect(await markNotificationsRead(bob.id, "all")).toBe(0);
  });

  it("markNotificationsRead by ids only touches listed unread rows", async () => {
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    await notify({ userId: bob.id, type: "FRIEND_REQUEST", actorId: ann.id });
    await notify({ userId: bob.id, type: "FRIEND_ACCEPTED", actorId: ann.id });
    const [first] = await listNotifications(bob.id, {});
    expect(await markNotificationsRead(bob.id, [first!.id])).toBe(1);
    expect(await unreadCount(bob.id)).toBe(1);
  });

  it("a user can't mark another user's notification", async () => {
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    await notify({ userId: bob.id, type: "FRIEND_REQUEST", actorId: ann.id });
    const row = await db.notification.findFirstOrThrow({ where: { userId: bob.id } });
    expect(await markNotificationsRead(ann.id, [row.id])).toBe(0);
    expect(await markNotificationsRead(ann.id, "all")).toBe(0);
    expect(await unreadCount(bob.id)).toBe(1);
  });

  it("listNotifications is newest first with actor, task title and href", async () => {
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    const task = await makeTask(ann.id, { title: "Plan trip", memberIds: [bob.id] });
    await db.notification.createMany({
      data: [
        { userId: bob.id, type: "FRIEND_REQUEST", actorId: ann.id, createdAt: new Date("2026-01-01T00:00:00Z") },
        { userId: bob.id, type: "ADDED_TO_TASK", actorId: ann.id, taskId: task.id, createdAt: new Date("2026-01-02T00:00:00Z") },
        { userId: bob.id, type: "MENTION", actorId: ann.id, taskId: task.id, data: { messageId: "m1" }, createdAt: new Date("2026-01-03T00:00:00Z") },
        { userId: bob.id, type: "DUE_SOON", taskId: task.id, createdAt: new Date("2026-01-04T00:00:00Z"), readAt: new Date() },
        { userId: ann.id, type: "FRIEND_ACCEPTED", actorId: bob.id },
      ],
    });
    const list = await listNotifications(bob.id, {});
    expect(list.map((n) => n.type)).toEqual(["DUE_SOON", "MENTION", "ADDED_TO_TASK", "FRIEND_REQUEST"]);
    expect(list.map((n) => n.href)).toEqual([
      `/tasks/${task.id}`,
      `/tasks/${task.id}#chat`,
      `/tasks/${task.id}`,
      "/friends",
    ]);
    expect(list[0]!.actor).toBeNull();
    expect(list[1]!.actor).toEqual({ id: ann.id, username: "ann", name: ann.name });
    expect(list[1]!.taskTitle).toBe("Plan trip");
    expect(list[1]!.data).toEqual({ messageId: "m1" });
    expect(list[3]!.taskTitle).toBeNull();

    const unread = await listNotifications(bob.id, { unreadOnly: true });
    expect(unread.map((n) => n.type)).toEqual(["MENTION", "ADDED_TO_TASK", "FRIEND_REQUEST"]);
    expect(await listNotifications(bob.id, { limit: 2 })).toHaveLength(2);
  });
});

describe("listNotifications after removal (review finding #12)", () => {
  beforeEach(resetDb);

  it("a removed member sees the snapshot title, not later renames", async () => {
    const owner = await makeUser();
    const bob = await makeUser();
    const t = await makeTask(owner.id, { title: "Original", memberIds: [bob.id] });
    await db.notification.create({
      data: { userId: bob.id, type: "ADDED_TO_TASK", taskId: t.id, actorId: owner.id, data: { taskTitle: "Original" } },
    });
    expect((await listNotifications(bob.id))[0].taskTitle).toBe("Original");
    await db.task.update({ where: { id: t.id }, data: { title: "Renamed secret" } });
    expect((await listNotifications(bob.id))[0].taskTitle).toBe("Renamed secret"); // still a member
    await db.taskMember.deleteMany({ where: { taskId: t.id, userId: bob.id } });
    expect((await listNotifications(bob.id))[0].taskTitle).toBe("Original");
  });
});
