-- The words read from a photo (ROADMAP item 87), and which photo a search chunk came from. Additive and nullable: the previous release
-- writes neither and keeps working. A chunk goes with its photo.
ALTER TABLE "Attachment" ADD COLUMN "readText" TEXT, ADD COLUMN "readAt" TIMESTAMP(3);
ALTER TABLE "WorkspaceEmbedding" ADD COLUMN "attachmentId" TEXT;
CREATE INDEX "WorkspaceEmbedding_attachmentId_idx" ON "WorkspaceEmbedding"("attachmentId");
ALTER TABLE "WorkspaceEmbedding" ADD CONSTRAINT "WorkspaceEmbedding_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
