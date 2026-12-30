import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { notify } from "@/server/services/notifications";
import { emitToTask, emitToUser, removeUserFromTaskRoom } from "@/server/realtime/emit";
import { listActivity } from "@/server/services/activity";
import { removeFriend } from "@/server/services/friends";
import { lockTask } from "@/server/services/access";
import { addMember, listAddableFriends, removeMember } from "@/server/services/members";
import { getTaskDetail } from "@/server/services/tasks";
import { resetDb } from "../helpers/db";
import { makeFriends, makePart, makeTask, makeUser } from "../helpers/factories";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));
vi.mock("@/server/realtime/emit", () => ({
  emitToTask: vi.fn(),
  emitToUser: vi.fn(),
  removeUserFromTaskRoom: vi.fn(),
}));

async function addMention(taskId: string, authorId: string, mentionedUserId: string, resolved = false) {
  const msg = await db.message.create({ data: { taskId, authorId, body: "@x ping" } });
  return db.mention.create({
    data: {
      messageId: msg.id,
      taskId,
      mentionedUserId,
      requesterId: authorId,
      resolvedAt: resolved ? new Date() : null,
    },
  });
}

describe("members", () => {
  beforeEach(async () => {
    await resetDb();
    vi.clearAllMocks();
  });

  it("owner adds an accepted friend: membership, activity, notification, emit", async () => {
    const owner = await makeUser();
    const friend = await makeUser();
    await makeFriends(friend.id, owner.id);
    const t = await makeTask(owner.id, { title: "Trip" });
    await addMember(owner.id, t.id, friend.id);

    const d = await getTaskDetail(friend.id, t.id);
    expect(d.viewerRole).toBe("MEMBER");
    expect((await listActivity(owner.id, t.id))[0].type).toBe("MEMBER_ADDED");
    expect(vi.mocked(notify)).toHaveBeenCalledWith(
      expect.objectContaining({ userId: friend.id, type: "ADDED_TO_TASK", actorId: owner.id, taskId: t.id }),
    );
    expect(vi.mocked(emitToTask)).toHaveBeenCalledWith(t.id, "task:changed", { taskId: t.id });
  });

  it("owner adds a non-friend → VALIDATION; a pending request is not enough", async () => {
    const owner = await makeUser();
    const stranger = await makeUser();
    const pending = await makeUser();
    await db.friendship.create({ data: { requesterId: owner.id, addresseeId: pending.id } });
    const t = await makeTask(owner.id);
    await expect(addMember(owner.id, t.id, stranger.id)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(addMember(owner.id, t.id, pending.id)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await db.taskMember.count()).toBe(1);
    expect(vi.mocked(notify)).not.toHaveBeenCalled();
  });

  it("adding an existing member → CONFLICT", async () => {
    const owner = await makeUser();
    const friend = await makeUser();
    await makeFriends(owner.id, friend.id);
    const t = await makeTask(owner.id, { memberIds: [friend.id] });
    await expect(addMember(owner.id, t.id, friend.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(addMember(owner.id, t.id, owner.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("a member adding someone → FORBIDDEN", async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const other = await makeUser();
    await makeFriends(member.id, other.id);
    await makeFriends(owner.id, other.id);
    const t = await makeTask(owner.id, { memberIds: [member.id] });
    await expect(addMember(member.id, t.id, other.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("removing a member deletes their part and open mentions, and kicks them out of the room", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    await makePart(t.id, m.id);
    const ownerPart = await makePart(t.id, owner.id);
    await addMention(t.id, owner.id, m.id); // open, to m → deleted
    const resolved = await addMention(t.id, owner.id, m.id, true); // resolved → kept
    const toOwner = await addMention(t.id, m.id, owner.id); // to owner → kept

    await removeMember(owner.id, t.id, m.id);

    expect(await db.taskMember.findMany({ where: { taskId: t.id } })).toHaveLength(1);
    expect((await db.taskPart.findMany()).map((p) => p.id)).toEqual([ownerPart.id]);
    expect((await db.mention.findMany()).map((x) => x.id).sort()).toEqual([resolved.id, toOwner.id].sort());
    await expect(getTaskDetail(m.id, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const [ev] = await listActivity(owner.id, t.id);
    expect(ev.type).toBe("MEMBER_REMOVED");
    expect(vi.mocked(removeUserFromTaskRoom)).toHaveBeenCalledWith(m.id, t.id);
    expect(vi.mocked(emitToUser)).toHaveBeenCalledWith(m.id, "task:removed", { taskId: t.id });
    expect(vi.mocked(emitToTask)).toHaveBeenCalledWith(t.id, "task:changed", { taskId: t.id });
  });

  it("removing a member waits for an in-flight assignment and deletes the part it created", async () => {
    const ann = await makeUser();
    const bob = await makeUser();
    const t = await makeTask(ann.id, { memberIds: [bob.id] });
    let removing: Promise<unknown> | undefined;
    await db.$transaction(async (tx) => {
      await lockTask(tx, t.id); // what assignPart does first
      removing = removeMember(ann.id, t.id, bob.id);
      await new Promise((r) => setTimeout(r, 300));
      await tx.taskPart.create({ data: { taskId: t.id, assigneeId: bob.id } });
    });
    await removing;
    expect(await db.taskPart.count()).toBe(0);
    expect(await db.taskMember.count({ where: { taskId: t.id } })).toBe(1);
  });

  it("a member can leave; a member can't remove someone else", async () => {
    const owner = await makeUser();
    const m1 = await makeUser();
    const m2 = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m1.id, m2.id] });
    await expect(removeMember(m1.id, t.id, m2.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(removeMember(m1.id, t.id, owner.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removeMember(m1.id, t.id, m1.id);
    expect(await db.taskMember.count({ where: { taskId: t.id } })).toBe(2);
    await expect(getTaskDetail(m1.id, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("the owner leaving → VALIDATION", async () => {
    const owner = await makeUser();
    const t = await makeTask(owner.id);
    await expect(removeMember(owner.id, t.id, owner.id)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await db.taskMember.count()).toBe(1);
  });

  it("removing someone who isn't a member → NOT_FOUND", async () => {
    const owner = await makeUser();
    const x = await makeUser();
    const t = await makeTask(owner.id);
    await expect(removeMember(owner.id, t.id, x.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("unfriending later doesn't remove task membership", async () => {
    const owner = await makeUser();
    const friend = await makeUser();
    await makeFriends(owner.id, friend.id);
    const t = await makeTask(owner.id);
    await addMember(owner.id, t.id, friend.id);
    await removeFriend(owner.id, friend.id);
    expect((await getTaskDetail(friend.id, t.id)).viewerRole).toBe("MEMBER");
  });

  it("listAddableFriends returns the owner's friends who aren't members yet (owner only)", async () => {
    const owner = await makeUser();
    const inTask = await makeUser({ name: "In" });
    const b = await makeUser({ name: "Bea" });
    const a = await makeUser({ name: "Al" });
    const pending = await makeUser();
    await makeFriends(owner.id, inTask.id);
    await makeFriends(b.id, owner.id);
    await makeFriends(owner.id, a.id);
    await db.friendship.create({ data: { requesterId: owner.id, addresseeId: pending.id } });
    const t = await makeTask(owner.id, { memberIds: [inTask.id] });
    expect(await listAddableFriends(owner.id, t.id)).toEqual([a, b]);
    await expect(listAddableFriends(inTask.id, t.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
