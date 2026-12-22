"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPropertyAction, addPropertyOptionAction, removePropertyAction, setNotePropertyAction } from "@/actions/note-properties";
import { MAX_NAME, MAX_PROPERTY_DEFINITIONS, PROPERTY_TYPES, type PropertyType, type PropertyValue } from "@/lib/note-properties";
import { TonePill } from "@/components/tone-pill";
import { dueTone, optionTone } from "@/lib/palette";
import type { ApiResponse } from "@/lib/api-response";

type Definition = { id: string; name: string; type: PropertyType; options: string[] };
type Props = { noteId: string; definitions: Definition[]; values: { name: string; value: PropertyValue }[] };

const TYPE_LABEL: Record<PropertyType, string> = { text: "Text", number: "Number", date: "Date", select: "Select", checkbox: "Checkbox", link: "Link" };
const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm text-text sm:min-h-9";
const BUTTON = "inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text hover:bg-surface-subtle disabled:opacity-50 sm:min-h-9";

export function NoteProperties({ noteId, definitions, values }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const heading = useId();
  const byName = new Map(values.map((v) => [v.name, v.value]));

  /** Runs one action, says how it went, and asks the page to catch up. */
  function run(label: string, call: () => Promise<ApiResponse<null>>, after?: () => void) {
    startTransition(async () => {
      const result = await call().catch(() => null);
      if (result === null) setMessage({ tone: "error", text: "Could not reach the server. Try again." });
      else if (!result.success) setMessage({ tone: "error", text: result.error.message });
      else {
        setMessage({ tone: "ok", text: label });
        after?.();
        router.refresh();
      }
    });
  }

  const save = (name: string, value: unknown) => run("Saved", () => setNotePropertyAction(noteId, name, value));

  return (
    <section aria-labelledby={heading} className="mt-5 print:hidden">
      <h2 id={heading} className="sr-only">
        Properties
      </h2>
      {definitions.length > 0 && (
        <div role="group" aria-label="Properties" className="rounded-xl border border-border-subtle px-3.5 py-1">
          {definitions.map((def) => (
            <PropertyRow
              key={`${def.id}:${JSON.stringify(byName.get(def.name) ?? null)}:${def.options.length}`}
              def={def}
              value={byName.get(def.name) ?? null}
              pending={pending}
              onSave={(value) => save(def.name, value)}
              onAddOption={(option) => run("Option added", () => addPropertyOptionAction(def.id, option))}
              onRemove={() => {
                if (window.confirm(`Remove the property "${def.name}" from every note? Its values are deleted too.`)) run("Property removed", () => removePropertyAction(def.id));
              }}
            />
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {definitions.length < MAX_PROPERTY_DEFINITIONS && (
          <button type="button" aria-expanded={adding} onClick={() => setAdding((open) => !open)} className="min-h-11 rounded-lg px-1 text-sm font-semibold text-accent-ink hover:underline sm:min-h-9">
            {adding ? "Close" : "+ Add a property"}
          </button>
        )}
        <span role="status" aria-live="polite" className={`text-sm ${message?.tone === "error" ? "text-danger" : "text-text-muted"}`}>
          {message?.text ?? ""}
        </span>
      </div>
      {adding && (
        <AddProperty
          pending={pending}
          onAdd={(input) =>
            run("Property added", () => addPropertyAction(input), () => setAdding(false))
          }
        />
      )}
      {definitions.length === 0 && !adding && (
        <p className="mt-1 text-sm text-text-muted">Properties record a status, a date or a rating on your notes, and are the same list on every note.</p>
      )}
    </section>
  );
}

function PropertyRow({
  def,
  value,
  pending,
  onSave,
  onAddOption,
  onRemove,
}: {
  def: Definition;
  value: PropertyValue | null;
  pending: boolean;
  onSave: (value: unknown) => void;
  onAddOption: (option: string) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const [option, setOption] = useState("");
  const commit = () => {
    if (draft !== (value === null ? "" : String(value))) onSave(draft);
  };

  let editor: React.ReactNode;
  if (def.type === "checkbox") {
    editor = (
      <label className="flex min-h-11 items-center gap-2 text-sm text-text sm:min-h-9">
        <input id={id} type="checkbox" checked={value === true} disabled={pending} onChange={(event) => onSave(event.target.checked)} className="size-5 accent-accent" />
        {value === true ? "Yes" : "No"}
      </label>
    );
  } else if (def.type === "select") {
    editor = (
      <select id={id} value={value === null ? "" : String(value)} disabled={pending} onChange={(event) => onSave(event.target.value)} className={FIELD}>
        <option value="">Not set</option>
        {def.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  } else if (def.type === "date") {
    editor = <input id={id} type="date" value={draft} disabled={pending} onChange={(event) => { setDraft(event.target.value); onSave(event.target.value); }} className={FIELD} />;
  } else {
    editor = (
      <input
        id={id}
        type={def.type === "link" ? "url" : "text"}
        inputMode={def.type === "number" ? "decimal" : undefined}
        value={draft}
        maxLength={def.type === "link" ? 2000 : 500}
        disabled={pending}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }}
        className={FIELD}
      />
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle py-1.5 last:border-b-0">
      <label htmlFor={id} className="w-28 shrink-0 text-sm text-text-muted">
        {def.name}
      </label>
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">
        {editor}
        {def.type === "select" && typeof value === "string" && optionTone(def.options, value) && (
          <TonePill tone={optionTone(def.options, value)!}>{value}</TonePill>
        )}
        {def.type === "date" && typeof value === "string" && dueTone(value, new Date().toLocaleDateString("en-CA")) !== "none" && (
          <span suppressHydrationWarning>
            <TonePill tone={dueTone(value, new Date().toLocaleDateString("en-CA")) === "over" ? "red" : "amber"}>{dueTone(value, new Date().toLocaleDateString("en-CA")) === "over" ? "Overdue" : "Soon"}</TonePill>
          </span>
        )}
        {def.type === "link" && typeof value === "string" && (
          <a href={value} target="_blank" rel="noopener noreferrer" className="shrink-0 text-sm font-semibold text-accent-ink underline">
            Open<span className="sr-only"> {def.name}</span>
          </a>
        )}
      </div>
      <details className="shrink-0 text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center px-2 text-text-muted hover:text-text sm:min-h-9">
          Manage<span className="sr-only"> {def.name}</span>
        </summary>
        <div className="mt-1 flex flex-wrap items-center gap-2 pb-2">
          {def.type === "select" && (
            <>
              <input aria-label={`New option for ${def.name}`} value={option} maxLength={40} onChange={(event) => setOption(event.target.value)} className={`${FIELD} max-w-48`} />
              <button type="button" disabled={pending || option.trim() === ""} onClick={() => { onAddOption(option); setOption(""); }} className={BUTTON}>
                Add option
              </button>
            </>
          )}
          <button type="button" disabled={pending} onClick={onRemove} className={`${BUTTON} text-danger`}>
            Remove property
          </button>
        </div>
      </details>
    </div>
  );
}

function AddProperty({ pending, onAdd }: { pending: boolean; onAdd: (input: { name: string; type: PropertyType; options?: string[] }) => void }) {
  const nameId = useId();
  const typeId = useId();
  const optionsId = useId();
  const [name, setName] = useState("");
  const [type, setType] = useState<PropertyType>("text");
  const [options, setOptions] = useState("");
  const list = options.split(",").map((o) => o.trim()).filter(Boolean);
  const ready = name.trim() !== "" && (type !== "select" || list.length > 0);

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-3 rounded-xl border border-border-subtle bg-surface-subtle/50 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onAdd({ name, type, ...(type === "select" ? { options: list } : {}) });
      }}
    >
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <label htmlFor={nameId} className="text-xs font-semibold text-text-muted">
          Property name
        </label>
        <input id={nameId} value={name} maxLength={MAX_NAME} onChange={(event) => setName(event.target.value)} className={FIELD} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={typeId} className="text-xs font-semibold text-text-muted">
          Type
        </label>
        <select id={typeId} value={type} onChange={(event) => setType(event.target.value as PropertyType)} className={FIELD}>
          {PROPERTY_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
      {type === "select" && (
        <div className="flex min-w-48 flex-[2] flex-col gap-1">
          <label htmlFor={optionsId} className="text-xs font-semibold text-text-muted">
            Options, separated by commas
          </label>
          <input id={optionsId} value={options} onChange={(event) => setOptions(event.target.value)} placeholder="To read, Reading, Done" className={FIELD} />
        </div>
      )}
      <button type="submit" disabled={pending || !ready} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:opacity-90 disabled:opacity-50 sm:min-h-9">
        Add property
      </button>
    </form>
  );
}
