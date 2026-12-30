import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { listActivity } from "@/server/services/activity";
import { confirmUpload, requestUpload } from "@/server/services/attachments";
import * as storage from "@/server/storage";
import { createTask, deleteTask, getTaskDetail, listMyTasks, updateTask } from "@/server/services/tasks";
import { resetDb } from "../helpers/db";
import { makePart, makeTask, makeUser } from "../helpers/factories";

const DAY = 24 * 60 * 60 * 1000;

describe("tasks", () => {
  beforeEach(resetDb);

  it("createTask makes the creator OWNER and logs TASK_CREATED", async () => {
    const a = await makeUser();
    const { id } = await createTask(a.id, { title: "  Plan trip  ", description: "", priority: "HIGH" });
    const t = await db.task.findUniqueOrThrow({ where: { id }, include: { members: true } });
    expect(t.title).toBe("Plan trip");
    expect(t.description).toBeNull();
    expect(t.priority).toBe("HIGH");
    expect(t.ownerId).toBe(a.id);
    expect(t.members).toHaveLength(1);
    expect(t.members[0]).toMatchObject({ userId: a.id, role: "OWNER" });
    const activity = await listActivity(a.id, id);
    expect(activity.map((e) => e.type)).toEqual(["TASK_CREATED"]);
    expect(activity[0].actor.id).toBe(a.id);
  });

  it("createTask defaults priority to MEDIUM", async () => {
    const a = await makeUser();
    const { id } = await createTask(a.id, { title: "t" });
    expect((await db.task.findUniqueOrThrow({ where: { id } })).priority).toBe("MEDIUM");
  });

  it("createTask rejects an empty or 121-char title with VALIDATION", async () => {
    const a = await makeUser();
    await expect(createTask(a.id, { title: "" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTask(a.id, { title: "   " })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTask(a.id, { title: "x".repeat(121) })).rejects.toMatchObject({ code: "VALIDATION" });
    await createTask(a.id, { title: "x".repeat(120) });
    expect(await db.task.count()).toBe(1);
  });

  it("updateTask changes only the given fields and logs their names", async () => {
    const a = await makeUser();
    const { id } = await createTask(a.id, { title: "Old", description: "keep me", priority: "LOW" });
    const dueAt = new Date("2027-01-10T22:59:59.999Z");
    await updateTask(a.id, id, { title: "New", dueAt });
    const t = await db.task.findUniqueOrThrow({ where: { id } });
    expect(t).toMatchObject({ title: "New", description: "keep me", priority: "LOW", dueAt });
    const [latest] = await listActivity(a.id, id);
    expect(latest.type).toBe("TASK_UPDATED");
    expect((latest.data.fields as string[]).sort()).toEqual(["dueAt", "title"]);
  });

  it("updateTask can clear description and due date", async () => {
    const a = await makeUser();
    const { id } = await createTask(a.id, { title: "T", description: "d", dueAt: new Date() });
    await updateTask(a.id, id, { description: null, dueAt: null });
    const t = await db.task.findUniqueOrThrow({ where: { id } });
    expect(t.description).toBeNull();
    expect(t.dueAt).toBeNull();
  });

  it("updateTask with an empty or unchanged patch is a no-op", async () => {
    const a = await makeUser();
    const { id } = await createTask(a.id, { title: "Same" });
    await updateTask(a.id, id, {});
    await updateTask(a.id, id, { title: "Same" });
    expect((await listActivity(a.id, id)).map((e) => e.type)).toEqual(["TASK_CREATED"]);
  });

  it("updateTask validates the patch", async () => {
    const a = await makeUser();
    const { id } = await createTask(a.id, { title: "T" });
    await expect(updateTask(a.id, id, { title: "" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(updateTask(a.id, id, { title: "y".repeat(121) })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("deleteTask removes the task and everything in it", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const t = await makeTask(a.id, { memberIds: [b.id] });
    await makePart(t.id, b.id);
    await deleteTask(a.id, t.id);
    expect(await db.task.count()).toBe(0);
    expect(await db.taskMember.count()).toBe(0);
    expect(await db.taskPart.count()).toBe(0);
    await expect(getTaskDetail(a.id, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("deleteTask removes the task's stored files (final and staging objects)", async () => {
    await storage.ensureBucket();
    const a = await makeUser();
    const t = await makeTask(a.id);
    const putTo = async (u: { uploadUrl: string; headers: Record<string, string> }, body: string) => {
      const res = await fetch(u.uploadUrl, { method: "PUT", headers: u.headers, body });
      expect(res.ok).toBe(true);
    };
    const ready = await requestUpload(a.id, t.id, { filename: "r.txt", mime: "text/plain", size: 5 });
    await putTo(ready, "ready");
    await confirmUpload(a.id, ready.attachmentId);
    const pending = await requestUpload(a.id, t.id, { filename: "p.txt", mime: "text/plain", size: 7 });
    await putTo(pending, "pending");
    const readyKey = (await db.attachment.findUniqueOrThrow({ where: { id: ready.attachmentId } })).storageKey;
    expect(await storage.headSize(readyKey)).toBe(5);
    expect(await storage.headSize(`staging/${pending.attachmentId}`)).toBe(7);

    await deleteTask(a.id, t.id);
    expect(await db.attachment.count()).toBe(0);
    expect(await storage.headSize(readyKey)).toBeNull();
    expect(await storage.headSize(`staging/${pending.attachmentId}`)).toBeNull();
  });

  it("deleteTask still succeeds when removing an object fails (logged)", async () => {
    await storage.ensureBucket();
    const a = await makeUser();
    const t = await makeTask(a.id);
    await db.attachment.create({
      data: { taskId: t.id, uploaderId: a.id, storageKey: `tasks/${t.id}/x`, filename: "x", mime: "text/plain", size: 1, status: "READY" },
    });
    const prev = process.env.S3_BUCKET;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.S3_BUCKET = "no-such-bucket-followup";
    try {
      await deleteTask(a.id, t.id);
    } finally {
      process.env.S3_BUCKET = prev;
    }
    expect(await db.task.count()).toBe(0);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("getTaskDetail returns the full detail: owner first, parts by assignee name, viewer's part", async () => {
    const owner = await makeUser({ name: "Zed Owner" });
    const bob = await makeUser({ name: "Bob" });
    const amy = await makeUser({ name: "Amy" });
    const t = await makeTask(owner.id, { memberIds: [bob.id, amy.id], title: "Detail" });
    await makePart(t.id, bob.id, { done: true, description: "bob part" });
    const amyPart = await makePart(t.id, amy.id);

    const d = await getTaskDetail(amy.id, t.id);
    expect(d.title).toBe("Detail");
    expect(d.viewerRole).toBe("MEMBER");
    expect(d.owner.id).toBe(owner.id);
    expect(d.members.map((m) => [m.name, m.role])).toEqual([
      ["Zed Owner", "OWNER"],
      ["Amy", "MEMBER"],
      ["Bob", "MEMBER"],
    ]);
    expect(d.parts.map((p) => p.assignee.name)).toEqual(["Amy", "Bob"]);
    expect(d.parts[1]).toMatchObject({ description: "bob part", done: true, priority: null });
    expect(d.parts[1].doneAt).toBeInstanceOf(Date);
    expect(d.myPart).toEqual({ id: amyPart.id, done: false });
    expect(d.partsDone).toBe(1);
    expect(d.partsTotal).toBe(2);
    expect(d.status).toBe("OPEN");
    expect(d.createdAt).toBeInstanceOf(Date);
    expect(d.updatedAt).toBeInstanceOf(Date);
    expect(d.description).toBeNull();

    const asOwner = await getTaskDetail(owner.id, t.id);
    expect(asOwner.viewerRole).toBe("OWNER");
    expect(asOwner.myPart).toBeNull();
  });

  it("getTaskDetail derives status using the given now", async () => {
    const a = await makeUser();
    const dueAt = new Date("2027-01-01T00:00:00.000Z");
    const t = await makeTask(a.id, { dueAt });
    await makePart(t.id, a.id);
    expect((await getTaskDetail(a.id, t.id, new Date(dueAt.getTime()))).status).toBe("OPEN");
    expect((await getTaskDetail(a.id, t.id, new Date(dueAt.getTime() + 1))).status).toBe("OVERDUE");
  });

  describe("listMyTasks", () => {
    it("scopes: all, owned, assigned; never shows tasks I'm not in", async () => {
      const me = await makeUser();
      const other = await makeUser();
      const mine = await makeTask(me.id, { title: "mine" });
      const theirsAssigned = await makeTask(other.id, { title: "theirs-assigned", memberIds: [me.id] });
      await makePart(theirsAssigned.id, me.id);
      const theirsMember = await makeTask(other.id, { title: "theirs-member", memberIds: [me.id] });
      await makePart(theirsMember.id, other.id);
      await makeTask(other.id, { title: "not-mine" });

      const titles = async (scope: "all" | "owned" | "assigned") =>
        (await listMyTasks(me.id, { scope, sort: "updated" })).map((t) => t.title).sort();

      expect(await titles("all")).toEqual(["mine", "theirs-assigned", "theirs-member"]);
      expect(await titles("owned")).toEqual(["mine"]);
      expect(await titles("assigned")).toEqual(["theirs-assigned"]);
      expect(mine.id).toBeTruthy();
    });

    it("summary has owner, counts and myPart", async () => {
      const me = await makeUser();
      const other = await makeUser();
      const t = await makeTask(other.id, { memberIds: [me.id] });
      const p = await makePart(t.id, me.id, { done: true });
      await makePart(t.id, other.id);
      const [s] = await listMyTasks(me.id, { scope: "all", sort: "updated" });
      expect(s.owner).toEqual(other);
      expect(s).toMatchObject({ partsDone: 1, partsTotal: 2, myPart: { id: p.id, done: true }, status: "OPEN" });
    });

    it("sort 'due' puts nulls last", async () => {
      const me = await makeUser();
      const now = new Date();
      await makeTask(me.id, { title: "none" });
      await makeTask(me.id, { title: "later", dueAt: new Date(now.getTime() + 5 * DAY) });
      await makeTask(me.id, { title: "soon", dueAt: new Date(now.getTime() + DAY) });
      const r = await listMyTasks(me.id, { scope: "all", sort: "due" }, now);
      expect(r.map((t) => t.title)).toEqual(["soon", "later", "none"]);
    });

    it("sort 'priority' is HIGH→LOW then due date", async () => {
      const me = await makeUser();
      const now = new Date();
      await makeTask(me.id, { title: "low", priority: "LOW", dueAt: new Date(now.getTime() + DAY) });
      await makeTask(me.id, { title: "high-late", priority: "HIGH", dueAt: new Date(now.getTime() + 9 * DAY) });
      await makeTask(me.id, { title: "high-none", priority: "HIGH" });
      await makeTask(me.id, { title: "high-soon", priority: "HIGH", dueAt: new Date(now.getTime() + 2 * DAY) });
      await makeTask(me.id, { title: "medium", priority: "MEDIUM" });
      const r = await listMyTasks(me.id, { scope: "all", sort: "priority" }, now);
      expect(r.map((t) => t.title)).toEqual(["high-soon", "high-late", "high-none", "medium", "low"]);
    });

    it("sort 'updated' is most recently updated first", async () => {
      const me = await makeUser();
      const a = await makeTask(me.id, { title: "a" });
      await makeTask(me.id, { title: "b" });
      await new Promise((r) => setTimeout(r, 5));
      await updateTask(me.id, a.id, { title: "a2" });
      const r = await listMyTasks(me.id, { scope: "all", sort: "updated" });
      expect(r.map((t) => t.title)).toEqual(["a2", "b"]);
    });

    it("filter status OVERDUE returns only overdue tasks", async () => {
      const me = await makeUser();
      const now = new Date();
      const past = new Date(now.getTime() - DAY);
      const overdue = await makeTask(me.id, { title: "overdue", dueAt: past });
      await makePart(overdue.id, me.id);
      await makeTask(me.id, { title: "overdue-no-parts", dueAt: past });
      const doneLate = await makeTask(me.id, { title: "done-late", dueAt: past });
      await makePart(doneLate.id, me.id, { done: true });
      const open = await makeTask(me.id, { title: "open", dueAt: new Date(now.getTime() + DAY) });
      await makePart(open.id, me.id);
      await makeTask(me.id, { title: "no-parts" });

      const r = await listMyTasks(me.id, { scope: "all", status: "OVERDUE", sort: "due" }, now);
      expect(r.map((t) => t.title).sort()).toEqual(["overdue", "overdue-no-parts"]);
      expect(r.every((t) => t.status === "OVERDUE")).toBe(true);

      const done = await listMyTasks(me.id, { scope: "all", status: "DONE", sort: "due" }, now);
      expect(done.map((t) => t.title)).toEqual(["done-late"]);
    });

    it("filter by priority", async () => {
      const me = await makeUser();
      await makeTask(me.id, { title: "h", priority: "HIGH" });
      await makeTask(me.id, { title: "l", priority: "LOW" });
      const r = await listMyTasks(me.id, { scope: "all", priority: "HIGH", sort: "updated" });
      expect(r.map((t) => t.title)).toEqual(["h"]);
    });
  });
});
