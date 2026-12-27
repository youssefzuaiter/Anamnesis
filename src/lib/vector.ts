import "server-only";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { embedDocuments, assertValidEmbedding } from "@/lib/ollama";
import { chunkText } from "@/lib/chunking";
import { chunkPages } from "@/lib/pdf-pages";
import { questionTerms, scoreByWords } from "@/lib/keywords";
import { AppError } from "@/lib/api-response";
import { Prisma } from "@/generated/prisma/client";

export const EMBEDDABLE_SOURCE_TYPES = [
  "note",
  "task",
  "event",
  "project",
  "course",
  "goal",
] as const;

export type EmbeddableSourceType = (typeof EMBEDDABLE_SOURCE_TYPES)[number];

export type VectorSearchResult = {
  id: string;
  sourceType: EmbeddableSourceType;
  sourceId: string;
  contentChunk: string;
  /** The page of an imported PDF the chunk came from; null for anything else. */
  page: number | null;
  /** The file name of the photo in the note the chunk was read from (ROADMAP item 87); null for the note's own text and anything else. */
  photo: string | null;
  similarity: number;
};

/**
 * The sources a search may return, by type: `{ note: [ids], task: [ids] }`.
 * It narrows the query itself, before the top-k cut, as a second filter beside
 * `userId` — never instead of it.
 */
export type SourceFilter = Partial<Record<EmbeddableSourceType, string[]>>;

const MAX_SEARCH_LIMIT = 50;

const PHOTO_NAME = Prisma.sql`(SELECT a."filename" FROM "Attachment" a WHERE a."id" = "WorkspaceEmbedding"."attachmentId")`;

function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

export async function deleteEntityEmbeddings(
  userId: string,
  sourceType: EmbeddableSourceType,
  sourceId: string,
  /** Only the chunks of this photo, or with null only the entity's own text. Left out: everything. */
  attachmentId?: string | null,
): Promise<void> {
  await prisma.workspaceEmbedding.deleteMany({
    where: { userId, sourceType, sourceId, attachmentId },
  });
}

/**
 * Replaces every stored chunk for one entity. Callers pass the entity's full
 * current text; re-indexing is delete-then-insert so stale chunks from removed
 * paragraphs cannot linger in search results. A note's photos are indexed apart
 * from its text (`attachmentId`), so saving one never touches the other.
 */
export async function indexEntity(
  userId: string,
  sourceType: EmbeddableSourceType,
  sourceId: string,
  text: string,
  options: { pages?: boolean; attachmentId?: string } = {},
): Promise<number> {
  const attachmentId = options.attachmentId ?? null;
  // A note that came from a PDF knows the page of each chunk (`chunkPages`); everything else is chunked as it always was.
  const pieces = options.pages ? chunkPages(text) : chunkText(text).map((chunk) => ({ text: chunk, page: null }));
  const chunks = pieces.map((piece) => piece.text);

  if (chunks.length === 0) {
    await deleteEntityEmbeddings(userId, sourceType, sourceId, attachmentId);
    return 0;
  }

  const embeddings = await embedDocuments(chunks);

  await prisma.$transaction(async (tx) => {
    await tx.workspaceEmbedding.deleteMany({
      where: { userId, sourceType, sourceId, attachmentId },
    });

    for (const [index, chunk] of chunks.entries()) {
      await tx.$executeRaw`
        INSERT INTO "WorkspaceEmbedding"
          ("id", "userId", "sourceType", "sourceId", "contentChunk", "page", "attachmentId", "embedding")
        VALUES (
          ${randomUUID()},
          ${userId},
          ${sourceType},
          ${sourceId},
          ${chunk},
          ${pieces[index].page},
          ${attachmentId},
          ${toVectorLiteral(embeddings[index])}::vector
        )`;
    }
  });

  return chunks.length;
}

/** The filter as two parallel arrays, never SQL built from strings; null when it allows nothing, which needs no query. */
function scopeArrays(within?: SourceFilter) {
  const allowedTypes: string[] = [];
  const allowedIds: string[] = [];
  for (const [type, sourceIds] of Object.entries(within ?? {})) {
    for (const sourceId of sourceIds ?? []) {
      allowedTypes.push(type);
      allowedIds.push(sourceId);
    }
  }
  if (within && allowedIds.length === 0) return null;
  return { scoped: within !== undefined, allowedTypes, allowedIds };
}

