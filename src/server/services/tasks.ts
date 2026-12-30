import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { deriveTaskStatus } from "@/lib/task-status";
import { taskInputSchema, prioritySchema, type TaskInput } from "@/lib/validation";
import { AppError, parseOrThrow } from "@/server/errors";
import { emitToTask } from "@/server/realtime/emit";
import * as storage from "@/server/storage";
import { requireMember, requireOwner } from "./access";
import { logActivity } from "./activity";
import {
  publicUserSelect,
  type PartDTO,
  type Priority,
  type PublicUser,
  type TaskDetail,
  type TaskStatus,
  type TaskSummary,
} from "./types";

// ───────────── shared helpers (also used by members.ts / parts.ts) ─────────────

/** Prisma `include` that gives everything `toPartDTO` needs. */
export const partInclude = { assignee: { select: publicUserSelect } } as const;

export function toPartDTO(p: {
  id: string;
  assignee: PublicUser;
  description: string | null;
  dueAt: Date | null;
  priority: Priority | null;
  done: boolean;
  doneAt: Date | null;
}): PartDTO {
  return {
    id: p.id,
    assignee: p.assignee,
    description: p.description,
    dueAt: p.dueAt,
    priority: p.priority,
    done: p.done,
    doneAt: p.doneAt,
  };
}

/** Bump `Task.updatedAt` so "recently updated" sorting reflects member/part changes. */
export async function touchTask(tx: Tx, taskId: string): Promise<void> {
  await tx.task.update({ where: { id: taskId }, data: { updatedAt: new Date() } });
}

const byName = (a: PublicUser, b: PublicUser) =>
  a.name.localeCompare(b.name) || a.username.localeCompare(b.username);

// ───────────── create / update / delete ─────────────

export async function createTask(actorId: string, input: TaskInput): Promise<{ id: string }> {
  const data = parseOrThrow(taskInputSchema, input);
  return db.$transaction(async (tx) => {
    const task = await tx.task.create({
      data: {
        title: data.title,
        description: data.description ?? null,
        dueAt: data.dueAt ?? null,
        priority: data.priority ?? "MEDIUM",
        ownerId: actorId,
        members: { create: { userId: actorId, role: "OWNER" } },
      },
      select: { id: true },
    });
    await logActivity(tx, { taskId: task.id, actorId, type: "TASK_CREATED", data: { title: data.title } });
    return task;
  });
}

const taskPatchSchema = taskInputSchema.partial();
const PATCH_FIELDS = ["title", "description", "dueAt", "priority"] as const;
type PatchField = (typeof PATCH_FIELDS)[number];

/** Owner only. Only keys present in `patch` are changed; an empty/unchanged patch does nothing. */
export async function updateTask(actorId: string, taskId: string, patch: Partial<TaskInput>): Promise<void> {
  const parsed = parseOrThrow(taskPatchSchema, patch);
  const changed = await db.$transaction(async (tx) => {
    await requireOwner(actorId, taskId, tx);
    const current = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      select: { title: true, description: true, dueAt: true, priority: true },
    });
    const data: Prisma.TaskUpdateInput = {};
    const fields: PatchField[] = [];
    for (const field of PATCH_FIELDS) {
      if (!(field in patch) || patch[field] === undefined) continue;
      const next = parsed[field] ?? null;
      if (sameValue(current[field], next)) continue;
      fields.push(field);
      if (field === "title") data.title = parsed.title;
      else if (field === "description") data.description = parsed.description ?? null;
      else if (field === "dueAt") data.dueAt = parsed.dueAt ?? null;
      else data.priority = parsed.priority ?? "MEDIUM";
    }
    if (fields.length === 0) return false;
    await tx.task.update({ where: { id: taskId }, data });
    await logActivity(tx, { taskId, actorId, type: "TASK_UPDATED", data: { fields } });
    return true;
  });
  if (changed) emitToTask(taskId, "task:changed", { taskId });
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

/** Owner only. Cascades to members, parts, chat, attachments rows, activity and notifications. */
export async function deleteTask(actorId: string, taskId: string): Promise<void> {
  const keys = await db.$transaction(async (tx) => {
    await requireOwner(actorId, taskId, tx);
    const files = await tx.attachment.findMany({
      where: { taskId },
      select: { id: true, storageKey: true, status: true },
    });
    await tx.task.delete({ where: { id: taskId } });
    return files.flatMap((f) => (f.status === "PENDING" ? [f.storageKey, storage.stagingKey(f.id)] : [f.storageKey]));
  });
  emitToTask(taskId, "task:removed", { taskId });

  // After commit, best effort: the rows are gone, so a failure only leaves an unreachable object.
  for (const key of keys) {
    try {
      await storage.remove(key);
    } catch (e) {
      console.error("[tasks] failed to remove object", key, e);
    }
  }
}

