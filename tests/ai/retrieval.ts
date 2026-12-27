/**
 * Measures what the assistant is given to answer from, on `retrieval-set.ts`. Needs Ollama for embeddings; no chat model.
 * Usage: npx tsx --conditions=react-server tests/ai/retrieval.ts tune|held [-v]
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { indexEntity } from "@/lib/vector";
import { embeddableTextFor } from "@/services/embeddable-text";
import { retrieveContext } from "@/services/assistant-service";
import { NOTES, QUESTIONS, type Half, type Kind } from "./retrieval-set";

export async function measureRetrieval(half: Half, verbose = false) {
  const user = await prisma.user.create({ data: { email: `eval-retrieval-${randomUUID()}@test.local`, passwordHash: "eval" } });
  try {
    const keys = new Map<string, string>();
    for (const note of NOTES) {
      const row = await prisma.note.create({ data: { userId: user.id, title: note.title, content: note.content } });
      keys.set(row.id, note.key);
      await indexEntity(user.id, "note", row.id, embeddableTextFor.note(row), { pages: true });
    }
    const score = { exact: { n: 0, found: 0, first: 0 }, meaning: { n: 0, found: 0, first: 0 }, nothing: { n: 0, clean: 0, cited: 0 } };
    for (const question of QUESTIONS.filter((entry) => entry.half === half)) {
      const { citations } = await retrieveContext(user.id, question.ask);
      const got = citations.map((citation) => keys.get(citation.sourceId) ?? "?");
      const place = question.expect ? got.indexOf(question.expect) : -1;
      if (question.kind === "nothing") {
        score.nothing.n++;
        if (got.length === 0) score.nothing.clean++;
        score.nothing.cited += got.length;
      } else {
        const row = score[question.kind as Exclude<Kind, "nothing">];
        row.n++;
        if (place >= 0) row.found++;
        if (place === 0) row.first++;
      }
      if (verbose) console.log(`    ${question.kind.padEnd(8)}${question.ask} [${question.expect ?? "-"} at ${place + 1 || "none"}] ${citations.map((c, i) => `${got[i]} ${c.similarity.toFixed(2)}`).join(", ")}`);
    }
    return score;
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
}

if (process.argv[1]?.endsWith("ai/retrieval.ts")) {
  const half = process.argv[2] === "held" ? "held" : "tune";
  measureRetrieval(half, process.argv.includes("-v"))
    .then((score) => console.log(half, JSON.stringify(score)))
    .finally(() => prisma.$disconnect());
}
