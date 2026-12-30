import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUserId: vi.fn() }));
vi.mock("@/server/realtime/emit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/realtime/emit")>()),
  emitToTask: vi.fn(),
}));

import { POST as requestUploadRoute } from "@/app/api/attachments/route";
import { DELETE as deleteRoute } from "@/app/api/attachments/[id]/route";
import { POST as confirmRoute } from "@/app/api/attachments/[id]/confirm/route";
import { GET as downloadRoute } from "@/app/api/attachments/[id]/download/route";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { LIMITS } from "@/lib/validation";
import { emitToTask } from "@/server/realtime/emit";
import {
  confirmUpload,
  deleteAttachment,
  getDownloadUrl,
  listAttachments,
  requestUpload,
} from "@/server/services/attachments";
import { ensureBucket, headSize } from "@/server/storage";
import { resetDb } from "../helpers/db";
import { makeTask, makeUser } from "../helpers/factories";

async function setup() {
  const ann = await makeUser({ username: "ann" });
  const bob = await makeUser({ username: "bob" });
  const carol = await makeUser({ username: "carol" });
  const dave = await makeUser({ username: "dave" });
  const task = await makeTask(ann.id, { memberIds: [bob.id, carol.id] });
  return { ann, bob, carol, dave, task };
}

async function put(upload: { uploadUrl: string; headers: Record<string, string> }, body: Uint8Array<ArrayBuffer> | string) {
  const res = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body });
  if (!res.ok) throw new Error(`PUT failed: ${res.status} ${await res.text()}`);
}

/** request → PUT → confirm. */
async function upload(actorId: string, taskId: string, content: string, filename = "hello.txt") {
  const bytes = new TextEncoder().encode(content);
  const u = await requestUpload(actorId, taskId, { filename, mime: "text/plain", size: bytes.length });
  await put(u, bytes);
  return confirmUpload(actorId, u.attachmentId);
}

