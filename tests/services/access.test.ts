import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { requireMember, requireOwner } from "@/server/services/access";
import { listActivity } from "@/server/services/activity";
import { deleteTask, getTaskDetail, updateTask } from "@/server/services/tasks";
import { addMember, listAddableFriends, removeMember } from "@/server/services/members";
import { assignPart, removePart, setPartDone } from "@/server/services/parts";
import { resetDb } from "../helpers/db";
import { makeFriends, makePart, makeTask, makeUser } from "../helpers/factories";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));

describe("access control", () => {
  beforeEach(resetDb);

  async function setup() {
    const owner = await makeUser({ username: "owner" });
    const member = await makeUser({ username: "member" });
    const stranger = await makeUser({ username: "stranger" });
    const task = await makeTask(owner.id, { memberIds: [member.id] });
    const part = await makePart(task.id, member.id);
    return { owner, member, stranger, task, part };
  }

  it("requireMember / requireOwner return roles and reject correctly", async () => {
    const { owner, member, stranger, task } = await setup();
    expect(await requireMember(owner.id, task.id)).toEqual({ role: "OWNER" });
    expect(await requireMember(member.id, task.id)).toEqual({ role: "MEMBER" });
    await expect(requireMember(stranger.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(requireOwner(member.id, task.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(requireOwner(stranger.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a stranger gets NOT_FOUND for task reads and writes", async () => {
    const { stranger, task } = await setup();
    await expect(getTaskDetail(stranger.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateTask(stranger.id, task.id, { title: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteTask(stranger.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(listActivity(stranger.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a guessed task id reveals nothing: same error as a task that does not exist", async () => {
    const { stranger, task } = await setup();
    const existing = await getTaskDetail(stranger.id, task.id).catch((e) => e);
    const missing = await getTaskDetail(stranger.id, "does-not-exist").catch((e) => e);
    expect(existing.code).toBe("NOT_FOUND");
    expect(missing.code).toBe("NOT_FOUND");
    expect(existing.message).toBe(missing.message);
  });

  it("a stranger gets NOT_FOUND for member and part operations", async () => {
    const { owner, member, stranger, task, part } = await setup();
    await makeFriends(stranger.id, owner.id);
    await expect(addMember(stranger.id, task.id, owner.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(removeMember(stranger.id, task.id, member.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(listAddableFriends(stranger.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(assignPart(stranger.id, task.id, { assigneeId: member.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(removePart(stranger.id, part.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setPartDone(stranger.id, part.id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setPartDone(stranger.id, "no-such-part", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a member gets FORBIDDEN for owner-only actions", async () => {
    const { member, task } = await setup();
    await expect(updateTask(member.id, task.id, { title: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteTask(member.id, task.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await db.task.count()).toBe(1);
  });
});
