/**
 * Times what the pages ask the database for (ROADMAP item 88), for one account made by seed.ts. Median of 7 after one unmeasured call.
 * Usage: DATABASE_URL=…/nexus_scale npx tsx --conditions=react-server tests/scale/measure.ts <email>
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import * as notes from "@/repositories/note-repository";
import * as links from "@/repositories/link-repository";
import { quickSearch } from "@/repositories/search-repository";
import { suggestLinks, findMentionsOf } from "@/services/link-suggestion-service";
import { listDuplicates } from "@/services/duplicate-service";
import { suggestTitles } from "@/services/link-title-service";
import { findSimilarEntities, searchWorkspaceVectors } from "@/lib/vector";
import { getDashboard } from "@/services/dashboard-service";

async function main() {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.argv[2] } });
  const id = user.id;
  const middle = await prisma.note.findFirstOrThrow({ where: { userId: id }, orderBy: { createdAt: "asc" }, skip: 60 });
  const [{ v }] = await prisma.$queryRaw<{ v: string }[]>`SELECT "embedding"::text AS v FROM "WorkspaceEmbedding" WHERE "userId" = ${id} AND "sourceId" = ${middle.id} LIMIT 1`;
  const vector = JSON.parse(v) as number[];
  const course = await prisma.course.findFirstOrThrow({ where: { userId: id, code: "CRS5" } });
  const inCourse = (await prisma.note.findMany({ where: { userId: id, courseId: course.id }, select: { id: true } })).map((n) => n.id);

  const jobs: [string, () => Promise<unknown>][] = [
    ["notes: first page", () => notes.listNotes(id, { take: 24 })],
    ["notes: page 400", () => notes.listNotes(id, { take: 24, skip: 24 * 399 })],
    ["notes: one tag", () => notes.listNotes(id, { take: 24, tag: "tag-7" })],
    ["notes: every tag", () => notes.listTags(id)],
    ["notes: count", () => notes.countNotes(id)],
    ["note: open", () => notes.getNote(id, middle.id)],
    ["note: backlinks", () => links.getBacklinks(id, middle.id)],
    ["note: related (vectors)", () => findSimilarEntities(id, "note", middle.id, 5)],
    ["note: suggested links", () => suggestLinks(id, middle.id)],
    ["note: mentions", () => findMentionsOf(id, middle.id)],
    ["editor: [[ titles", () => suggestTitles(id, "note 77", null)],
    ["palette: a word everywhere", () => quickSearch(id, "enzyme")],
    ["palette: found once", () => quickSearch(id, "note 77 ")],
    ["palette: not found", () => quickSearch(id, "zzqqxx")],
    ["search by meaning, 30", () => searchWorkspaceVectors(id, vector, 30)],
    ["search within a course", () => searchWorkspaceVectors(id, vector, 8, undefined, { note: inCourse })],
    ["graph", () => links.listGraph(id)],
    ["duplicates", () => listDuplicates(id)],
    ["dashboard", () => getDashboard(id)],
  ];
  const only = process.argv[3];
  for (const [name, job] of jobs) {
    if (only && !name.includes(only)) continue;
    const result = await job();
    const times: number[] = [];
    while (times.length < 7 && times.reduce((a, b) => a + b, 0) < 20_000) {
      const start = performance.now();
      await job();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const size = JSON.stringify(result ?? null).length;
    console.log(`${name.padEnd(28)} ${times[times.length >> 1].toFixed(0).padStart(6)} ms  ${(size / 1024).toFixed(0).padStart(6)} KB  ${Array.isArray(result) ? `${result.length} rows` : ""}`);
  }
  await prisma.$disconnect();
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
