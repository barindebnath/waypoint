-- Single flow + optional tags (spec-v2 §14, 2026-12-18).
-- New rows use the `standard` pipeline and have no origin. Rows that exist keep their pipeline.
-- The `standard` pipeline definition seeds from src/lib/pipelines.ts on first read, so no row is inserted here.
ALTER TABLE "ticket_row" ALTER COLUMN "origin" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_row" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Each existing row gets the tag of its origin: Product becomes Feature, Support becomes Support.
UPDATE "ticket_row" SET "tags" = CASE "origin"
  WHEN 'product' THEN '["feature"]'::jsonb
  WHEN 'support' THEN '["support"]'::jsonb
  ELSE '[]'::jsonb
END;
