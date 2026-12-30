import type { TaskStatus } from "@/server/services/types";

/**
 * Derive a task's status. Pure, so the UI and services agree.
 * - DONE: at least one part and every part done (never overdue).
 * - OVERDUE: not DONE and `dueAt < now` (a task due exactly now is not overdue yet).
 * - otherwise NO_PARTS (no parts) or OPEN.
 */
export function deriveTaskStatus(parts: { done: boolean }[], dueAt: Date | null, now: Date): TaskStatus {
  if (parts.length > 0 && parts.every((p) => p.done)) return "DONE";
  if (dueAt && dueAt.getTime() < now.getTime()) return "OVERDUE";
  return parts.length === 0 ? "NO_PARTS" : "OPEN";
}
