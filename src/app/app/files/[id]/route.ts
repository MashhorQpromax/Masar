import { FILE_MIME } from "@/domain/documents";
import { rowId } from "@/domain/shared/ids";
import { followScope, requireInApp } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { openFollowFile } from "@/server/follow/service";

export const dynamic = "force-dynamic";

const gone = () => new Response(null, { status: 404 });

/**
 * A file kept on a request, for a person who works that request in the app. One who sees only their
 * own requests gets a file of another's as one that does not exist. It is sent as what its own bytes
 * said it is, never cached, and every opening is recorded.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const actor = await requireInApp("follow.work");
  const fileId = rowId((await params).id);
  if (fileId == null) return gone();
  const file = await openFollowFile(await getDb(), { fileId, actor, seen: followScope(actor) });
  if (!file) return gone();
  return new Response(file.bytes as BodyInit, {
    headers: {
      "Content-Type": FILE_MIME[file.kind],
      "Content-Length": String(file.bytes.length),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