describe("attachments", () => {
  beforeAll(async () => {
    await ensureBucket();
  });

  beforeEach(async () => {
    await resetDb();
    vi.mocked(emitToTask).mockClear();
  });

  describe("requestUpload", () => {
    it("non-member → NOT_FOUND", async () => {
      const { dave, task } = await setup();
      await expect(
        requestUpload(dave.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await db.attachment.count()).toBe(0);
    });

    it("size must be an integer in (0, 10 MiB]", async () => {
      const { bob, task } = await setup();
      for (const size of [LIMITS.attachmentMaxBytes + 1, 0, -1, 1.5, Number.NaN]) {
        await expect(
          requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size }),
        ).rejects.toMatchObject({ code: "VALIDATION" });
      }
      const ok = await requestUpload(bob.id, task.id, {
        filename: "a.txt",
        mime: "text/plain",
        size: LIMITS.attachmentMaxBytes,
      });
      expect(ok.attachmentId).toBeTruthy();
    });

    it("creates a PENDING row with a sanitised filename and returns the PUT headers", async () => {
      const { bob, task } = await setup();
      const r = await requestUpload(bob.id, task.id, { filename: "../../etc/pass\u0000wd\n.txt", mime: "", size: 10 });
      expect(r.uploadUrl).toMatch(/^https?:\/\//);
      expect(r.headers).toEqual({ "Content-Type": "application/octet-stream" });
      const row = await db.attachment.findUniqueOrThrow({ where: { id: r.attachmentId } });
      expect(row).toMatchObject({
        taskId: task.id,
        uploaderId: bob.id,
        filename: "passwd.txt",
        mime: "application/octet-stream",
        size: 10,
        status: "PENDING",
        messageId: null,
      });
      expect(row.storageKey).toMatch(new RegExp(`^tasks/${task.id}/[A-Za-z0-9-]+$`));
    });

    it.each([
      ["C:\\Users\\x\\report.pdf", "report.pdf"],
      ["", "file"],
      ["/", "file"],
      ["..", "file"],
      ["  \u0007  ", "file"],
      ["é ü.txt", "é ü.txt"],
    ])("sanitises filename %j → %j", async (filename, expected) => {
      const { bob, task } = await setup();
      const r = await requestUpload(bob.id, task.id, { filename, mime: "text/plain", size: 1 });
      expect((await db.attachment.findUniqueOrThrow({ where: { id: r.attachmentId } })).filename).toBe(expected);
    });

    it("caps the filename at 200 chars", async () => {
      const { bob, task } = await setup();
      const r = await requestUpload(bob.id, task.id, { filename: "x".repeat(500) + ".txt", mime: "text/plain", size: 1 });
      const row = await db.attachment.findUniqueOrThrow({ where: { id: r.attachmentId } });
      expect(row.filename.length).toBe(200);
    });
  });

  describe("confirmUpload", () => {
    it("rejects oversized object on confirm", async () => {
      const { bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "small.bin", mime: "application/octet-stream", size: 1024 });
      const row = await db.attachment.findUniqueOrThrow({ where: { id: u.attachmentId } });
      await put(u, new Uint8Array(11 * 1024 * 1024));
      expect(await headSize(`staging/${u.attachmentId}`)).toBe(11 * 1024 * 1024);

      await expect(confirmUpload(bob.id, u.attachmentId)).rejects.toMatchObject({ code: "VALIDATION" });
      expect(await db.attachment.findUnique({ where: { id: u.attachmentId } })).toBeNull();
      expect(await headSize(`staging/${u.attachmentId}`)).toBeNull();
      expect(await headSize(row.storageKey)).toBeNull();
      expect(emitToTask).not.toHaveBeenCalled();
    });

    it("missing object → VALIDATION and the row is deleted", async () => {
      const { bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      await expect(confirmUpload(bob.id, u.attachmentId)).rejects.toMatchObject({ code: "VALIDATION" });
      expect(await db.attachment.count()).toBe(0);
    });

    it("only the uploader can confirm", async () => {
      const { ann, bob, dave, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      await put(u, "hello");
      await expect(confirmUpload(ann.id, u.attachmentId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(confirmUpload(dave.id, u.attachmentId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect((await db.attachment.findUniqueOrThrow({ where: { id: u.attachmentId } })).status).toBe("PENDING");
    });

    it("happy path: records the real size, marks READY, logs activity, emits task:changed, downloads as attachment", async () => {
      const { bob, carol, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "notes v1.txt", mime: "text/plain", size: 1024 });
      await put(u, "hello");
      const dto = await confirmUpload(bob.id, u.attachmentId);
      expect(dto).toMatchObject({
        id: u.attachmentId,
        filename: "notes v1.txt",
        mime: "text/plain",
        size: 5,
        uploader: { id: bob.id, username: "bob" },
        messageId: null,
      });
      expect(dto.createdAt).toBeInstanceOf(Date);
      expect((await db.attachment.findUniqueOrThrow({ where: { id: dto.id } })).status).toBe("READY");

      const events = await db.activityEvent.findMany({ where: { taskId: task.id } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: "ATTACHMENT_ADDED", actorId: bob.id });
      expect(emitToTask).toHaveBeenCalledWith(task.id, "task:changed", { taskId: task.id });

      // Confirming twice is idempotent (no duplicate activity).
      expect((await confirmUpload(bob.id, dto.id)).size).toBe(5);
      expect(await db.activityEvent.count({ where: { taskId: task.id } })).toBe(1);

      const url = await getDownloadUrl(carol.id, dto.id);
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-disposition") ?? "").toMatch(/^attachment/);
      expect(res.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''notes%20v1.txt");
      expect(await res.text()).toBe("hello");
    });
  });

  describe("staging uploads", () => {
    it("the PUT goes to a staging key; confirm copies it to the final key and removes the staging object", async () => {
      const { bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      const row = await db.attachment.findUniqueOrThrow({ where: { id: u.attachmentId } });
      await put(u, "hello");
      expect(await headSize(`staging/${u.attachmentId}`)).toBe(5);
      expect(await headSize(row.storageKey)).toBeNull();

      await confirmUpload(bob.id, u.attachmentId);
      expect(await headSize(row.storageKey)).toBe(5);
      expect(await headSize(`staging/${u.attachmentId}`)).toBeNull();
    });

    it("a 12 MiB PUT to the old upload URL after confirm doesn't change the stored file", async () => {
      const { bob, carol, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      await put(u, "hello");
      const dto = await confirmUpload(bob.id, u.attachmentId);
      const finalKey = (await db.attachment.findUniqueOrThrow({ where: { id: dto.id } })).storageKey;

      await put(u, new Uint8Array(12 * 1024 * 1024)); // the ticket is still valid for a few minutes
      expect(await headSize(finalKey)).toBe(5);
      expect((await confirmUpload(bob.id, dto.id)).size).toBe(5);
      const res = await fetch(await getDownloadUrl(carol.id, dto.id));
      expect(await res.text()).toBe("hello");
    });

    it("a confirm that loses to a concurrent delete of the row removes the copied object", async () => {
      const { bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      const row = await db.attachment.findUniqueOrThrow({ where: { id: u.attachmentId } });
      await put(u, "hello");
      // The row is swept (or the task deleted) after the copy but before READY is written.
      const original = db.$transaction.bind(db) as (fn: unknown) => Promise<unknown>;
      const spy = vi.spyOn(db, "$transaction").mockImplementationOnce((async (fn: unknown) => {
        await db.attachment.delete({ where: { id: u.attachmentId } });
        return original(fn);
      }) as never);
      await expect(confirmUpload(bob.id, u.attachmentId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      spy.mockRestore();
      expect(await headSize(row.storageKey)).toBeNull();
    });
  });

  describe("chat drafts", () => {
    it("purpose 'chat' creates a draft: confirm doesn't log or emit, and it's hidden from listAttachments", async () => {
      const { bob, carol, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "d.txt", mime: "text/plain", size: 5, purpose: "chat" });
      expect((await db.attachment.findUniqueOrThrow({ where: { id: u.attachmentId } })).draft).toBe(true);
      await put(u, "draft");
      const dto = await confirmUpload(bob.id, u.attachmentId);
      expect(dto).toMatchObject({ id: u.attachmentId, size: 5, messageId: null });
      expect((await db.attachment.findUniqueOrThrow({ where: { id: dto.id } })).status).toBe("READY");
      expect(await db.activityEvent.count()).toBe(0);
      expect(emitToTask).not.toHaveBeenCalled();
      expect(await listAttachments(carol.id, task.id)).toEqual([]);
      expect(await listAttachments(bob.id, task.id)).toEqual([]);
    });

    it("purpose defaults to 'task' (not a draft)", async () => {
      const { bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "d.txt", mime: "text/plain", size: 5 });
      expect((await db.attachment.findUniqueOrThrow({ where: { id: u.attachmentId } })).draft).toBe(false);
      const t = await requestUpload(bob.id, task.id, { filename: "d.txt", mime: "text/plain", size: 5, purpose: "task" });
      expect((await db.attachment.findUniqueOrThrow({ where: { id: t.attachmentId } })).draft).toBe(false);
    });
  });

  describe("getDownloadUrl", () => {
    it("non-member → NOT_FOUND", async () => {
      const { bob, dave, task } = await setup();
      const dto = await upload(bob.id, task.id, "hello");
      await expect(getDownloadUrl(dave.id, dto.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(getDownloadUrl(dave.id, "missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("PENDING attachment → NOT_FOUND, even for the uploader", async () => {
      const { bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      await put(u, "hello");
      await expect(getDownloadUrl(bob.id, u.attachmentId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  describe("deleteAttachment", () => {
    it("a member who isn't the uploader or owner → FORBIDDEN; non-member → NOT_FOUND", async () => {
      const { bob, carol, dave, task } = await setup();
      const dto = await upload(bob.id, task.id, "hello");
      await expect(deleteAttachment(carol.id, dto.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(deleteAttachment(dave.id, dto.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await db.attachment.count()).toBe(1);
    });

    it("the uploader and the task owner can delete; the object is removed", async () => {
      const { ann, bob, task } = await setup();
      const a1 = await upload(bob.id, task.id, "one");
      const a2 = await upload(bob.id, task.id, "two");
      const key = (await db.attachment.findUniqueOrThrow({ where: { id: a1.id } })).storageKey;

      await deleteAttachment(bob.id, a1.id);
      await deleteAttachment(ann.id, a2.id);
      expect(await db.attachment.count()).toBe(0);
      expect(await headSize(key)).toBeNull();
      expect(emitToTask).toHaveBeenLastCalledWith(task.id, "task:changed", { taskId: task.id });
    });

    it("another member can't delete someone else's PENDING upload (NOT_FOUND)", async () => {
      const { ann, bob, task } = await setup();
      const u = await requestUpload(bob.id, task.id, { filename: "a.txt", mime: "text/plain", size: 5 });
      await expect(deleteAttachment(ann.id, u.attachmentId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await deleteAttachment(bob.id, u.attachmentId);
      expect(await db.attachment.count()).toBe(0);
    });
  });

  describe("listAttachments", () => {
    it("READY only, newest first; non-member → NOT_FOUND", async () => {
      const { bob, carol, dave, task } = await setup();
      const first = await upload(bob.id, task.id, "1", "first.txt");
      await new Promise((r) => setTimeout(r, 5));
      const second = await upload(carol.id, task.id, "22", "second.txt");
      await requestUpload(bob.id, task.id, { filename: "pending.txt", mime: "text/plain", size: 5 });

      const list = await listAttachments(bob.id, task.id);
      expect(list.map((a) => a.id)).toEqual([second.id, first.id]);
      await expect(listAttachments(dave.id, task.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  describe("routes", () => {
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const asUser = (id: string) => vi.mocked(requireUserId).mockResolvedValue(id);
    const base = "http://localhost/api/attachments";

    it("request → PUT → confirm → download (302) → delete (204)", async () => {
      const { bob, carol, task } = await setup();
      asUser(bob.id);
      const res = await requestUploadRoute(
        new Request(base, {
          method: "POST",
          body: JSON.stringify({ taskId: task.id, filename: "a.txt", mime: "text/plain", size: 5 }),
        }),
      );
      expect(res.status).toBe(201);
      const ticket = await res.json();
      expect(ticket).toMatchObject({ attachmentId: expect.any(String), uploadUrl: expect.any(String), headers: { "Content-Type": "text/plain" } });
      await put(ticket, "hello");

      const conf = await confirmRoute(new Request(`${base}/${ticket.attachmentId}/confirm`, { method: "POST" }), ctx(ticket.attachmentId));
      expect(conf.status).toBe(200);
      const dto = await conf.json();
      expect(dto).toMatchObject({ id: ticket.attachmentId, size: 5, filename: "a.txt" });
      expect(typeof dto.createdAt).toBe("string");

      asUser(carol.id);
      const dl = await downloadRoute(new Request(`${base}/${dto.id}/download`), ctx(dto.id));
      expect(dl.status).toBe(302);
      const file = await fetch(dl.headers.get("location")!);
      expect(file.headers.get("content-disposition")).toMatch(/^attachment/);
      expect((await deleteRoute(new Request(`${base}/${dto.id}`, { method: "DELETE" }), ctx(dto.id))).status).toBe(403);

      asUser(bob.id);
      const del = await deleteRoute(new Request(`${base}/${dto.id}`, { method: "DELETE" }), ctx(dto.id));
      expect(del.status).toBe(204);
    });

    it("non-member and guessed ids → 404; malformed JSON and oversize → 400", async () => {
      const { bob, dave, task } = await setup();
      const dto = await upload(bob.id, task.id, "hello");
      asUser(dave.id);
      for (const id of [dto.id, "guessed"]) {
        expect((await downloadRoute(new Request(`${base}/${id}/download`), ctx(id))).status).toBe(404);
        expect((await confirmRoute(new Request(`${base}/${id}/confirm`, { method: "POST" }), ctx(id))).status).toBe(404);
        expect((await deleteRoute(new Request(`${base}/${id}`, { method: "DELETE" }), ctx(id))).status).toBe(404);
      }
      const post = (body: string) => requestUploadRoute(new Request(base, { method: "POST", body }));
      expect((await post(JSON.stringify({ taskId: task.id, filename: "a", size: 1 }))).status).toBe(404);
      asUser(bob.id);
      expect((await post("{oops")).status).toBe(400);
      expect((await post(JSON.stringify({ taskId: task.id, filename: "a", size: "5" }))).status).toBe(400);
      expect((await post(JSON.stringify({ taskId: task.id, filename: "a", size: 5, purpose: "other" }))).status).toBe(400);
      const chat = await post(JSON.stringify({ taskId: task.id, filename: "a", size: 5, purpose: "chat" }));
      expect(chat.status).toBe(201);
      const { attachmentId } = await chat.json();
      expect((await db.attachment.findUniqueOrThrow({ where: { id: attachmentId } })).draft).toBe(true);
      expect(
        (await post(JSON.stringify({ taskId: task.id, filename: "a", size: LIMITS.attachmentMaxBytes + 1 }))).status,
      ).toBe(400);
    });
  });
});
