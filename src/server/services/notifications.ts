// STUB — replaced in Task 9 (notifications). Signature is final.
import type { NotificationType } from "./types";

export type NotifyInput = {
  userId: string;
  type: NotificationType;
  taskId?: string | null;
  actorId?: string | null;
  data?: Record<string, unknown>;
  dedupeKey?: string;
};

/** Create an in-app notification (skipped if dedupeKey already exists) and push it live. */
export async function notify(_input: NotifyInput): Promise<void> {}
