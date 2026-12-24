import { TEST_NAME } from "./test-account";

/**
 * Whether a text gives away whose account it came from. It looks for the whole first half of the address, never the bare `e2e-` prefix:
 * about one random id in a thousand contains `e2e-`, a feed holds dozens of ids, and that failed a run of `main` by chance.
 */
export function namesTheAccount(text: string, email: string): boolean {
  return text.includes(email.split("@")[0]) || text.includes(TEST_NAME);
}
