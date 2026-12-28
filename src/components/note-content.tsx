import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { MarkdownAsync, type Components } from "react-markdown";
import "katex/dist/katex.min.css"; // rehype-katex does not import its own CSS
import type { Problem } from "@/lib/live-preview";
import { remarkPlugins, rehypePlugins } from "@/lib/markdown";
import { collectProblems, markLines } from "@/lib/preview-marks";
import { wikiLinkPattern, normalizeTitle } from "@/lib/wiki-links";
import { blockAnchor, headingAnchor, stripBlockMarker, targetHref, type LinkTarget } from "@/lib/note-places";
import type { EmbedView } from "@/services/embed-service";
import { NoteReferences, withCitations, type CitationContext } from "@/components/note-citations";

/**
 * `[[Title]]` is this app's own syntax, not Markdown's, so it is substituted
 * into the already-parsed text nodes rather than handed to the parser. Working
 * on text nodes is what keeps a `[[link]]` inside a code fence from turning
 * into a link.
 */
function withWikiLinks(text: string, links: Map<string, LinkTarget | null>): ReactNode {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  const pattern = wikiLinkPattern();
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    // A `!` right before the brackets is the embed mark of a line that was not embedded
    // (inline, over the limit, or inside an embed): the text stays a link, without it.
    const markStart = match.index > lastIndex && text[match.index - 1] === "!" ? match.index - 1 : match.index;
    if (markStart > lastIndex) parts.push(text.slice(lastIndex, markStart));

    const title = match[1].trim();
    const target = links.get(normalizeTitle(title)) ?? null;

    parts.push(
      target ? (
        <Link
          key={`w${key++}`}
          href={targetHref(target)}
          className="text-accent-ink underline decoration-[1.5px] underline-offset-[3px] hover:decoration-2"
        >
          {title}
        </Link>
      ) : (
        <span
          key={`w${key++}`}
          title="No note with this title yet"
          className="text-text-muted underline decoration-dashed decoration-[1.5px] underline-offset-[3px]"
        >
          {title}
        </span>
      ),
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex === 0) return text;
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return <>{parts}</>;
}

function linkifyChildren(
  children: ReactNode,
  links: Map<string, LinkTarget | null>,
): ReactNode {
  if (typeof children === "string") return withWikiLinks(children, links);
  if (Array.isArray(children)) {
    return children.map((child, index) => (
      <Fragment key={index}>{linkifyChildren(child, links)}</Fragment>
    ));
  }
  return children;
}

/** The plain text of some rendered children, or null when they hold anything but text. */
function plainText(children: ReactNode): string | null {
  if (typeof children === "string") return children;
  if (Array.isArray(children) && children.every((child) => typeof child === "string")) return children.join("");
  return null;
}

/** The last piece of text among the children, replaced by `text`. */
function withLastText(children: ReactNode, text: string): ReactNode {
  if (typeof children === "string") return text;
  if (Array.isArray(children) && typeof children[children.length - 1] === "string") {
    return [...children.slice(0, -1), text];
  }
  return children;
}

function lastText(children: ReactNode): string | null {
  if (typeof children === "string") return children;
  if (Array.isArray(children) && typeof children[children.length - 1] === "string") {
    return children[children.length - 1] as string;
  }
  return null;
}

const EMBED_TEXT = /^!\[\[([^\[\]\n]+)\]\]$/;

/** One embedded place: a framed copy of another note's text, with where it came from. */
function EmbedBox({ view }: { view: EmbedView }) {
  const frame = "my-1 rounded-xl border border-border-subtle bg-surface-subtle px-4 py-3 font-sans";
  if (view.status === "missing") {
    return (
      <div data-embed="missing" className={`${frame} text-sm text-text-muted`}>
        No note called <span className="font-semibold">{view.label}</span>, so nothing can be shown here.
      </div>
    );
  }
  const source = (
    <Link
      href={view.status === "ok" ? targetHref({ id: view.noteId, place: view.place }) : `/notes/${view.noteId}`}
      className="font-semibold text-accent-ink underline decoration-[1.5px] underline-offset-[3px]"
    >
      {view.title}
    </Link>
  );
  if (view.status === "locked") {
    return (
      <div data-embed="locked" className={`${frame} text-sm text-text-muted`}>
        {source} is locked, so it is not shown here.
      </div>
    );
  }
  if (view.status === "no-place") {
    return (
      <div data-embed="no-place" className={`${frame} text-sm text-text-muted`}>
        That part of {source} was not found. It may have been renamed or removed.
      </div>
    );
  }
  return (
    <div data-embed="ok" role="group" aria-label={`Embedded from ${view.title}`} className={frame}>
      <p className="mb-2 text-xs font-semibold text-text-faint">From {source}</p>
      <NoteContent content={view.markdown} links={view.links} anchors={false} />
      {view.truncated && (
        <p className="mt-2 text-xs text-text-muted">Only the start is shown. Open {source} for the rest.</p>
      )}
    </div>
  );
}

