// STUB — replaced in Task 9 (notifications). Signatures are final.

/** Notify assignees of parts due within the next 24h. Returns notifications created. */
export async function runDueReminders(_now: Date): Promise<number> {
  return 0;
}

/** Run runDueReminders now and every 15 minutes. Returns a stop function. */
export function startDueReminderLoop(): () => void {
  return () => {};
}
