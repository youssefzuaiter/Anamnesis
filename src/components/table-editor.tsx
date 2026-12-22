"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MAX_TABLE_COLS, MAX_TABLE_ROWS, serializeTable, type MdTable } from "@/lib/md-table";

type TableEditorProps = {
  initial: MdTable;
  /** "Edit table" for one already in the note, "Insert table" for a new one. */
  mode: "insert" | "edit";
  onApply: (table: MdTable) => void;
  onCancel: () => void;
};

const BUTTON =
  "min-h-11 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50";

/**
 * A grid for a Markdown table, in a native dialog (focus trap and Escape from the
 * browser). It is mounted only while it is open, shows the Markdown it will write,
 * and changes the note only when Apply is pressed. It sits outside the note's form,
 * so Enter in a cell can never save the note.
 */
export function TableEditor({ initial, mode, onApply, onCancel }: TableEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [table, setTable] = useState<MdTable>(initial);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const rows = table.rows.length;
  const cols = table.rows[0].length;

  function setCell(r: number, c: number, value: string) {
    setTable((t) => ({ ...t, rows: t.rows.map((row, i) => (i === r ? row.map((v, j) => (j === c ? value : v)) : row)) }));
  }
  const addRow = () => setTable((t) => ({ ...t, rows: [...t.rows, t.rows[0].map(() => "")] }));
  const addCol = () =>
    setTable((t) => ({
      aligns: [...t.aligns, null],
      rows: t.rows.map((row, i) => [...row, i === 0 ? `Column ${row.length + 1}` : ""]),
    }));
  const delRow = () => setTable((t) => ({ ...t, rows: t.rows.slice(0, -1) }));
  const delCol = () => setTable((t) => ({ aligns: t.aligns.slice(0, -1), rows: t.rows.map((row) => row.slice(0, -1)) }));

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-3xl overflow-y-auto rounded-2xl bg-surface p-5 text-text backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-4">
        <div>
          <h2 id={titleId} className="text-base font-bold">
            {mode === "edit" ? "Edit table" : "Insert table"}
          </h2>
          <p className="text-sm text-text-muted">
            It writes an ordinary Markdown table into the note. The first row is the header.
          </p>
        </div>

        <div className="overflow-x-auto pb-1">
          <div role="group" aria-label="Table cells" className="flex w-max min-w-full flex-col gap-1.5">
            {table.rows.map((row, r) => (
              <div key={r} className="flex gap-1.5">
                {row.map((value, c) => (
                  <input
                    key={c}
                    value={value}
                    onChange={(event) => setCell(r, c, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                    }}
                    aria-label={`Row ${r + 1}, column ${c + 1}${r === 0 ? " (header)" : ""}`}
                    maxLength={500}
                    className={`min-h-11 w-36 flex-none rounded-lg border border-control px-2.5 text-sm text-text focus:border-accent focus:outline-none ${
                      r === 0 ? "bg-surface-subtle font-bold" : "bg-surface"
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={addRow} disabled={rows >= MAX_TABLE_ROWS} className={BUTTON}>
            Add row
          </button>
          <button type="button" onClick={addCol} disabled={cols >= MAX_TABLE_COLS} className={BUTTON}>
            Add column
          </button>
          <button type="button" onClick={delRow} disabled={rows <= 1} className={BUTTON}>
            Remove last row
          </button>
          <button type="button" onClick={delCol} disabled={cols <= 1} className={BUTTON}>
            Remove last column
          </button>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold text-text-muted">The Markdown it writes</p>
          <pre
            aria-label="Markdown of the table"
            className="overflow-x-auto whitespace-pre rounded-lg bg-surface-subtle p-3 font-mono text-[13px] leading-relaxed"
          >
            {serializeTable(table)}
          </pre>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} className={BUTTON}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApply(table)}
            className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-hover"
          >
            {mode === "edit" ? "Apply to note" : "Insert into note"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
