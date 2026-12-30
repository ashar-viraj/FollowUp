import { db } from "@/lib/db";
import { createNotification } from "@/server/services/notifications";

const DAY_MS = 24 * 60 * 60 * 1000;
const INTERVAL_MS = 15 * 60 * 1000;

/**
 * Notify (DUE_SOON) the assignee of every part that isn't done and whose effective
 * due date (`part.dueAt ?? task.dueAt`) falls in `(now, now + 24h]`.
 * Deduplicated per part and due date, so re-running is safe. Returns notifications created.
 */
export async function runDueReminders(now: Date): Promise<number> {
  const end = new Date(now.getTime() + DAY_MS);
  const parts = await db.taskPart.findMany({
    where: {
      done: false,
      OR: [
        { dueAt: { gt: now, lte: end } },
        { dueAt: null, task: { dueAt: { gt: now, lte: end } } },
      ],
    },
    select: { id: true, taskId: true, assigneeId: true, dueAt: true, task: { select: { dueAt: true, title: true } } },
  });

  let created = 0;
  for (const p of parts) {
    const dueAt = p.dueAt ?? p.task.dueAt;
    if (!dueAt) continue;
    const iso = dueAt.toISOString();
    const id = await createNotification({
      userId: p.assigneeId,
      type: "DUE_SOON",
      taskId: p.taskId,
      actorId: null,
      data: { partId: p.id, dueAt: iso, taskTitle: p.task.title },
      dedupeKey: `due:${p.id}:${iso}`,
    });
    if (id) created++;
  }
  return created;
}

/** Run runDueReminders now and every 15 minutes. Returns a stop function. */
export function startDueReminderLoop(): () => void {
  const tick = () => {
    runDueReminders(new Date()).catch((e) => console.error("[due-reminders] failed:", e));
  };
  tick();
  const timer = setInterval(tick, INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