export async function searchWorkspaceVectors(
  userId: string,
  queryEmbedding: number[],
  limit = 8,
  sourceTypes?: EmbeddableSourceType[],
  within?: SourceFilter,
): Promise<VectorSearchResult[]> {
  assertValidEmbedding(queryEmbedding);

  const scope = scopeArrays(within);
  if (!scope) return [];
  const { scoped, allowedTypes, allowedIds } = scope;

  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), MAX_SEARCH_LIMIT);
  const vector = toVectorLiteral(queryEmbedding);
  const typeFilter =
    sourceTypes && sourceTypes.length > 0 ? sourceTypes : EMBEDDABLE_SOURCE_TYPES.slice();

  try {
    return await prisma.$queryRaw<VectorSearchResult[]>`
      SELECT
        "id",
        "sourceType",
        "sourceId",
        "contentChunk",
        "page",
        ${PHOTO_NAME} AS "photo",
        1 - ("embedding" <=> ${vector}::vector) AS "similarity"
      FROM "WorkspaceEmbedding"
      WHERE "userId" = ${userId}
        AND "embedding" IS NOT NULL
        AND "sourceType" = ANY(${typeFilter}::text[])
        AND (
          ${scoped}::boolean = false
          OR ("sourceType", "sourceId") IN (
            SELECT s.t, s.i FROM unnest(${allowedTypes}::text[], ${allowedIds}::text[]) AS s(t, i)
          )
        )
      ORDER BY "embedding" <=> ${vector}::vector ASC
      LIMIT ${safeLimit}`;
  } catch (error) {
    throw new AppError(
      "VECTOR_SEARCH_FAILED",
      "Workspace vector search failed.",
      error,
    );
  }
}

/**
 * The chunks that hold the words of a question, best first (`lib/keywords.ts` decides what is enough). It reads the same rows as the
 * search by meaning, so what is locked, deleted or another account's is not there to be found. Words are counted within the scope.
 * `to_tsvector(...)` is written exactly as in the index `WorkspaceEmbedding_words_idx`, or Postgres would not use it; the marks inside
 * a code become spaces on both sides, because Postgres reads "CMP4102/3" as one word. `NOT MATERIALIZED` keeps the index in reach.
 */
export async function searchWorkspaceWords(
  userId: string,
  question: string,
  queryEmbedding: number[],
  limit = 8,
  within?: SourceFilter,
): Promise<VectorSearchResult[]> {
  assertValidEmbedding(queryEmbedding);
  const terms = questionTerms(question);
  const scope = scopeArrays(within);
  if (terms.length === 0 || !scope) return [];
  const { scoped, allowedTypes, allowedIds } = scope;
  const keys = terms.map((term) => term.word.toLowerCase());

  try {
    const rows = await prisma.$queryRaw<{ id: string; matched: string[]; counts: Record<string, number>; total: number }[]>`
      WITH mine AS NOT MATERIALIZED (
        SELECT "id", "contentChunk" FROM "WorkspaceEmbedding"
        WHERE "userId" = ${userId}
          AND "embedding" IS NOT NULL
          AND (
            ${scoped}::boolean = false
            OR ("sourceType", "sourceId") IN (
              SELECT s.t, s.i FROM unnest(${allowedTypes}::text[], ${allowedIds}::text[]) AS s(t, i)
            )
          )
      ), hits AS MATERIALIZED (
        SELECT mine."id", term.key
        FROM unnest(${keys}::text[]) AS term(key)
        JOIN mine ON to_tsvector('simple'::regconfig, translate(mine."contentChunk", '/-_.@:', '      '))
          @@ phraseto_tsquery('simple'::regconfig, translate(term.key, '/-_.@:', '      '))
      ), size AS MATERIALIZED (
        SELECT count(*)::int AS total FROM mine
      ), counts AS MATERIALIZED (
        SELECT key, count(*)::int AS found FROM hits GROUP BY key
      )
      SELECT hits."id", array_agg(hits.key) AS matched, size.total,
        (SELECT jsonb_object_agg(key, found) FROM counts) AS counts
      FROM hits CROSS JOIN size
      GROUP BY hits."id", size.total
      HAVING bool_or(hits.key IN (SELECT key FROM counts WHERE found <= greatest(3, size.total / 10)))`;
    if (rows.length === 0) return [];

    const best = scoreByWords(terms, new Map(Object.entries(rows[0].counts)), rows[0].total, rows)
      .slice(0, Math.min(Math.max(Math.trunc(limit), 1), MAX_SEARCH_LIMIT))
      .map((row) => row.id);
    const found = await prisma.$queryRaw<VectorSearchResult[]>`
      SELECT "id", "sourceType", "sourceId", "contentChunk", "page", ${PHOTO_NAME} AS "photo",
        1 - ("embedding" <=> ${toVectorLiteral(queryEmbedding)}::vector) AS "similarity"
      FROM "WorkspaceEmbedding" WHERE "userId" = ${userId} AND "id" = ANY(${best}::text[])`;
    return found.sort((a, b) => best.indexOf(a.id) - best.indexOf(b.id));
  } catch (error) {
    throw new AppError("VECTOR_SEARCH_FAILED", "Workspace word search failed.", error);
  }
}

