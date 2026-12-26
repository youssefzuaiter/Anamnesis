-- Text search over notes (ROADMAP item 88). pg_trgm comes with Postgres. Both indexes are declared in schema.prisma as well.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "Note_title_trgm_idx" ON "Note" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Note_content_trgm_idx" ON "Note" USING GIN ("content" gin_trgm_ops);
