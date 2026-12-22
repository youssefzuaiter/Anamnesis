-- The other views of a collection, as a JSON list; the collection's own columns stay its first view. Additive with a default: the previous release ignores it.
ALTER TABLE "Collection" ADD COLUMN "views" JSONB NOT NULL DEFAULT '[]';
