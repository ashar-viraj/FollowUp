import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUserId: vi.fn() }));
vi.mock("@/server/realtime/emit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/realtime/emit")>()),
  emitToTask: vi.fn(),
}));

import { GET as getMessagesRoute, POST as postMessageRoute } from "@/app/api/tasks/[taskId]/messages/route";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { AppError } from "@/server/errors";
import { LIMITS } from "@/lib/validation";
import { emitToTask } from "@/server/realtime/emit";
import { lockTask } from "@/server/services/access";
import { listAttachments } from "@/server/services/attachments";
import { listMessages, postMessage } from "@/server/services/chat";
import { notify } from "@/server/services/notifications";
import { resetDb } from "../helpers/db";
import { makeTask, makeUser } from "../helpers/factories";

async function setup() {
  const ann = await makeUser({ username: "ann" });
  const bob = await makeUser({ username: "bob" });
  const carol = await makeUser({ username: "carol" });
  const task = await makeTask(ann.id, { memberIds: [bob.id], title: "Launch plan" });
  return { ann, bob, carol, task };
}

async function makeAttachment(
  taskId: string,
  uploaderId: string,
  o: Partial<{ status: "PENDING" | "READY"; messageId: string | null; draft: boolean }> = {},
) {
  return db.attachment.create({
    data: {
      taskId,
      uploaderId,
      storageKey: `tasks/${taskId}/${Math.random().toString(36).slice(2)}`,
      filename: "a.txt",
      mime: "text/plain",
      size: 5,
      status: o.status ?? "READY",
      messageId: o.messageId ?? null,
      draft: o.draft ?? false,
    },
  });
}

