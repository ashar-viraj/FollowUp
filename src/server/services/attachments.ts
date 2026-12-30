import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { LIMITS } from "@/lib/validation";
import { AppError, parseOrThrow } from "@/server/errors";
import { emitToTask } from "@/server/realtime/emit";
import * as storage from "@/server/storage";
import { requireMember } from "./access";
import { logActivity } from "./activity";
import { toAttachmentDTO } from "./chat";
import { publicUserSelect, type AttachmentDTO } from "./types";

const FILENAME_MAX = 200;
const MIME_MAX = 255;
const DEFAULT_MIME = "application/octet-stream";
const MIME_RE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;

const withUploader = { uploader: { select: publicUserSelect } } as const;

/** Basename only, no control characters, at most 200 chars; falls back to "file". */
export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? "";
   
  const clean = base.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, FILENAME_MAX).trim();
  return clean === "" || clean === "." || clean === ".." ? "file" : clean;
}

/** A plain `type/subtype` (lowercased), or application/octet-stream for anything else. */
function sanitizeMime(raw: string | undefined): string {
  const m = (raw ?? "").trim().toLowerCase();
  return m.length <= MIME_MAX && MIME_RE.test(m) ? m : DEFAULT_MIME;
}

const requestSchema = z.object({
  filename: z.string().max(4096),
  mime: z.string().optional(),
  size: z
    .number()
    .int("Size must be a whole number of bytes")
    .positive("File is empty")
    .max(LIMITS.attachmentMaxBytes, "File is larger than 10 MB"),
  purpose: z.enum(["task", "chat"]).optional(),
});

/**
 * `purpose: "chat"` marks a chat composer upload as a draft: it stays out of the task's
 * files (and the activity log) until a message is sent with it.
 */
export type UploadRequest = { filename: string; mime?: string; size: number; purpose?: "task" | "chat" };
export type UploadTicket = { attachmentId: string; uploadUrl: string; headers: { "Content-Type": string } };

/**
 * Start an upload: creates a PENDING attachment and returns a presigned PUT URL for its
 * staging key (`staging/<attachmentId>`). The client must PUT with exactly the returned
 * headers, then call `confirmUpload`, which copies the bytes to the final key. Writes to
 * the URL after confirm only touch the staging area, never the confirmed file.
 */
export async function requestUpload(actorId: string, taskId: string, f: UploadRequest): Promise<UploadTicket> {
  await requireMember(actorId, taskId);
  const input = parseOrThrow(requestSchema, f);
  const filename = sanitizeFilename(input.filename);
  const mime = sanitizeMime(input.mime);
  const storageKey = `tasks/${taskId}/${randomUUID()}`;

  const row = await db.attachment.create({
    data: {
      taskId,
      uploaderId: actorId,
      storageKey,
      filename,
      mime,
      size: input.size,
      status: "PENDING",
      draft: input.purpose === "chat",
    },
    select: { id: true },
  });
  const uploadUrl = await storage.presignPut(storage.stagingKey(row.id), mime, input.size);
  return { attachmentId: row.id, uploadUrl, headers: { "Content-Type": mime } };
}

/** The attachment if the actor is a member of its task, else NOT_FOUND. Returns the actor's role too. */
async function loadForMember(actorId: string, attachmentId: string) {
  const a = await db.attachment.findUnique({ where: { id: attachmentId }, include: withUploader });
  if (!a) throw new AppError("NOT_FOUND", "Attachment not found");
  const { role } = await requireMember(actorId, a.taskId); // NOT_FOUND for non-members
  return { a, role };
}

/** Delete an object, logging (not throwing) failures. */
async function removeQuietly(key: string): Promise<void> {
  try {
    await storage.remove(key);
  } catch (e) {
    console.error("[attachments] failed to remove object", key, e);
  }
}

type ConfirmOutcome =
  | { kind: "confirmed" }
  | { kind: "already" } // a concurrent confirm finished first
  | { kind: "gone" } // the row was deleted meanwhile
  | { kind: "rejected"; size: number | null };

/**
 * Finish an upload (uploader only). Checks the real size of the staged object: a missing
 * or oversized one is deleted along with the row, and VALIDATION is thrown. Otherwise the
 * staged bytes are copied to the attachment's final key and the row becomes READY.
 * Chat drafts don't log ATTACHMENT_ADDED or emit `task:changed` here; that happens when
 * the message is sent (see `postMessage`).
 */
