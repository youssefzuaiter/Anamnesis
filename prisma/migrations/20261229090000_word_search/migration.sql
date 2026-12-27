-- Search by words for the assistant (ROADMAP item 85). An index on an expression, which schema.prisma cannot declare; a test looks for it.
-- The same expression is in searchWorkspaceWords (src/lib/vector.ts): change one, and Postgres stops using the index for the other.
CREATE INDEX "WorkspaceEmbedding_words_idx" ON "WorkspaceEmbedding"
  USING GIN (to_tsvector('simple'::regconfig, translate("contentChunk", '/-_.@:', '      ')));
