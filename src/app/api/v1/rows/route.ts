import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { handle, parseBody, withIdempotency } from "@/lib/api-helpers";
import { createRow, listRows } from "@/lib/engine";
import { enrichRowsWithCaches } from "@/lib/links";
import { ROW_TAGS } from "@/lib/tags";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const rows = await listRows(user.userId);
    const enriched = await enrichRowsWithCaches(user.userId, rows, user);
    return NextResponse.json({ rows: enriched });
  });
}

// Input check. Every new row uses the standard pipeline, so the body has no pipeline field.
// The old `subType` and `pipelineKey` fields are dropped if a client still sends them.
const createSchema = z.object({
  identityRef: z.string().min(1).max(100),
  tags: z.array(z.enum(ROW_TAGS)).max(ROW_TAGS.length).optional(),
  /** Deprecated: if `tags` is absent, the engine turns it into a tag. */
  origin: z.enum(["support", "product"]).nullish(),
  secondaryRefs: z
    .array(z.object({ ref: z.string().min(1).max(100), url: z.string().url().max(500).optional() }))
    .max(20)
    .optional(),
  identityUrl: z.string().url().max(500).optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser({ write: true });
    return withIdempotency(user.userId, async () => {
      const input = await parseBody(req, createSchema);
      const row = await createRow(user.userId, input);
      const [enriched] = await enrichRowsWithCaches(user.userId, [row], user);
      return NextResponse.json({ row: enriched }, { status: 201 });
    });
  });
}