describe("chat", () => {
  beforeEach(async () => {
    await resetDb();
    vi.mocked(notify).mockClear();
    vi.mocked(emitToTask).mockClear();
  });

  describe("postMessage", () => {
    it("non-member posting → NOT_FOUND", async () => {
      const { carol, task } = await setup();
      await expect(postMessage(carol.id, task.id, { body: "hi" })).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await db.message.count()).toBe(0);
    });

    it("missing task → NOT_FOUND", async () => {
      const { ann } = await setup();
      await expect(postMessage(ann.id, "nope", { body: "hi" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("whitespace-only body → VALIDATION", async () => {
      const { ann, task } = await setup();
      await expect(postMessage(ann.id, task.id, { body: "   \n\t " })).rejects.toMatchObject({ code: "VALIDATION" });
    });

    it("4001-char body → VALIDATION, 4000 chars ok", async () => {
      const { ann, task } = await setup();
      await expect(
        postMessage(ann.id, task.id, { body: "x".repeat(LIMITS.messageMax + 1) }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      const m = await postMessage(ann.id, task.id, { body: "x".repeat(LIMITS.messageMax) });
      expect(m.body.length).toBe(LIMITS.messageMax);
    });

    it("stores a trimmed body and returns a MessageDTO; emits message:new", async () => {
      const { ann, task } = await setup();
      const m = await postMessage(ann.id, task.id, { body: "  hello  " });
      expect(m).toMatchObject({
        taskId: task.id,
        body: "hello",
        author: { id: ann.id, username: "ann", name: expect.any(String) },
        mentions: [],
        attachments: [],
      });
      expect(m.createdAt).toBeInstanceOf(Date);
      expect(emitToTask).toHaveBeenCalledWith(task.id, "message:new", m);
    });

    it("mentioning bob creates a Mention and notifies bob with MENTION", async () => {
      const { ann, bob, carol, task } = await setup();
      const m = await postMessage(ann.id, task.id, { body: "@Bob can you send the file? @carol @ann" });
      expect(m.mentions.map((u) => u.id)).toEqual([bob.id]); // carol isn't a member, ann is the author
      const rows = await db.mention.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        messageId: m.id,
        taskId: task.id,
        mentionedUserId: bob.id,
        requesterId: ann.id,
        resolvedAt: null,
      });
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith({
        userId: bob.id,
        type: "MENTION",
        taskId: task.id,
        actorId: ann.id,
        data: { messageId: m.id, excerpt: "@Bob can you send the file? @carol @ann", taskTitle: "Launch plan" },
      });
      expect(carol).toBeTruthy();
    });

    it("notification excerpt is the first 140 chars", async () => {
      const { ann, task } = await setup();
      const body = "@bob " + "y".repeat(300);
      await postMessage(ann.id, task.id, { body });
      const call = vi.mocked(notify).mock.calls[0][0];
      expect((call.data as { excerpt: string }).excerpt).toBe(body.slice(0, 140));
    });

    it("a reply by the mentioned user resolves their open mentions in that task only", async () => {
      const { ann, bob, task } = await setup();
      const other = await makeTask(ann.id, { memberIds: [bob.id] });
      await postMessage(ann.id, task.id, { body: "@bob ping" });
      await postMessage(ann.id, other.id, { body: "@bob ping elsewhere" });
      await postMessage(bob.id, task.id, { body: "on it" });
      const mentions = await db.mention.findMany({ orderBy: { createdAt: "asc" } });
      const inTask = mentions.find((x) => x.taskId === task.id)!;
      const inOther = mentions.find((x) => x.taskId === other.id)!;
      expect(inTask.resolvedAt).toBeInstanceOf(Date);
      expect(inOther.resolvedAt).toBeNull();
    });

    it("links the actor's READY attachments and allows an empty body with attachments", async () => {
      const { ann, task } = await setup();
      const a1 = await makeAttachment(task.id, ann.id);
      const a2 = await makeAttachment(task.id, ann.id);
      const m = await postMessage(ann.id, task.id, { body: "  ", attachmentIds: [a1.id, a2.id, a1.id] });
      expect(m.body).toBe("");
      expect(m.attachments.map((a) => a.id).sort()).toEqual([a1.id, a2.id].sort());
      expect(m.attachments[0]).toMatchObject({
        filename: "a.txt",
        mime: "text/plain",
        size: 5,
        messageId: m.id,
        uploader: { id: ann.id, username: "ann" },
      });
      const rows = await db.attachment.findMany({ where: { messageId: m.id } });
      expect(rows).toHaveLength(2);
    });

    it("MENTION data snapshots the task title at posting time", async () => {
      const { ann, task } = await setup();
      await postMessage(ann.id, task.id, { body: "@bob first" });
      await db.task.update({ where: { id: task.id }, data: { title: "Renamed" } });
      await postMessage(ann.id, task.id, { body: "@bob second" });
      const titles = vi.mocked(notify).mock.calls.map((c) => (c[0].data as { taskTitle: string }).taskTitle);
      expect(titles).toEqual(["Launch plan", "Renamed"]);
    });

    it("sending a chat draft publishes it: draft cleared, ATTACHMENT_ADDED logged, task:changed emitted", async () => {
      const { ann, bob, task } = await setup();
      const draft = await makeAttachment(task.id, ann.id, { draft: true });
      expect(await listAttachments(bob.id, task.id)).toEqual([]);

      const m = await postMessage(ann.id, task.id, { body: "see file", attachmentIds: [draft.id] });
      const row = await db.attachment.findUniqueOrThrow({ where: { id: draft.id } });
      expect(row).toMatchObject({ draft: false, messageId: m.id });
      const events = await db.activityEvent.findMany({ where: { taskId: task.id } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: "ATTACHMENT_ADDED",
        actorId: ann.id,
        data: { attachmentId: draft.id, filename: "a.txt", size: 5 },
      });
      expect((await listAttachments(bob.id, task.id)).map((a) => a.id)).toEqual([draft.id]);
      expect(emitToTask).toHaveBeenCalledWith(task.id, "task:changed", { taskId: task.id });
    });

    it("a failed post leaves the draft as a draft and logs nothing", async () => {
      const { ann, task } = await setup();
      const draft = await makeAttachment(task.id, ann.id, { draft: true });
      await expect(
        postMessage(ann.id, task.id, { body: "x", attachmentIds: [draft.id, "missing"] }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      expect(await db.attachment.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({ draft: true, messageId: null });
      expect(await db.activityEvent.count()).toBe(0);
    });

    it("a mention racing with removal of the mentioned member creates no open mention for a non-member", async () => {
      const { ann, bob, task } = await setup();
      let posting: Promise<unknown> | undefined;
      await db.$transaction(async (tx) => {
        await lockTask(tx, task.id); // what removeMember does first
        posting = postMessage(ann.id, task.id, { body: "@bob ping" });
        await new Promise((r) => setTimeout(r, 300));
        await tx.taskMember.deleteMany({ where: { taskId: task.id, userId: bob.id } });
      });
      await posting;
      expect(await db.mention.count({ where: { mentionedUserId: bob.id } })).toBe(0);
      expect(notify).not.toHaveBeenCalled();
    });

    it("rejects attachments that aren't the actor's own READY unlinked ones in this task (and rolls back)", async () => {
      const { ann, bob, task } = await setup();
      const other = await makeTask(ann.id);
      const bobs = await makeAttachment(task.id, bob.id);
      const pending = await makeAttachment(task.id, ann.id, { status: "PENDING" });
      const elsewhere = await makeAttachment(other.id, ann.id);
      const first = await postMessage(ann.id, task.id, { body: "first" });
      const linked = await makeAttachment(task.id, ann.id, { messageId: first.id });
      const ok = await makeAttachment(task.id, ann.id);

      for (const bad of [bobs, pending, elsewhere, linked]) {
        await expect(
          postMessage(ann.id, task.id, { body: "with file", attachmentIds: [ok.id, bad.id] }),
        ).rejects.toMatchObject({ code: "VALIDATION" });
      }
      await expect(
        postMessage(ann.id, task.id, { body: "x", attachmentIds: ["does-not-exist"] }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      expect(await db.message.count()).toBe(1);
      expect((await db.attachment.findUniqueOrThrow({ where: { id: ok.id } })).messageId).toBeNull();
      expect(emitToTask).toHaveBeenCalledTimes(1);
    });
  });

  describe("listMessages", () => {
    it("non-member → NOT_FOUND", async () => {
      const { carol, task } = await setup();
      await expect(listMessages(carol.id, task.id, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("pages from newest to oldest, each page ascending", async () => {
      const { ann, bob, task } = await setup();
      const base = Date.UTC(2026, 0, 1);
      await db.message.createMany({
        data: Array.from({ length: 120 }, (_, i) => ({
          taskId: task.id,
          authorId: i % 2 ? bob.id : ann.id,
          body: `m${i + 1}`,
          createdAt: new Date(base + i * 1000),
        })),
      });

      const p1 = await listMessages(bob.id, task.id, {});
      expect(p1.messages).toHaveLength(50);
      expect(p1.messages[0].body).toBe("m71");
      expect(p1.messages.at(-1)!.body).toBe("m120");
      expect(p1.nextCursor).toBe(p1.messages[0].id);

      const p2 = await listMessages(bob.id, task.id, { cursor: p1.nextCursor! });
      expect(p2.messages.map((m) => m.body)).toEqual(Array.from({ length: 50 }, (_, i) => `m${i + 21}`));
      expect(p2.nextCursor).toBe(p2.messages[0].id);

      const p3 = await listMessages(bob.id, task.id, { cursor: p2.nextCursor! });
      expect(p3.messages).toHaveLength(20);
      expect(p3.messages[0].body).toBe("m1");
      expect(p3.messages.at(-1)!.body).toBe("m20");
      expect(p3.nextCursor).toBeNull();
    });

    it("pages correctly when messages share a timestamp", async () => {
      const { ann, task } = await setup();
      const at = new Date();
      await db.message.createMany({
        data: Array.from({ length: 7 }, (_, i) => ({ taskId: task.id, authorId: ann.id, body: `s${i}`, createdAt: at })),
      });
      const seen: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await listMessages(ann.id, task.id, { cursor, limit: 3 });
        seen.push(...page.messages.map((m) => m.id));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      expect(new Set(seen).size).toBe(7);
    });

    it("exact multiple of the page size → last page has nextCursor null", async () => {
      const { ann, task } = await setup();
      const base = Date.UTC(2026, 0, 1);
      await db.message.createMany({
        data: Array.from({ length: 4 }, (_, i) => ({
          taskId: task.id, authorId: ann.id, body: `e${i}`, createdAt: new Date(base + i),
        })),
      });
      const p1 = await listMessages(ann.id, task.id, { limit: 2 });
      const p2 = await listMessages(ann.id, task.id, { limit: 2, cursor: p1.nextCursor! });
      expect(p2.messages.map((m) => m.body)).toEqual(["e0", "e1"]);
      expect(p2.nextCursor).toBeNull();
    });

    it("clamps limit to 100 and defaults to 50", async () => {
      const { ann, task } = await setup();
      await db.message.createMany({
        data: Array.from({ length: 130 }, (_, i) => ({ taskId: task.id, authorId: ann.id, body: `c${i}` })),
      });
      expect((await listMessages(ann.id, task.id, { limit: 500 })).messages).toHaveLength(100);
      expect((await listMessages(ann.id, task.id, {})).messages).toHaveLength(50);
    });

    it("a cursor from another task → VALIDATION", async () => {
      const { ann, task } = await setup();
      const other = await makeTask(ann.id);
      const m = await postMessage(ann.id, other.id, { body: "elsewhere" });
      await expect(listMessages(ann.id, task.id, { cursor: m.id })).rejects.toMatchObject({ code: "VALIDATION" });
    });

    it("includes mentions and attachments", async () => {
      const { ann, bob, task } = await setup();
      const a = await makeAttachment(task.id, ann.id);
      await postMessage(ann.id, task.id, { body: "@bob see file", attachmentIds: [a.id] });
      const { messages } = await listMessages(bob.id, task.id, {});
      expect(messages[0].mentions).toEqual([{ id: bob.id, username: "bob", name: bob.name }]);
      expect(messages[0].attachments.map((x) => x.id)).toEqual([a.id]);
    });
  });

  describe("messages route", () => {
    const ctx = (taskId: string) => ({ params: Promise.resolve({ taskId }) });
    const url = (taskId: string, q = "") => `http://localhost/api/tasks/${taskId}/messages${q}`;
    const asUser = (id: string | null) =>
      vi.mocked(requireUserId).mockImplementation(async () => {
        if (!id) throw new AppError("NOT_FOUND", "Not signed in");
        return id;
      });

    it("POST → 201 MessageDTO with ISO dates; GET lists it", async () => {
      const { ann, bob, task } = await setup();
      asUser(ann.id);
      const res = await postMessageRoute(
        new Request(url(task.id), { method: "POST", body: JSON.stringify({ body: "@bob hi" }) }),
        ctx(task.id),
      );
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json).toMatchObject({ body: "@bob hi", mentions: [{ id: bob.id }] });
      expect(json.createdAt).toBe(new Date(json.createdAt).toISOString());

      asUser(bob.id);
      const list = await getMessagesRoute(new Request(url(task.id)), ctx(task.id));
      expect(list.status).toBe(200);
      expect(await list.json()).toMatchObject({ messages: [{ id: json.id }], nextCursor: null });
    });

    it("guessed task id or non-member → 404 that reveals nothing; signed out → 404", async () => {
      const { ann, carol, task } = await setup();
      await postMessage(ann.id, task.id, { body: "secret" });
      asUser(carol.id);
      for (const id of [task.id, "guessed-id"]) {
        const res = await getMessagesRoute(new Request(url(id)), ctx(id));
        expect(res.status).toBe(404);
        expect(JSON.stringify(await res.json())).not.toContain("secret");
        const post = await postMessageRoute(
          new Request(url(id), { method: "POST", body: JSON.stringify({ body: "hi" }) }),
          ctx(id),
        );
        expect(post.status).toBe(404);
      }
      asUser(null);
      expect((await getMessagesRoute(new Request(url(task.id)), ctx(task.id))).status).toBe(404);
    });

    it("malformed JSON, bad body and bad cursor → 400", async () => {
      const { ann, task } = await setup();
      asUser(ann.id);
      const post = (body: string) =>
        postMessageRoute(new Request(url(task.id), { method: "POST", body }), ctx(task.id));
      expect((await post("{not json")).status).toBe(400);
      expect((await post(JSON.stringify({ body: 42 }))).status).toBe(400);
      expect((await post(JSON.stringify({ body: "   " }))).status).toBe(400);
      expect((await getMessagesRoute(new Request(url(task.id, "?cursor=nope")), ctx(task.id))).status).toBe(400);
      expect((await getMessagesRoute(new Request(url(task.id, "?limit=abc")), ctx(task.id))).status).toBe(400);
    });
  });
});
