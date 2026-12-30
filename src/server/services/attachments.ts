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
  // eslint-disable-next-line no-control-regex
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
});

export type UploadRequest = { filename: string; mime?: string; size: number };
export type UploadTicket = { attachmentId: string; uploadUrl: string; headers: { "Content-Type": string } };

/**
 * Start an upload: creates a PENDING attachment and returns a presigned PUT URL.
 * The client must PUT with exactly the returned headers, then call `confirmUpload`.
 */
export async function requestUpload(actorId: string, taskId: string, f: UploadRequest): Promise<UploadTicket> {
  await requireMember(actorId, taskId);
  const input = parseOrThrow(requestSchema, f);
  const filename = sanitizeFilename(input.filename);
  const mime = sanitizeMime(input.mime);
  const storageKey = `tasks/${taskId}/${randomUUID()}`;

  const row = await db.attachment.create({
    data: { taskId, uploaderId: actorId, storageKey, filename, mime, size: input.size, status: "PENDING" },
    select: { id: true },
  });
  const uploadUrl = await storage.presignPut(storageKey, mime, input.size);
  return { attachmentId: row.id, uploadUrl, headers: { "Content-Type": mime } };
}

/** The attachment if the actor is a member of its task, else NOT_FOUND. Returns the actor's role too. */
async function loadForMember(actorId: string, attachmentId: string) {
  const a = await db.attachment.findUnique({ where: { id: attachmentId }, include: withUploader });
  if (!a) throw new AppError("NOT_FOUND", "Attachment not found");
  const { role } = await requireMember(actorId, a.taskId); // NOT_FOUND for non-members
  return { a, role };
}

/**
 * Finish an upload (uploader only). Checks the real object size: a missing or
 * oversized object is deleted along with the row, and VALIDATION is thrown.
 */
export async function confirmUpload(actorId: string, attachmentId: string): Promise<AttachmentDTO> {
  const { a } = await loadForMember(actorId, attachmentId);
  if (a.uploaderId !== actorId) throw new AppError("NOT_FOUND", "Attachment not found");
  if (a.status === "READY") return toAttachmentDTO(a);

  const size = await storage.headSize(a.storageKey);
  if (size === null || size > LIMITS.attachmentMaxBytes) {
    await storage.remove(a.storageKey);
    await db.attachment.deleteMany({ where: { id: a.id, status: "PENDING" } });
    throw new AppError(
      "VALIDATION",
      size === null ? "The upload didn't arrive. Please try again." : "File is larger than 10 MB",
    );
  }

  const confirmed = await db.$transaction(async (tx) => {
    const r = await tx.attachment.updateMany({
      where: { id: a.id, status: "PENDING" },
      data: { status: "READY", size },
    });
    if (r.count === 0) return false; // a concurrent confirm got there first
    await logActivity(tx, {
      taskId: a.taskId,
      actorId,
      type: "ATTACHMENT_ADDED",
      data: { attachmentId: a.id, filename: a.filename, size },
    });
    return true;
  });

  const row = await db.attachment.findUnique({ where: { id: a.id }, include: withUploader });
  if (!row) throw new AppError("NOT_FOUND", "Attachment not found");
  if (confirmed) emitToTask(a.taskId, "task:changed", { taskId: a.taskId });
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
  try {
    await storage.remove(a.storageKey);
  } catch (e) {
    // The row is gone, so the object is unreachable; log and move on.
    console.error("[attachments] failed to remove object", a.storageKey, e);
  }
  if (a.status === "READY") emitToTask(a.taskId, "task:changed", { taskId: a.taskId });
}

/** READY attachments of a task, newest first. */
export async function listAttachments(actorId: string, taskId: string): Promise<AttachmentDTO[]> {
  await requireMember(actorId, taskId);
  const rows = await db.attachment.findMany({
    where: { taskId, status: "READY" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: withUploader,
  });
  return rows.map(toAttachmentDTO);
}
