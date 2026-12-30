import { requireUserId } from "@/lib/session";
import { errorResponse } from "@/server/errors";
import { getDownloadUrl } from "@/server/services/attachments";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/attachments/:id/download → 302 to a 5-minute presigned URL (Content-Disposition: attachment). */
export async function GET(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    const url = await getDownloadUrl(userId, id);
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
