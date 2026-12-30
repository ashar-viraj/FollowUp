import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { startAttachmentSweeper, sweepAttachments } from "@/server/jobs/attachment-sweeper";
import { confirmUpload, requestUpload, type UploadTicket } from "@/server/services/attachments";
import { postMessage } from "@/server/services/chat";
import { ensureBucket, headSize } from "@/server/storage";
import { resetDb } from "../helpers/db";
import { makeTask, makeUser } from "../helpers/factories";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));

const H = 60 * 60 * 1000;

async function put(u: UploadTicket, body: string | Uint8Array<ArrayBuffer>) {
  const res = await fetch(u.uploadUrl, { method: "PUT", headers: u.headers, body });
  if (!res.ok) throw new Error(`PUT failed: ${res.status}`);
}

const backdate = (id: string, ms: number) =>
  db.attachment.update({ where: { id }, data: { createdAt: new Date(Date.now() - ms) } });

const keyOf = async (id: string) => (await db.attachment.findUniqueOrThrow({ where: { id } })).storageKey;

async function setup() {
  const ann = await makeUser({ username: "ann" });
  const task = await makeTask(ann.id);
  return { ann, task };
}

describe("sweepAttachments", () => {
  beforeAll(async () => {
    await ensureBucket();
  });
  beforeEach(resetDb);

  it("deletes PENDING rows older than 1 h with their staging objects; keeps newer ones", async () => {
    const { ann, task } = await setup();
    const old = await requestUpload(ann.id, task.id, { filename: "old.txt", mime: "text/plain", size: 3 });
    await put(old, "old");
    await backdate(old.attachmentId, 61 * 60 * 1000);
    const fresh = await requestUpload(ann.id, task.id, { filename: "new.txt", mime: "text/plain", size: 3 });
    await put(fresh, "new");

    const r = await sweepAttachments(new Date());
    expect(r.pendingDeleted).toBe(1);
    expect(r.draftsDeleted).toBe(0);
    expect(await db.attachment.findUnique({ where: { id: old.attachmentId } })).toBeNull();
    expect(await headSize(`staging/${old.attachmentId}`)).toBeNull();
    expect(await db.attachment.findUnique({ where: { id: fresh.attachmentId } })).not.toBeNull();
    expect(await headSize(`staging/${fresh.attachmentId}`)).toBe(3);
  });

  it("deletes unsent chat drafts older than 24 h with their objects; keeps sent ones, task files and newer drafts", async () => {
    const { ann, task } = await setup();
    const upload = async (name: string, purpose: "task" | "chat") => {
      const u = await requestUpload(ann.id, task.id, { filename: name, mime: "text/plain", size: 4, purpose });
      await put(u, "data");
      return confirmUpload(ann.id, u.attachmentId);
    };
    const stale = await upload("stale", "chat");
    const recent = await upload("recent", "chat");
    const sent = await upload("sent", "chat");
    const file = await upload("file", "task");
    await postMessage(ann.id, task.id, { body: "here", attachmentIds: [sent.id] });
    for (const a of [stale, sent, file]) await backdate(a.id, 25 * H);
    await backdate(recent.id, 23 * H);
    const staleKey = await keyOf(stale.id);

    const r = await sweepAttachments(new Date());
    expect(r).toMatchObject({ pendingDeleted: 0, draftsDeleted: 1 });
    expect(await db.attachment.findUnique({ where: { id: stale.id } })).toBeNull();
    expect(await headSize(staleKey)).toBeNull();
    for (const a of [recent, sent, file]) {
      expect(await headSize(await keyOf(a.id))).toBe(4);
    }
  });

  it("deletes staging objects older than 1 h (re-PUTs to an old ticket)", async () => {
    const { ann, task } = await setup();
    const u = await requestUpload(ann.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
    await put(u, "hello");
    await confirmUpload(ann.id, u.attachmentId);
    await put(u, "again"); // lands in staging again after confirm
    const staging = `staging/${u.attachmentId}`;
    expect(await headSize(staging)).toBe(5);

    await sweepAttachments(new Date());
    expect(await headSize(staging)).toBe(5); // too new to sweep

    const r = await sweepAttachments(new Date(Date.now() + 2 * H));
    expect(r.stagingDeleted).toBeGreaterThanOrEqual(1);
    expect(await headSize(staging)).toBeNull();
    // The confirmed file is untouched.
    expect(await headSize(await keyOf(u.attachmentId))).toBe(5);
  });
});

describe("startAttachmentSweeper", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs now and hourly, swallows and logs errors, and the stop function clears the interval", async () => {
    vi.useFakeTimers();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const findSpy = vi.spyOn(db.attachment, "findMany").mockRejectedValue(new Error("boom"));
    const stop = startAttachmentSweeper();
    await vi.advanceTimersByTimeAsync(0);
    expect(findSpy).toHaveBeenCalled();
    const calls = findSpy.mock.calls.length;
    expect(errSpy).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(H);
    expect(findSpy.mock.calls.length).toBeGreaterThan(calls);
    stop();
    const after = findSpy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3 * H);
    expect(findSpy.mock.calls.length).toBe(after);
  });
});
