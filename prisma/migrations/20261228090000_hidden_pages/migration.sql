-- The simpler menu (ROADMAP item 84). One column with a default: the previous release ignores it.
ALTER TABLE "UserProfile" ADD COLUMN "hiddenPages" TEXT[] DEFAULT ARRAY[]::TEXT[];
