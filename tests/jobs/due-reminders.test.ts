import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { runDueReminders, startDueReminderLoop } from "@/server/jobs/due-reminders";
import { resetDb } from "../helpers/db";
import { makePart, makeTask, makeUser } from "../helpers/factories";

const H = 60 * 60 * 1000;
const now = new Date("2026-12-30T12:00:00.000Z");
const at = (ms: number) => new Date(now.getTime() + ms);

describe("runDueReminders", () => {
  beforeEach(resetDb);
  afterEach(() => vi.restoreAllMocks());

  async function setup() {
    const ann = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob" });
    return { ann, bob };
  }

  it("a part due in 2h → 1 notification; running again → 0", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id] });
    const part = await makePart(task.id, bob.id, { dueAt: at(2 * H) });
    expect(await runDueReminders(now)).toBe(1);
    const rows = await db.notification.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: bob.id,
      type: "DUE_SOON",
      taskId: task.id,
      actorId: null,
      dedupeKey: `due:${part.id}:${at(2 * H).toISOString()}`,
      data: { partId: part.id, dueAt: at(2 * H).toISOString() },
    });
    expect(await runDueReminders(new Date(now.getTime() + 15 * 60 * 1000))).toBe(0);
    expect(await db.notification.count()).toBe(1);
  });

  it("a part due in 30h → 0", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id] });
    await makePart(task.id, bob.id, { dueAt: at(30 * H) });
    expect(await runDueReminders(now)).toBe(0);
  });

  it("a part due exactly at now+24h → 1 (window is inclusive at the end)", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id] });
    await makePart(task.id, bob.id, { dueAt: at(24 * H) });
    expect(await runDueReminders(now)).toBe(1);
  });

  it("a done part → 0", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id] });
    await makePart(task.id, bob.id, { dueAt: at(2 * H), done: true });
    expect(await runDueReminders(now)).toBe(0);
  });

  it("a part with no dueAt whose task is due in 1h → 1", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id], dueAt: at(1 * H) });
    const part = await makePart(task.id, bob.id);
    expect(await runDueReminders(now)).toBe(1);
    const row = await db.notification.findFirstOrThrow();
    expect(row.dedupeKey).toBe(`due:${part.id}:${at(1 * H).toISOString()}`);
  });

  it("part.dueAt overrides task.dueAt", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id], dueAt: at(1 * H) });
    await makePart(task.id, bob.id, { dueAt: at(48 * H) });
    expect(await runDueReminders(now)).toBe(0);
  });

  it("a part that is already overdue → 0", async () => {
    const { ann, bob } = await setup();
    const task = await makeTask(ann.id, { memberIds: [bob.id] });
    await makePart(task.id, bob.id, { dueAt: at(-1 * H) });
    expect(await runDueReminders(now)).toBe(0);
  });

  it("the owner's own part notifies the owner (actorId is null)", async () => {
    const { ann } = await setup();
    const task = await makeTask(ann.id);
    await makePart(task.id, ann.id, { dueAt: at(3 * H) });
    expect(await runDueReminders(now)).toBe(1);
    expect((await db.notification.findFirstOrThrow()).userId).toBe(ann.id);
  });
});

describe("startDueReminderLoop", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("swallows and logs errors, and the stop function clears the interval", async () => {
    vi.useFakeTimers();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const findSpy = vi.spyOn(db.taskPart, "findMany").mockRejectedValue(new Error("boom"));
    const stop = startDueReminderLoop();
    await vi.advanceTimersByTimeAsync(0);
    expect(findSpy).toHaveBeenCalledTimes(1);
    expect(errSpy).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(findSpy).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(findSpy).toHaveBeenCalledTimes(2);
  });
});
