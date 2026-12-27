-- FSRS beside SM-2 (ROADMAP item 86): a card's memory and the account's choice. Additive and nullable, so the previous release keeps working.
ALTER TABLE "Flashcard" ADD COLUMN "stability" DOUBLE PRECISION, ADD COLUMN "difficulty" DOUBLE PRECISION;
ALTER TABLE "UserProfile" ADD COLUMN "cardSchedule" TEXT;
