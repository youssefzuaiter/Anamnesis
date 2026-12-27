-- The first-run guide (ROADMAP item 83). Two nullable columns: the previous release ignores them.
ALTER TABLE "UserProfile" ADD COLUMN "guide" JSONB,
ADD COLUMN "sampleData" JSONB;
