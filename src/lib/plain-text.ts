// The plain words of a Markdown note, for a one-line preview (ROADMAP item 68). Pure and linear: one pass over lines, then a few
// bounded patterns per line, so a hostile note cannot make a list page slow. Callouts, embeds, links, tables, lists, code and
// block maths are read as the words a person would see, never as the marks that make them.

/** Callout markers the reading view knows (lib/callout.ts); any other `[!word]` is an ordinary quote and stays as written. */
const CALLOUT = /^(?:>\s?)*\s*\[!(?:note|tip|warning|danger)\][+-]?\s*/i;
const TABLE_RULE = /^\s*\|?\s*:?-{1,40}:?\s*(?:\|\s*:?-{1,40}:?\s*){0,40}\|?\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;

/** At most `readChars` characters of the note are read; the caller cuts the result to its own length. */
export function plainText(markdown: string, readChars = 6000): string {
  const out: string[] = [];
  let fence: string | null = null;
  let maths = false;
  for (const raw of markdown.slice(0, readChars).split("\n")) {
    const line = raw.replace(/\r$/, "");
    const fenceMark = /^\s{0,3}(```+|~~~+)/.exec(line);
    if (fence !== null) {
      if (fenceMark && fenceMark[1][0] === fence[0] && fenceMark[1].length >= fence.length) fence = null;
      continue;
    }
    if (fenceMark) {
      fence = fenceMark[1];
      continue;
    }
    if (/^\s{0,3}\$\$/.test(line)) {
      // `$$` opens or closes a block; `$$ x $$` on one line is a whole block of its own.
      if (!maths && /^\s{0,3}\$\$.+\$\$\s*$/.test(line)) continue;
      maths = !maths;
      continue;
    }
    if (maths || RULE.test(line) || TABLE_RULE.test(line) || line.trim() === "") continue;
    out.push(inline(line));
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

function inline(line: string): string {
  return line
    .replace(CALLOUT, "")
    .replace(/^(?:\s{0,3}>\s?){1,6}/, "")
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?/, "")
    // Embeds and wiki links show the note, not the place in it, and not an alias.
    .replace(/!?\[\[([^\][|#]{0,200})(?:#[^\][|]{0,200})?(?:\|([^\]]{0,200}))?\]\]/g, (_m, note: string, alias?: string) => alias ?? note)
    .replace(/!?\[([^\]]{0,200})\]\([^)]{0,500}\)/g, "$1")
    .replace(/\s\^[A-Za-z0-9-]{1,40}\s*$/, "")
    .replace(/\|/g, " ")
    .replace(/(\*\*|~~|`+)/g, "")
    .replace(/(^|\s)[*_]+(?=\S)|(?<=\S)[*_]+(?=\s|[.,;:!?)]|$)/g, "$1");
}