export async function confirmUpload(actorId: string, attachmentId: string): Promise<AttachmentDTO> {
  const { a } = await loadForMember(actorId, attachmentId);
  if (a.uploaderId !== actorId) throw new AppError("NOT_FOUND", "Attachment not found");
  if (a.status === "READY") return toAttachmentDTO(a);

  const staging = storage.stagingKey(a.id);
  const max = LIMITS.attachmentMaxBytes;
  // The row stays locked while the bytes are checked and copied, so concurrent confirms
  // and deletes of this attachment (or its task) wait for us instead of interleaving.
  const outcome = await db.$transaction(
    async (tx): Promise<ConfirmOutcome> => {
      const locked = await tx.$queryRaw<{ status: string }[]>`
        SELECT "status" FROM "Attachment" WHERE "id" = ${a.id} FOR UPDATE`;
      if (locked.length === 0) return { kind: "gone" };
      if (locked[0].status === "READY") return { kind: "already" };

      const staged = await storage.headSize(staging);
      if (staged === null || staged > max || !(await storage.copyObject(staging, a.storageKey))) {
        await tx.attachment.delete({ where: { id: a.id } });
        return { kind: "rejected", size: staged };
      }
      // The final key can't be written by the client; its size is authoritative (the
      // staged object may have been replaced between the HEAD and the copy).
      const size = await storage.headSize(a.storageKey);
      if (size === null || size > max) {
        await tx.attachment.delete({ where: { id: a.id } });
        return { kind: "rejected", size };
      }
      await tx.attachment.update({ where: { id: a.id }, data: { status: "READY", size } });
      if (!a.draft) {
        await logActivity(tx, {
          taskId: a.taskId,
          actorId,
          type: "ATTACHMENT_ADDED",
          data: { attachmentId: a.id, filename: a.filename, size },
        });
      }
      return { kind: "confirmed" };
    },
    { timeout: 30_000 },
  );

  if (outcome.kind === "rejected" || outcome.kind === "gone") {
    await removeQuietly(staging);
    await removeQuietly(a.storageKey);
    if (outcome.kind === "gone") throw new AppError("NOT_FOUND", "Attachment not found");
    throw new AppError(
      "VALIDATION",
      outcome.size === null ? "The upload didn't arrive. Please try again." : "File is larger than 10 MB",
    );
  }
  if (outcome.kind === "confirmed") await removeQuietly(staging);

  const row = await db.attachment.findUnique({ where: { id: a.id }, include: withUploader });
  if (!row) throw new AppError("NOT_FOUND", "Attachment not found");
  if (outcome.kind === "confirmed" && !a.draft) emitToTask(a.taskId, "task:changed", { taskId: a.taskId });
  return toAttachmentDTO(row);
}

/** Short-lived presigned download URL (members only; PENDING uploads are invisible). */
export async function getDownloadUrl(actorId: string, attachmentId: string): Promise<string> {
  const { a } = await loadForMember(actorId, attachmentId);
  if (a.status !== "READY") throw new AppError("NOT_FOUND", "Attachment not found");
  return storage.presignGet(a.storageKey, a.filename);
}

/** Delete an attachment: the uploader or the task owner. */
export async function deleteAttachment(actorId: string, attachmentId: string): Promise<void> {
  const { a, role } = await loadForMember(actorId, attachmentId);
  const isUploader = a.uploaderId === actorId;
  if (!isUploader) {
    if (a.status !== "READY") throw new AppError("NOT_FOUND", "Attachment not found");
    if (role !== "OWNER") throw new AppError("FORBIDDEN", "Only the uploader or the task owner can delete this file");
  }
  await db.attachment.deleteMany({ where: { id: a.id } });
  // The row is gone, so the objects are unreachable; failures are logged, not thrown.
  await removeQuietly(a.storageKey);
  if (a.status === "PENDING") await removeQuietly(storage.stagingKey(a.id));
  if (a.status === "READY" && !a.draft) emitToTask(a.taskId, "task:changed", { taskId: a.taskId });
}

/** READY attachments of a task, newest first. Unsent chat drafts are excluded. */
export async function listAttachments(actorId: string, taskId: string): Promise<AttachmentDTO[]> {
  await requireMember(actorId, taskId);
  const rows = await db.attachment.findMany({
    where: { taskId, status: "READY", draft: false },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: withUploader,
  });
  return rows.map(toAttachmentDTO);
}
