/**
 * The e2e account. Shared by setup and teardown, which both run outside the
 * Next.js runtime — so this file deliberately uses `pg` directly rather than
 * Prisma, whose client imports `server-only` and refuses to load here.
 */
import { Client } from "pg";

export const TEST_EMAIL_PREFIX = "e2e-";
export const TEST_NAME = "E2E Runner";
export const TEST_PASSWORD = "e2e-password-1234";

export function testEmail(): string {
  return `${TEST_EMAIL_PREFIX}${Date.now()}@test.local`;
}

export const STORAGE_STATE = "tests/e2e/.auth/state.json";

/** Puts the first-run guide away for the shared account: the specs are about the rest of Today. `first-run-guide.spec.ts` makes accounts of its own. */
export async function hideGuide(email: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO "UserProfile" ("id", "userId", "guide")
       SELECT gen_random_uuid()::text, "id", '{"hidden": true, "done": []}'::jsonb FROM "User" WHERE "email" = $1
       ON CONFLICT ("userId") DO UPDATE SET "guide" = EXCLUDED."guide"`,
      [email],
    );
  } finally {
    await client.end();
  }
}

/** Removes every account this suite has ever created, including leftovers
 *  from a run that was interrupted before teardown. */
export async function deleteTestAccounts(): Promise<number> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      `DELETE FROM "User" WHERE email LIKE $1`,
      [`${TEST_EMAIL_PREFIX}%@test.local`],
    );
    return rowCount ?? 0;
  } finally {
    await client.end();
  }
}
