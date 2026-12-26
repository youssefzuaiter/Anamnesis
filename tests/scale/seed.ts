/**
 * A big account for measuring (ROADMAP item 88). Not run by CI. Refuses any database whose name does not end in `_scale`.
 * Usage: DATABASE_URL=…/nexus_scale npx tsx tests/scale/seed.ts <email> <notes> [password file]
 * Texts and vectors are made up by the database from a fixed seed: 40 topics, notes of one topic close together.
 */
import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Client } from "pg";
import { hashPassword } from "@/lib/password";

const url = process.env.DATABASE_URL ?? "";
if (!new URL(url).pathname.endsWith("_scale")) throw new Error("Only a database whose name ends in _scale.");
const [email, count, passwordFile] = process.argv.slice(2);
const notes = Number(count);
if (!email?.endsWith("@test.local") || !(notes > 0)) throw new Error("Usage: seed.ts <name@test.local> <notes> [password file]");

const WORDS = "cell membrane energy theorem proof matrix vector gradient model network history empire treaty market price demand signal filter wave quantum particle force protein enzyme reaction acid base language grammar verb poem novel climate river soil forest city design method sample test result error table figure reason example rule limit value theory system process change growth structure function pattern measure compare explain because therefore however during between".split(" ");

async function main() {
  const db = new Client({ connectionString: url });
  await db.connect();
  await db.query(`DELETE FROM "User" WHERE "email" = $1`, [email]);
  const user = randomUUID();
  const password = randomBytes(12).toString("base64url");
  await db.query(`INSERT INTO "User" ("id","email","name","passwordHash","updatedAt") VALUES ($1,$2,'Scale',$3,now())`, [user, email, await hashPassword(password)]);
  if (passwordFile) writeFileSync(passwordFile, password, { mode: 0o600 });
  await db.query(`SELECT setseed(0.42)`);
  await db.query(`CREATE TEMP TABLE w AS SELECT ord - 1 AS n, word FROM unnest($1::text[]) WITH ORDINALITY AS t(word, ord)`, [WORDS]);
  await db.query(`INSERT INTO "Course" ("id","userId","code","title","term","updatedAt")
    SELECT gen_random_uuid(), $1, 'CRS'||g, 'Course '||g, 'Fall 2026', now() FROM generate_series(1, 40) g`, [user]);
  await db.query(`CREATE TEMP TABLE c AS SELECT "id", row_number() OVER (ORDER BY "code") - 1 AS topic FROM "Course" WHERE "userId" = $1`, [user]);
  // About 1,800 characters each, in paragraphs, with a link to an earlier note and the plain title of another.
  await db.query(`CREATE TEMP TABLE n AS SELECT g, gen_random_uuid()::text AS id, g % 40 AS topic FROM generate_series(1, $1::int) g`, [notes]);
  await db.query(`INSERT INTO "Note" ("id","userId","courseId","title","content","tags","isFavorite","createdAt","updatedAt")
    SELECT n.id, $1, CASE WHEN n.g % 3 = 0 THEN c."id" END, 'Topic '||n.topic||' note '||n.g,
      '# Topic '||n.topic||E'\\n\\n'||t.body||E'\\n\\nSee [[Topic '||(greatest(n.g - 40, 1) % 40)||' note '||greatest(n.g - 40, 1)||']] and Topic '||((n.g * 7 % $2::int + 1) % 40)||' note '||(n.g * 7 % $2::int + 1)||'.',
      ARRAY['topic-'||n.topic, 'tag-'||(n.g % 200)], n.g % 50 = 0, now() - (($2::int - n.g) * interval '20 minutes') - interval '1 day', now() - (($2::int - n.g) * interval '20 minutes')
    FROM n JOIN c ON c.topic = n.topic
    CROSS JOIN LATERAL (SELECT string_agg(CASE WHEN i % 60 = 0 THEN E'.\\n\\n' ELSE ' ' END || w.word, '' ORDER BY i) AS body
      FROM generate_series(1, 260) i JOIN w ON w.n = abs(hashint4(n.g * 1000 + i)) % (SELECT count(*) FROM w)) t`, [user, notes]);
  await db.query(`INSERT INTO "EntityLink" ("id","userId","sourceType","sourceId","targetType","targetId")
    SELECT gen_random_uuid(), $1, 'note', a.id, 'note', b.id FROM n a JOIN n b ON b.g = a.g - 40`, [user]);
  await db.query(`CREATE TEMP TABLE centre AS SELECT t AS topic, i, random() - 0.5 AS v FROM generate_series(0, 39) t, generate_series(1, 768) i`);
  for (let from = 1; from <= notes; from += 1000) {
    await db.query(`INSERT INTO "WorkspaceEmbedding" ("id","userId","sourceType","sourceId","contentChunk","embedding")
      SELECT gen_random_uuid(), $1, 'note', n.id, 'chunk '||k, (SELECT array_agg(v + (random() - 0.5) * 1.2 + 0 * k ORDER BY i) FROM centre WHERE centre.topic = n.topic)::vector
      FROM n, generate_series(1, 3) k WHERE n.g BETWEEN $2 AND $3`, [user, from, from + 999]);
  }
  const some = Math.ceil(notes / 5);
  await db.query(`INSERT INTO "Task" ("id","userId","title","status","dueDate","updatedAt")
    SELECT gen_random_uuid(), $1, 'Task '||g, CASE WHEN g % 10 = 0 THEN 'todo' ELSE 'done' END, now() + ((g % 60) - 50) * interval '1 day', now() FROM generate_series(1, $2::int) g`, [user, some]);
  await db.query(`INSERT INTO "Event" ("id","userId","title","startTime","endTime","updatedAt")
    SELECT gen_random_uuid(), $1, 'Event '||g, now() + (g - $2::int / 2) * interval '8 hours', now() + (g - $2::int / 2) * interval '8 hours' + interval '1 hour', now() FROM generate_series(1, $2::int) g`, [user, some]);
  await db.query(`INSERT INTO "Flashcard" ("id","userId","noteId","question","answer","dueAt")
    SELECT gen_random_uuid(), $1, n.id, 'Question '||n.g, 'Answer', now() + ((n.g % 30) - 5) * interval '1 day' FROM n WHERE n.g % 3 = 1`, [user]);
  await db.query("ANALYZE");
  await db.end();
  console.log(`${email}: ${notes} notes`);
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
