import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError, parseOrThrow } from "@/server/errors";
import { messageInclude, toMessageDTO } from "./chat";
import { publicUserSelect, type FollowUpDTO } from "./types";

const MAX_FOLLOW_UPS = 200;

const followUpInclude = {
  task: { select: { title: true } },
  message: { include: messageInclude },
  requester: { select: publicUserSelect },
  mentionedUser: { select: publicUserSelect },
} satisfies Prisma.MentionInclude;

type FollowUpRow = Prisma.MentionGetPayload<{ include: typeof followUpInclude }>;

function toFollowUpDTO(row: FollowUpRow): FollowUpDTO {
  return {
    id: row.id,
    taskId: row.taskId,
    taskTitle: row.task.title,
    message: toMessageDTO(row.message),
    requester: row.requester,
    mentioned: row.mentionedUser,
    resolvedAt: row.resolvedAt,
  };
}

const filterSchema = z.object({
  direction: z.enum(["received", "sent"]),
  status: z.enum(["open", "resolved"]),
});

export type FollowUpFilter = z.infer<typeof filterSchema>;

/** Follow-ups addressed to (received) or requested by (sent) the actor, newest first. */
export async function listFollowUps(actorId: string, f: FollowUpFilter): Promise<FollowUpDTO[]> {
  const { direction, status } = parseOrThrow(filterSchema, f);
  const rows = await db.mention.findMany({
    where: {
      ...(direction === "received" ? { mentionedUserId: actorId } : { requesterId: actorId }),
      resolvedAt: status === "open" ? null : { not: null },
      // Only tasks the actor still belongs to.
      task: { members: { some: { userId: actorId } } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_FOLLOW_UPS,
    include: followUpInclude,
  });
  return rows.map(toFollowUpDTO);
}

/**
 * Mark a follow-up answered. Only the mentioned user or the requester, and only
 * while still a member of the task; anyone else gets NOT_FOUND. Idempotent.
 */
export async function resolveFollowUp(actorId: string, mentionId: string): Promise<FollowUpDTO> {
  const where: Prisma.MentionWhereInput = {
    id: mentionId,
    OR: [{ mentionedUserId: actorId }, { requesterId: actorId }],
    task: { members: { some: { userId: actorId } } },
  };
  const found = await db.mention.findFirst({ where, select: { id: true } });
  if (!found) throw new AppError("NOT_FOUND", "Follow-up not found");
  await db.mention.updateMany({ where: { id: mentionId, resolvedAt: null }, data: { resolvedAt: new Date() } });
  const row = await db.mention.findUniqueOrThrow({ where: { id: mentionId }, include: followUpInclude });
  return toFollowUpDTO(row);
}
