import type { Server as IOServer } from "socket.io";

// The Socket.IO server is attached by server.ts (see attach.ts). Next.js route
// handlers / server actions run in the same process, so they reach it through
// globalThis. When no server is attached (unit tests, `next build`) every
// function here is a no-op.

const g = globalThis as unknown as { __followupIo?: IOServer | null };

export function setIo(io: IOServer | null): void {
  g.__followupIo = io;
}

export function getIo(): IOServer | null {
  return g.__followupIo ?? null;
}

export const taskRoom = (taskId: string) => `task:${taskId}`;
export const userRoom = (userId: string) => `user:${userId}`;

export function emitToTask(taskId: string, event: string, payload: unknown): void {
  getIo()?.to(taskRoom(taskId)).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  getIo()?.to(userRoom(userId)).emit(event, payload);
}

/** Make every socket of `userId` leave the task room immediately (used when a member is removed). */
export function removeUserFromTaskRoom(userId: string, taskId: string): void {
  getIo()?.in(userRoom(userId)).socketsLeave(taskRoom(taskId));
}
