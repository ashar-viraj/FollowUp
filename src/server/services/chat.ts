import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseMentions } from "@/lib/mentions";
import { LIMITS } from "@/lib/validation";
import { AppError, parseOrThrow } from "@/server/errors";
import { emitToTask } from "@/server/realtime/emit";
import { lockTask, requireMember } from "./access";
import { logActivity } from "./activity";
import { notify } from "./notifications";
import { publicUserSelect, type AttachmentDTO, type MessageDTO } from "./types";

const MAX_PAGE_SIZE = 100;
const EXCERPT_LENGTH = 140;

/** Prisma `include` that loads everything `toMessageDTO` needs. */
export const messageInclude = {
  author: { select: publicUserSelect },
  mentions: {
    select: { mentionedUser: { select: publicUserSelect } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
  attachments: {
    where: { status: "READY" },
    include: { uploader: { select: publicUserSelect } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.MessageInclude;

export type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

export function toAttachmentDTO(a: {
  id: string;
  filename: string;
  mime: string;
  size: number;
  createdAt: Date;
  messageId: string | null;
  uploader: { id: string; username: string; name: string };
}): AttachmentDTO {
  return {
    id: a.id,
    filename: a.filename,
    mime: a.mime,
    size: a.size,
    uploader: { id: a.uploader.id, username: a.uploader.username, name: a.uploader.name },
    createdAt: a.createdAt,
    messageId: a.messageId,
  };
}

export function toMessageDTO(row: MessageRow): MessageDTO {
  return {
    id: row.id,
    taskId: row.taskId,
    author: row.author,
    body: row.body,
    createdAt: row.createdAt,
    mentions: row.mentions.map((m) => m.mentionedUser),
    attachments: row.attachments.map(toAttachmentDTO),
  };
}

const postInputSchema = z
  .object({
    body: z.string().trim().max(LIMITS.messageMax, `Message must be at most ${LIMITS.messageMax} characters`),
    attachmentIds: z.array(z.string().min(1)).max(20).optional(),
  })
  .refine((v) => v.body.length > 0 || (v.attachmentIds?.length ?? 0) > 0, {
    message: "Message can't be empty",
    path: ["body"],
  });

export type PostMessageInput = { body: string; attachmentIds?: string[] };

export async function postMessage(
  actorId: string,
  taskId: string,
  input: PostMessageInput,
): Promise<MessageDTO> {
  const { messageId, mentionedIds, taskTitle, publishedDrafts } = await db.$transaction(async (tx) => {
    // Serialise with removeMember so mentions are only created for current members.
    await lockTask(tx, taskId);
    await requireMember(actorId, taskId, tx);
    const { body, attachmentIds } = parseOrThrow(postInputSchema, input);
    const ids = [...new Set(attachmentIds ?? [])];
    const task = await tx.task.findUniqueOrThrow({ where: { id: taskId }, select: { title: true } });

    const members = await tx.taskMember.findMany({
      where: { taskId },
      select: { user: { select: { id: true, username: true } } },
    });
    const mentionedIds = parseMentions(
      body,
      members.map((m) => m.user),
      actorId,
    );

    // Replying in the task answers every open follow-up addressed to the author here.
    await tx.mention.updateMany({
      where: { taskId, mentionedUserId: actorId, resolvedAt: null },
      data: { resolvedAt: new Date() },
    });

    const message = await tx.message.create({
      data: {
        taskId,
        authorId: actorId,
        body,
        mentions: {
          create: mentionedIds.map((mentionedUserId) => ({ taskId, mentionedUserId, requesterId: actorId })),
        },
      },
      select: { id: true },
    });

    let publishedDrafts = 0;
    if (ids.length > 0) {
      const linkable = { id: { in: ids }, taskId, uploaderId: actorId, status: "READY", messageId: null } as const;
      const files = await tx.attachment.findMany({
        where: linkable,
        select: { id: true, filename: true, size: true, draft: true },
      });
      const linked = await tx.attachment.updateMany({
        where: linkable,
        data: { messageId: message.id, draft: false },
      });
      if (files.length !== ids.length || linked.count !== ids.length) {
        throw new AppError("VALIDATION", "One or more attachments can't be added to this message");
      }
      // A chat draft becomes a task file now (task uploads were logged on confirm).
      for (const f of files.filter((x) => x.draft)) {
        await logActivity(tx, {
          taskId,
          actorId,
          type: "ATTACHMENT_ADDED",
          data: { attachmentId: f.id, filename: f.filename, size: f.size },
        });
        publishedDrafts++;
      }
    }

    return { messageId: message.id, mentionedIds, taskTitle: task.title, publishedDrafts };
  });

  // Loaded after commit: nested includes inside an interactive transaction make the
  // pg adapter issue overlapping queries on the one transaction connection.
  const dto = toMessageDTO(await db.message.findUniqueOrThrow({ where: { id: messageId }, include: messageInclude }));

  emitToTask(taskId, "message:new", dto);
  if (publishedDrafts > 0) emitToTask(taskId, "task:changed", { taskId }); // files + activity changed
  const excerpt = dto.body.slice(0, EXCERPT_LENGTH);
  for (const userId of mentionedIds) {
    try {
      // taskTitle is a snapshot: the notification must not reveal later renames.
      await notify({ userId, type: "MENTION", taskId, actorId, data: { messageId: dto.id, excerpt, taskTitle } });
    } catch (e) {
      // The message is already committed; a failed notification must not fail the post.
      console.error("[chat] notify failed:", e);
    }
  }
  return dto;
}

export async function listMessages(
  actorId: string,
  taskId: string,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<{ messages: MessageDTO[]; nextCursor: string | null }> {
  await requireMember(actorId, taskId);
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? LIMITS.messagesPageSize) || 1, 1), MAX_PAGE_SIZE);

  let where: Prisma.MessageWhereInput = { taskId };
  if (opts.cursor) {
    const c = await db.message.findUnique({
      where: { id: opts.cursor },
      select: { taskId: true, createdAt: true, id: true },
    });
    if (!c || c.taskId !== taskId) throw new AppError("VALIDATION", "Invalid cursor");
    // Strictly older than the cursor in (createdAt, id) order.
    where = {
      taskId,
      OR: [{ createdAt: { lt: c.createdAt } }, { createdAt: c.createdAt, id: { lt: c.id } }],
    };
  }

  const rows = await db.message.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    include: messageInclude,
  });
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return {
    messages: page.map(toMessageDTO),
    nextCursor: hasMore && page.length > 0 ? page[0].id : null,
  };
}
