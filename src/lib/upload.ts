// Client-side attachment upload: request a presigned URL → PUT the bytes → confirm.

import { reviveAttachment } from "@/components/chat/format";
import { LIMITS } from "@/lib/validation";
import type { AttachmentDTO } from "@/server/services/types";

export type UploadOptions = {
  /** "chat" uploads are drafts until sent with a message; default "task". */
  purpose?: "task" | "chat";
  /** Called with 0..1 while the bytes are sent. */
  onProgress?(fraction: number): void;
  /** Aborting cancels the upload and discards the pending attachment. */
  signal?: AbortSignal;
};

/** The `message` of a JSON error body (`{ error, message }`), or a generic fallback. */
export async function readErrorMessage(res: Response, fallback = "Something went wrong"): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "message" in body && typeof body.message === "string" && body.message) {
      return body.message;
    }
  } catch {
    // not JSON
  }
  return `${fallback} (${res.status})`;
}

/** Throws if the file can't be uploaded (checked before any request). */
export function checkUploadable(file: File): void {
  if (file.size === 0) throw new Error(`"${file.name}" is empty`);
  if (file.size > LIMITS.attachmentMaxBytes) throw new Error(`"${file.name}" is larger than 10 MB`);
}

function abortError(): Error {
  return new DOMException("Upload cancelled", "AbortError");
}

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

function putWithProgress(
  url: string,
  file: File,
  headers: Record<string, string>,
  opts: UploadOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload of "${file.name}" failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error(`Upload of "${file.name}" failed. Check your connection.`));
    xhr.onabort = () => reject(abortError());
    const onAbort = () => xhr.abort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    xhr.onloadend = () => opts.signal?.removeEventListener("abort", onAbort);
    xhr.send(file);
  });
}

/**
 * Upload one file to a task and return the READY attachment.
 * Errors are thrown as `Error(message)`; cancelling throws a DOMException named "AbortError".
 */
export async function uploadFile(taskId: string, file: File, opts: UploadOptions = {}): Promise<AttachmentDTO> {
  checkUploadable(file);
  if (opts.signal?.aborted) throw abortError();

  const res = await fetch("/api/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      taskId,
      filename: file.name,
      mime: file.type || "application/octet-stream",
      size: file.size,
      purpose: opts.purpose ?? "task",
    }),
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(await readErrorMessage(res, "Couldn't start the upload"));
  const ticket = (await res.json()) as { attachmentId: string; uploadUrl: string; headers: Record<string, string> };

  try {
    opts.onProgress?.(0);
    await putWithProgress(ticket.uploadUrl, file, ticket.headers ?? {}, opts);
    opts.onProgress?.(1);
    if (opts.signal?.aborted) throw abortError();

    const confirm = await fetch(`/api/attachments/${encodeURIComponent(ticket.attachmentId)}/confirm`, {
      method: "POST",
    });
    if (!confirm.ok) throw new Error(await readErrorMessage(confirm, `Couldn't finish uploading "${file.name}"`));
    return reviveAttachment(await confirm.json());
  } catch (e) {
    // Best effort: don't leave a dangling PENDING row behind.
    void fetch(`/api/attachments/${encodeURIComponent(ticket.attachmentId)}`, { method: "DELETE", keepalive: true }).catch(
      () => {},
    );
    throw e;
  }
}

/** Delete an attachment through the API; throws Error(message) on failure. */
export async function deleteAttachmentRequest(id: string): Promise<void> {
  const res = await fetch(`/api/attachments/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(await readErrorMessage(res, "Couldn't delete the file"));
}
