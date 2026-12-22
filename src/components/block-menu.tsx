import type { Block } from "@/lib/editor-blocks";

type BlockMenuProps = {
  id: string;
  blocks: readonly Block[];
  active: number;
  onActive: (index: number) => void;
  onPick: (block: Block) => void;
};

/** The id of the option at `index`, for the text box's `aria-activedescendant`. */
export const optionId = (menuId: string, block: Block) => `${menuId}-${block.id}`;

/**
 * The list of blocks the editor can insert. Presentational: the editor owns which
 * row is active and what a pick does, so the same list serves the "/" menu (the text
 * box keeps focus and the keys) and the Insert block button (a filter box has focus).
 * A mouse press must not take focus from the text box, hence `onMouseDown`.
 */
export function BlockMenu({ id, blocks, active, onActive, onPick }: BlockMenuProps) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Blocks"
      className="flex max-h-72 flex-col gap-0.5 overflow-y-auto"
    >
      {blocks.map((block, index) => (
        <li
          key={block.id}
          id={optionId(id, block)}
          role="option"
          aria-selected={index === active}
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => index !== active && onActive(index)}
          onClick={() => onPick(block)}
          className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 ${
            index === active ? "bg-accent-soft text-accent-ink" : "text-text hover:bg-surface-subtle"
          }`}
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-10 flex-none items-center justify-center rounded-md bg-surface-subtle text-xs font-bold text-text-muted"
          >
            {block.glyph}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{block.label}</span>
            <span className="block text-xs text-text-muted">{block.hint}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
