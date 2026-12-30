import { requireUserId } from "@/lib/session";
import { errorResponse } from "@/server/errors";
import { confirmUpload } from "@/server/services/attachments";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/attachments/:id/confirm → AttachmentDTO */
export async function POST(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    return Response.json(await confirmUpload(userId, id));
  } catch (e) {
    return errorResponse(e);
  }
}