export type SimilarEntity = {
  sourceType: EmbeddableSourceType;
  sourceId: string;
  similarity: number;
};

/**
 * Entities whose chunks sit closest to any chunk of `sourceId`, compared inside
 * pgvector.
 *
 * Deliberately not "re-embed the note and search": the vectors are already
 * stored, so this needs no model call at all — related notes keep working with
 * Ollama switched off, unlike every other semantic path in the app. A note is
 * scored by its single best-matching chunk rather than an average, so one
 * strongly related paragraph in a long note still surfaces it.
 */
export async function findSimilarEntities(
  userId: string,
  sourceType: EmbeddableSourceType,
  sourceId: string,
  limit = 5,
  targetTypes?: EmbeddableSourceType[],
): Promise<SimilarEntity[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), MAX_SEARCH_LIMIT);
  const wanted = new Set(targetTypes && targetTypes.length > 0 ? targetTypes : EMBEDDABLE_SOURCE_TYPES);

  try {
    const closest = await closestOfEachType(userId, sourceType, sourceId);
    return closest.filter((entity) => wanted.has(entity.sourceType)).slice(0, safeLimit);
  } catch (error) {
    throw new AppError(
      "VECTOR_SEARCH_FAILED",
      "Finding related items failed.",
      error,
    );
  }
}

/**
 * The closest MAX_SEARCH_LIMIT of every type, nearest first. A note's page asks twice (related items of any type, and notes to link
 * to), and each answer compares every stored chunk, a quarter of a second at 10,000 notes; `cache` makes that one comparison per page.
 * Kept per type, so that many close tasks cannot push out the notes the second question is about.
 *
 * `mine` is a materialised result of a function on purpose: read straight from the table, the note's own vectors were unpacked from
 * storage again for every comparison, a third of the time. The scale does not change a cosine.
 */
const closestOfEachType = cache(
  (userId: string, sourceType: EmbeddableSourceType, sourceId: string): Promise<SimilarEntity[]> => prisma.$queryRaw<SimilarEntity[]>`
    WITH mine AS MATERIALIZED (
      SELECT l2_normalize("embedding") AS "embedding"
      FROM "WorkspaceEmbedding"
      WHERE "userId" = ${userId} AND "sourceType" = ${sourceType} AND "sourceId" = ${sourceId} AND "embedding" IS NOT NULL
    )
    SELECT "sourceType", "sourceId", "similarity" FROM (
      SELECT *, row_number() OVER (PARTITION BY "sourceType" ORDER BY "similarity" DESC) AS "place" FROM (
        SELECT
          other."sourceType",
          other."sourceId",
          MAX(1 - (other."embedding" <=> mine."embedding")) AS "similarity"
        FROM "WorkspaceEmbedding" other
        CROSS JOIN mine
        WHERE other."userId" = ${userId}
          AND other."embedding" IS NOT NULL
          AND other."sourceType" = ANY(${EMBEDDABLE_SOURCE_TYPES.slice()}::text[])
          AND NOT (other."sourceType" = ${sourceType} AND other."sourceId" = ${sourceId})
        GROUP BY other."sourceType", other."sourceId"
      ) AS scored
    ) AS placed
    WHERE "place" <= ${MAX_SEARCH_LIMIT}
    ORDER BY "similarity" DESC`,
);
