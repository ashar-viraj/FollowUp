import { z } from "zod";
import { requireUserId } from "@/lib/session";
import { AppError, errorResponse, parseOrThrow } from "@/server/errors";
import { listMessages, postMessage } from "@/server/services/chat";

type Ctx = { params: Promise<{ taskId: string }> };

const postBodySchema = z.object({
  body: z.string(),
  attachmentIds: z.array(z.string()).optional(),
});

/** GET /api/tasks/:taskId/messages?cursor=<messageId>&limit=<n> → { messages, nextCursor } */
export async function GET(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const userId = await requireUserId();
    const { taskId } = await ctx.params;
    const sp = new URL(request.url).searchParams;
    const limitParam = sp.get("limit");
    const limit = limitParam === null ? undefined : Number(limitParam);
    if (limit !== undefined && !Number.isInteger(limit)) throw new AppError("VALIDATION", "Invalid limit");
    const page = await listMessages(userId, taskId, { cursor: sp.get("cursor") || undefined, limit });
    return Response.json(page);
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/tasks/:taskId/messages { body, attachmentIds? } → 201 MessageDTO */
export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const userId = await requireUserId();
    const { taskId } = await ctx.params;
    const input = parseOrThrow(postBodySchema, await readJson(request));
    const message = await postMessage(userId, taskId, input);
    return Response.json(message, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError("VALIDATION", "Malformed JSON body");
  }
}
