-- Typed note properties (ROADMAP item 61). Additive only, so the previous release keeps working: it does not know the
-- table, and ignores the nullable column (a note save never reads or writes it).
ALTER TABLE "Note" ADD COLUMN "properties" JSONB;

CREATE TABLE "PropertyDefinition" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "options" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyDefinition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyDefinition_userId_name_key" ON "PropertyDefinition"("userId", "name");
CREATE INDEX "PropertyDefinition_userId_idx" ON "PropertyDefinition"("userId");

ALTER TABLE "PropertyDefinition" ADD CONSTRAINT "PropertyDefinition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