// ───────────── reads ─────────────

export async function getTaskDetail(actorId: string, taskId: string, now: Date = new Date()): Promise<TaskDetail> {
  const { role } = await requireMember(actorId, taskId);
  const t = await db.task.findUnique({
    where: { id: taskId },
    include: {
      owner: { select: publicUserSelect },
      members: { include: { user: { select: publicUserSelect } } },
      parts: { include: partInclude },
    },
  });
  if (!t) throw new AppError("NOT_FOUND", "Task not found");

  const members = t.members
    .map((m) => ({ ...m.user, role: m.role }))
    .sort((a, b) => (a.role === b.role ? byName(a, b) : a.role === "OWNER" ? -1 : 1));
  const parts = t.parts.map(toPartDTO).sort((a, b) => byName(a.assignee, b.assignee));
  const mine = parts.find((p) => p.assignee.id === actorId);

  return {
    id: t.id,
    title: t.title,
    description: t.description,
    priority: t.priority,
    dueAt: t.dueAt,
    status: deriveTaskStatus(parts, t.dueAt, now),
    owner: t.owner,
    partsDone: parts.filter((p) => p.done).length,
    partsTotal: parts.length,
    myPart: mine ? { id: mine.id, done: mine.done } : null,
    members,
    parts,
    viewerRole: role,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

export type TaskListFilter = {
  scope: "all" | "assigned" | "owned";
  status?: TaskStatus;
  priority?: Priority;
  sort: "due" | "priority" | "updated";
};

const taskListFilterSchema = z.object({
  scope: z.enum(["all", "assigned", "owned"]).default("all"),
  status: z.enum(["NO_PARTS", "OPEN", "DONE", "OVERDUE"]).optional(),
  priority: prioritySchema.optional(),
  sort: z.enum(["due", "priority", "updated"]).default("updated"),
});

const PRIORITY_RANK: Record<Priority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/** Tasks I'm a member of. `assigned` = I have a part; `owned` = I own it. */
export async function listMyTasks(
  actorId: string,
  f: TaskListFilter,
  now: Date = new Date(),
): Promise<TaskSummary[]> {
  const filter = parseOrThrow(taskListFilterSchema, f);
  const rows = await db.task.findMany({
    where: {
      members: { some: { userId: actorId } },
      ...(filter.scope === "owned" ? { ownerId: actorId } : {}),
      ...(filter.scope === "assigned" ? { parts: { some: { assigneeId: actorId } } } : {}),
      ...(filter.priority ? { priority: filter.priority } : {}),
    },
    include: {
      owner: { select: publicUserSelect },
      parts: { select: { id: true, assigneeId: true, done: true } },
    },
  });

  let list: TaskSummary[] = rows.map((t) => {
    const mine = t.parts.find((p) => p.assigneeId === actorId);
    return {
      id: t.id,
      title: t.title,
      priority: t.priority,
      dueAt: t.dueAt,
      status: deriveTaskStatus(t.parts, t.dueAt, now),
      owner: t.owner,
      partsDone: t.parts.filter((p) => p.done).length,
      partsTotal: t.parts.length,
      myPart: mine ? { id: mine.id, done: mine.done } : null,
      updatedAt: t.updatedAt,
    };
  });
  if (filter.status) list = list.filter((t) => t.status === filter.status);

  const byDue = (a: TaskSummary, b: TaskSummary) => {
    if (a.dueAt && b.dueAt) return a.dueAt.getTime() - b.dueAt.getTime();
    return a.dueAt ? -1 : b.dueAt ? 1 : 0; // nulls last
  };
  const byUpdated = (a: TaskSummary, b: TaskSummary) =>
    b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const cmp =
    filter.sort === "due"
      ? (a: TaskSummary, b: TaskSummary) => byDue(a, b) || byUpdated(a, b)
      : filter.sort === "priority"
        ? (a: TaskSummary, b: TaskSummary) =>
            PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byDue(a, b) || byUpdated(a, b)
        : byUpdated;
  return list.sort(cmp);
}
