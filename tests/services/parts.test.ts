import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { notify } from "@/server/services/notifications";
import { emitToTask } from "@/server/realtime/emit";
import { listActivity } from "@/server/services/activity";
import { lockTask } from "@/server/services/access";
import { removeMember } from "@/server/services/members";
import { assignPart, removePart, setPartDone } from "@/server/services/parts";
import { getTaskDetail } from "@/server/services/tasks";
import { resetDb } from "../helpers/db";
import { makePart, makeTask, makeUser } from "../helpers/factories";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));
vi.mock("@/server/realtime/emit", () => ({
  emitToTask: vi.fn(),
  emitToUser: vi.fn(),
  removeUserFromTaskRoom: vi.fn(),
}));
const notifyMock = vi.mocked(notify);

describe("parts", () => {
  beforeEach(async () => {
    await resetDb();
    vi.clearAllMocks();
  });

  it("assignPart creates a part, logs PART_ASSIGNED, notifies the assignee and emits", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const dueAt = new Date("2027-02-01T12:00:00.000Z");
    const p = await assignPart(owner.id, t.id, {
      assigneeId: m.id,
      description: " Book flights ",
      dueAt,
      priority: "HIGH",
    });
    expect(p).toMatchObject({
      assignee: m,
      description: "Book flights",
      dueAt,
      priority: "HIGH",
      done: false,
      doneAt: null,
    });
    expect((await listActivity(owner.id, t.id))[0].type).toBe("PART_ASSIGNED");
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: m.id, type: "PART_ASSIGNED", actorId: owner.id, taskId: t.id }),
    );
    expect(vi.mocked(emitToTask)).toHaveBeenCalledWith(t.id, "task:changed", { taskId: t.id });
  });

  it("the owner can assign a part to themselves without notifying", async () => {
    const owner = await makeUser();
    const t = await makeTask(owner.id);
    const p = await assignPart(owner.id, t.id, { assigneeId: owner.id });
    expect(p.assignee.id).toBe(owner.id);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("re-assigning the same member updates and doesn't duplicate", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const p1 = await assignPart(owner.id, t.id, { assigneeId: m.id, description: "first" });
    const p2 = await assignPart(owner.id, t.id, { assigneeId: m.id, description: "second", priority: "LOW" });
    expect(p2.id).toBe(p1.id);
    expect(p2).toMatchObject({ description: "second", priority: "LOW" });
    expect(await db.taskPart.count()).toBe(1);
    expect((await listActivity(owner.id, t.id)).map((e) => e.type).slice(0, 2)).toEqual([
      "PART_UPDATED",
      "PART_ASSIGNED",
    ]);
  });

  it("assigning to a non-member → VALIDATION; a member assigning → FORBIDDEN", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const outsider = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    await expect(assignPart(owner.id, t.id, { assigneeId: outsider.id })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await expect(assignPart(m.id, t.id, { assigneeId: m.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      assignPart(owner.id, t.id, { assigneeId: m.id, description: "x".repeat(1001) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await db.taskPart.count()).toBe(0);
  });

  it("assigning a part while the assignee is being removed never leaves a part for a non-member", async () => {
    const ann = await makeUser();
    const bob = await makeUser();
    const t = await makeTask(ann.id, { memberIds: [bob.id] });
    let assigning: Promise<unknown> | undefined;
    await db.$transaction(async (tx) => {
      await lockTask(tx, t.id); // what removeMember does first
      assigning = assignPart(ann.id, t.id, { assigneeId: bob.id }).catch((e: unknown) => e);
      await new Promise((r) => setTimeout(r, 300));
      await tx.taskMember.deleteMany({ where: { taskId: t.id, userId: bob.id } });
    });
    expect(await assigning).toMatchObject({ code: "VALIDATION" });
    expect(await db.taskPart.count()).toBe(0);
  });

  it("concurrent removeMember + assignPart never leave a part for a non-member", async () => {
    const ann = await makeUser();
    for (let i = 0; i < 10; i++) {
      const bob = await makeUser();
      const t = await makeTask(ann.id, { memberIds: [bob.id] });
      await Promise.allSettled([
        assignPart(ann.id, t.id, { assigneeId: bob.id }),
        removeMember(ann.id, t.id, bob.id),
      ]);
      const parts = await db.taskPart.findMany({ where: { taskId: t.id } });
      const member = await db.taskMember.findUnique({ where: { taskId_userId: { taskId: t.id, userId: bob.id } } });
      if (!member) expect(parts).toHaveLength(0);
    }
  });

  it("two parts done → task status DONE", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const p1 = await makePart(t.id, owner.id);
    const p2 = await makePart(t.id, m.id);
    await setPartDone(owner.id, p1.id, true);
    expect((await getTaskDetail(owner.id, t.id)).status).toBe("OPEN");
    await setPartDone(m.id, p2.id, true);
    const d = await getTaskDetail(owner.id, t.id);
    expect(d.status).toBe("DONE");
    expect(d.partsDone).toBe(2);
  });

  it("setPartDone sets doneAt, logs PART_DONE, notifies the owner and emits", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const p = await makePart(t.id, m.id, { description: "flights" });
    const dto = await setPartDone(m.id, p.id, true);
    expect(dto.done).toBe(true);
    expect(dto.doneAt).toBeInstanceOf(Date);
    expect((await listActivity(owner.id, t.id))[0].type).toBe("PART_DONE");
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: owner.id, type: "PART_COMPLETED", actorId: m.id, taskId: t.id }),
    );
    expect(vi.mocked(emitToTask)).toHaveBeenCalledWith(t.id, "task:changed", { taskId: t.id });
  });

  it("the owner finishing their own part doesn't notify", async () => {
    const owner = await makeUser();
    const t = await makeTask(owner.id);
    const p = await makePart(t.id, owner.id);
    await setPartDone(owner.id, p.id, true);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("reopening clears doneAt and logs PART_REOPENED", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const p = await makePart(t.id, m.id, { done: true });
    const dto = await setPartDone(m.id, p.id, false);
    expect(dto).toMatchObject({ done: false, doneAt: null });
    expect((await db.taskPart.findUniqueOrThrow({ where: { id: p.id } })).doneAt).toBeNull();
    expect((await listActivity(owner.id, t.id))[0].type).toBe("PART_REOPENED");
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("setting the same state again is a no-op", async () => {
    const owner = await makeUser();
    const t = await makeTask(owner.id);
    const p = await makePart(t.id, owner.id, { done: true });
    await setPartDone(owner.id, p.id, true);
    expect(await listActivity(owner.id, t.id)).toEqual([]);
  });

  it("owner toggling the assignee's part → FORBIDDEN; a non-member → NOT_FOUND", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const stranger = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const p = await makePart(t.id, m.id);
    await expect(setPartDone(owner.id, p.id, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setPartDone(stranger.id, p.id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await db.taskPart.findUniqueOrThrow({ where: { id: p.id } })).done).toBe(false);
  });

  it("removePart: owner only, logs PART_REMOVED", async () => {
    const owner = await makeUser();
    const m = await makeUser();
    const t = await makeTask(owner.id, { memberIds: [m.id] });
    const p = await makePart(t.id, m.id);
    await expect(removePart(m.id, p.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removePart(owner.id, p.id);
    expect(await db.taskPart.count()).toBe(0);
    expect((await listActivity(owner.id, t.id))[0].type).toBe("PART_REMOVED");
    expect(vi.mocked(emitToTask)).toHaveBeenCalledWith(t.id, "task:changed", { taskId: t.id });
    await expect(removePart(owner.id, p.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
