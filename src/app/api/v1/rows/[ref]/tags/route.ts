import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { handle, parseBody, withIdempotency } from "@/lib/api-helpers";
import { setRowTags } from "@/lib/engine";
import { enrichRowsWithCaches } from "@/lib/links";
import { ROW_TAGS } from "@/lib/tags";

type Params = { params: Promise<{ ref: string }> };

// Input check: only the known tags are accepted, and at most one of each.
// An unknown tag gets a 400 response, so a typo is not stored as an empty set.
const bodySchema = z.object({
  tags: z.array(z.enum(ROW_TAGS)).max(ROW_TAGS.length),
});

/** Replace the tags of a row. Send an empty list to remove all tags. */
export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    // Auth: a write needs a session or a token with write access. The engine finds the row
    // only among the rows of this user, so a user cannot tag the row of another user.
    const user = await requireUser({ write: true });
    return withIdempotency(user.userId, async () => {
      const { ref } = await params;
      const body = await parseBody(req, bodySchema);
      const row = await setRowTags(user.userId, decodeURIComponent(ref), body.tags);
      const [enriched] = await enrichRowsWithCaches(user.userId, [row], user);
      return NextResponse.json({ row: enriched });
    });
  });
}
