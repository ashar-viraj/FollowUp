import { requireUserId } from "@/lib/session";
import { errorResponse } from "@/server/errors";
import { deleteAttachment } from "@/server/services/attachments";

type Ctx = { params: Promise<{ id: string }> };

/** DELETE /api/attachments/:id → 204 (uploader or task owner). */
export async function DELETE(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    await deleteAttachment(userId, id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
