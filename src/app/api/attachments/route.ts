import { z } from "zod";
import { requireUserId } from "@/lib/session";
import { AppError, errorResponse, parseOrThrow } from "@/server/errors";
import { requestUpload } from "@/server/services/attachments";

const bodySchema = z.object({
  taskId: z.string().min(1),
  filename: z.string(),
  mime: z.string().optional(),
  size: z.number(),
  purpose: z.enum(["task", "chat"]).optional(),
});

/**
 * POST /api/attachments { taskId, filename, mime?, size, purpose?: "task" | "chat" }
 * → 201 { attachmentId, uploadUrl, headers: { "Content-Type" } }.
 * Then PUT the file to uploadUrl with exactly those headers and POST /api/attachments/:id/confirm.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const userId = await requireUserId();
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      throw new AppError("VALIDATION", "Malformed JSON body");
    }
    const { taskId, ...file } = parseOrThrow(bodySchema, json);
    return Response.json(await requestUpload(userId, taskId, file), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
