// Turns text a person typed into the patterns Postgres matches with. The results are always bound as values, never built into SQL.

/** For `ILIKE`: the text anywhere, with `%`, `_` and `\` meaning themselves. */
export function likeContaining(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * For `~*`: the start of a link to this title, `[[Title`, with any spacing (links are compared that way). What follows is not looked
 * at, so `[[Title#Heading]]` is found and so is a longer title. Only punctuation is escaped: a backslash before a letter is a command.
 */
export function linkOpening(title: string): string {
  const words = title.trim().split(/\s+/).map((word) => word.replace(/[^\p{L}\p{N}\p{M}_]/gu, "\\$&"));
  return `\\[\\[\\s*${words.join("\\s+")}`;
}
