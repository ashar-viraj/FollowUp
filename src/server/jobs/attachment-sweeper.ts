import { db } from "@/lib/db";
import * as storage from "@/server/storage";

const HOUR_MS = 60 * 60 * 1000;
/** Uploads never confirmed within this time are abandoned (the PUT URL lives 5 minutes). */
const PENDING_TTL_MS = HOUR_MS;
/** Chat composer uploads never sent with a message within this time are abandoned. */
const DRAFT_TTL_MS = 24 * HOUR_MS;
/** Staged bytes are copied away on confirm; anything older is leftover (e.g. a re-PUT to an old ticket). */
const STAGING_TTL_MS = HOUR_MS;
const INTERVAL_MS = HOUR_MS;

/** Delete an object, logging (not throwing) failures, so one bad key doesn't stop the sweep. */
async function removeQuietly(key: string): Promise<boolean> {
  try {
    await storage.remove(key);
    return true;
  } catch (e) {
    console.error("[attachment-sweeper] failed to remove object", key, e);
    return false;
  }
}

/**
 * Clean up abandoned uploads:
 * - PENDING rows older than 1 h, with their staging (and any half-copied final) object;
 * - chat drafts never sent (READY, `draft`, no message) older than 24 h, with their object;
 * - `staging/` objects older than 1 h.
 * Each row is deleted conditionally, so a confirm or a send that wins the race keeps its file.
 */
export async function sweepAttachments(
  now: Date,
): Promise<{ pendingDeleted: number; draftsDeleted: number; stagingDeleted: number }> {
  const pending = await db.attachment.findMany({
    where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - PENDING_TTL_MS) } },
    select: { id: true, storageKey: true },
  });
  let pendingDeleted = 0;
  for (const a of pending) {
    const r = await db.attachment.deleteMany({ where: { id: a.id, status: "PENDING" } });
    if (r.count === 0) continue;
    pendingDeleted++;
    await removeQuietly(storage.stagingKey(a.id));
    await removeQuietly(a.storageKey);
  }

  const drafts = await db.attachment.findMany({
    where: {
      status: "READY",
      draft: true,
      messageId: null,
      createdAt: { lt: new Date(now.getTime() - DRAFT_TTL_MS) },
    },
    select: { id: true, storageKey: true },
  });
  let draftsDeleted = 0;
  for (const a of drafts) {
    const r = await db.attachment.deleteMany({ where: { id: a.id, draft: true, messageId: null } });
    if (r.count === 0) continue;
    draftsDeleted++;
    await removeQuietly(a.storageKey);
  }

  let stagingDeleted = 0;
  const staged = await storage.listKeys(storage.STAGING_PREFIX, new Date(now.getTime() - STAGING_TTL_MS));
  for (const key of staged) {
    if (await removeQuietly(key)) stagingDeleted++;
  }

  return { pendingDeleted, draftsDeleted, stagingDeleted };
}

/** Run sweepAttachments now and every hour. Errors are logged, never thrown. Returns a stop function. */
export function startAttachmentSweeper(): () => void {
  const tick = () => {
    sweepAttachments(new Date()).catch((e) => console.error("[attachment-sweeper] failed:", e));
  };
  tick();
  const timer = setInterval(tick, INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