/**
 * Renders note text as Markdown for reading.
 *
 * react-markdown builds React elements rather than setting innerHTML, and no
 * raw-HTML plugin is enabled, so a note containing `<script>` renders as the
 * literal characters. That matters here: note content is not always typed by
 * the author — an imported PDF is whatever the file contained.
 *
 * This is a server component on purpose. KaTeX and the syntax highlighter are
 * large, so a note is turned into HTML on the server and only that HTML
 * reaches the browser; the page hands the result to the client NoteView as a
 * ready-made node.
 */
export async function NoteContent({
  content,
  links,
  embeds,
  anchors = true,
  citations,
  problems,
}: {
  content: string;
  /** Normalised text inside `[[...]]` → the note (and place) it resolves to, or null. */
  links: Record<string, LinkTarget | null>;
  /** The `![[...]]` lines to show as embedded text (see embed-service.ts); without it they stay links. */
  embeds?: Record<string, EmbedView>;
  /** Give headings and marked blocks an id so `[[Note#place]]` can scroll to them; off inside an embed. */
  anchors?: boolean;
  /** The works this note cites (see note-citations.tsx); without it, [@key] stays text. */
  citations?: CitationContext;
  /** For the preview beside the text box: blocks say which lines they came from, tasks can be ticked, and what cannot be shown is added here. */
  problems?: Problem[];
}) {
  if (!content.trim()) {
    return (
      <p className="text-sm text-text-muted">
        This note is empty. Use Edit to write something.
      </p>
    );
  }

  const map = new Map(Object.entries(links));
  const headingId = (children: ReactNode) => {
    const text = anchors ? plainText(children) : null;
    // A block id after the words is not part of the heading a link names.
    return text === null ? undefined : headingAnchor(stripBlockMarker(text).text);
  };
  // A trailing ` ^id` names its block; it is hidden from the reading view (as in Obsidian).
  const markedBlock = (children: ReactNode): { body: ReactNode; id: string | null } => {
    const last = lastText(children);
    if (last === null) return { body: children, id: null };
    const marker = stripBlockMarker(last);
    return marker.id === null ? { body: children, id: null } : { body: withLastText(children, marker.text), id: marker.id };
  };
  const linkify = (children: ReactNode) =>
    citations ? withCitations(children, citations, (text) => withWikiLinks(text, map)) : linkifyChildren(children, map);

  const components: Components = {
    h1: ({ children }) => (
      <h2 id={headingId(children)} className="mt-4 font-sans text-xl font-bold leading-snug tracking-tight text-text">
        {linkify(children)}
      </h2>
    ),
    h2: ({ children }) => (
      <h3 id={headingId(children)} className="mt-3 font-sans text-lg font-bold leading-snug text-text">
        {linkify(children)}
      </h3>
    ),
    h3: ({ children }) => (
      <h4 id={headingId(children)} className="mt-2 font-sans text-base font-semibold text-text">
        {linkify(children)}
      </h4>
    ),
    p: ({ children }) => {
      const text = embeds ? plainText(children) : null;
      const embed = text === null ? null : EMBED_TEXT.exec(text.trim());
      const view = embed ? embeds?.[normalizeTitle(embed[1])] : undefined;
      if (view) return <EmbedBox view={view} />;
      const { body, id } = markedBlock(children);
      // A marker on a line of its own names the block above it; it only leaves an anchor.
      if (id && plainText(body) === "") return <span id={anchors ? blockAnchor(id) : undefined} />;
      return <p id={id && anchors ? blockAnchor(id) : undefined}>{linkify(body)}</p>;
    },
    li: ({ children, ...rest }) => {
      const { body, id } = markedBlock(children);
      const { "data-line": line, "data-end": end } = rest as { "data-line"?: number; "data-end"?: number };
      return <li id={id && anchors ? blockAnchor(id) : undefined} data-line={line} data-end={end}>{linkify(body)}</li>;
    },
    // In the preview a box is left to the browser between two answers, so a press shows at once.
    ...(problems && {
      input: ({ checked, "aria-label": name, ...rest }) => (
        <input
          type="checkbox"
          defaultChecked={checked}
          aria-label={name}
          data-task-line={(rest as { "data-task-line"?: number })["data-task-line"]}
          className="size-4 align-[-2px]"
        />
      ),
    }),
    ul: ({ children }) => (
      <ul className="list-disc space-y-1 pl-6">{children}</ul>
    ),
    ol: ({ children }) => (
      <ol className="list-decimal space-y-1 pl-6">{children}</ol>
    ),
    a: ({ href, children }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-accent-ink underline decoration-[1.5px] underline-offset-[3px]"
      >
        {children}
      </a>
    ),
    blockquote: ({ children }) => (
      <blockquote className="rounded-xl bg-surface-subtle px-5 py-4 font-sans text-[15px] leading-relaxed text-text">
        {children}
      </blockquote>
    ),
    // Code, a table and a formula can be wider than the screen and scroll on their own, so the keyboard has to be able to reach them.
    // The block look lives on <pre>, so a fence is the same block with or
    // without a language; <code> inside it drops its inline-code look.
    // `className` is kept so the highlighter's `hljs` and `language-*`
    // classes survive.
    pre: ({ children }) => (
      <pre tabIndex={0} role="group" aria-label="Code" className="overflow-x-auto rounded-lg bg-surface-subtle p-4 font-mono text-[13px] leading-relaxed [&>code]:rounded-none [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[1em]">
        {children}
      </pre>
    ),
    code: ({ className, children }) => (
      <code
        className={`rounded bg-surface-subtle px-1 py-0.5 font-mono text-[0.85em] ${className ?? ""}`}
      >
        {children}
      </code>
    ),
    table: ({ children }) => (
      <div tabIndex={0} role="group" aria-label="Table" className="overflow-x-auto">
        <table className="w-full border-collapse text-left font-sans text-sm">
          {children}
        </table>
      </div>
    ),
    th: ({ children }) => (
      <th className="border-b border-border-strong px-2 py-1.5 font-semibold">
        {linkify(children)}
      </th>
    ),
    td: ({ children }) => (
      <td className="border-b border-border-subtle px-2 py-1.5">
        {linkify(children)}
      </td>
    ),
    // Only this app's own images load (the page's CSP). A tall phone screenshot is held to the height of the window.
    img: ({ src, alt }) => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt ?? ""} decoding="async" className="inline-block h-auto max-h-[80vh] w-auto max-w-full rounded-lg" />
    ),
    hr: () => <hr className="border-border-subtle" />,
  };

  // A note must never take its own page down. Very odd input (code nested
  // thousands of levels deep, say) can overflow the stack while rendering, and
  // an imported file can hold anything. Rendering is awaited here so that can be
  // caught, and the note falls back to its raw text, with the Edit button intact.
  // Only the awaited call sits in the try: JSX built inside it would not be
  // covered, since React renders it later.
  let rendered: ReactNode = null;
  try {
    rendered = await MarkdownAsync({
      remarkPlugins,
      rehypePlugins: problems ? [markLines, ...rehypePlugins!, [collectProblems, { links, problems }]] : rehypePlugins,
      components,
      children: content,
    });
  } catch (error) {
    console.error("Could not render a note's Markdown:", error);
  }

  if (rendered === null) {
    return (
      <div className="flex max-w-[68ch] flex-col gap-3">
        <p className="font-sans text-sm text-text-muted">
          This note could not be displayed as formatted text, so its raw text is
          shown instead. Use Edit to change it.
        </p>
        <pre className="whitespace-pre-wrap break-words rounded-lg bg-surface-subtle p-4 font-mono text-[13px] leading-relaxed text-text">
          {content}
        </pre>
      </div>
    );
  }

  return (
    <div className="flex max-w-[68ch] flex-col gap-4 print:max-w-none font-serif text-[17px] leading-[1.75] text-text">
      {rendered}
      {citations && <NoteReferences ctx={citations} />}
    </div>
  );
}
