"use client";

import { useRef, useState } from "react";
import type { ApiResponse } from "@/lib/api-response";
import { SYNC_ACTION_WORDS, type SyncAction, type SyncReport } from "@/lib/vault-sync";

type Phase = { name: "idle" } | { name: "working"; what: string } | { name: "previewed"; report: SyncReport } | { name: "done"; report: SyncReport } | { name: "failed"; message: string };

const ORDER: SyncAction[] = ["note-created", "note-updated", "file-created", "file-updated", "file-restored", "linked", "moved", "conflict", "blocked", "clash", "skipped-locked", "skipped-trashed", "skipped-file", "unwritable"];
const changes = (report: SyncReport) => (["note-created", "note-updated", "file-created", "file-updated", "file-restored", "linked", "moved"] as SyncAction[]).reduce((n, key) => n + report.counts[key], 0);

function Findings({ report }: { report: SyncReport }) {
  const rows = ORDER.filter((key) => report.counts[key] > 0);
  return (
    <div className="flex flex-col gap-3 text-sm text-text">
      {rows.length === 0 ? (
        <p>Everything is already in step ({report.counts.unchanged.toLocaleString("en-US")} {report.counts.unchanged === 1 ? "note" : "notes"}).</p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {rows.map((key) => (
            <li key={key}>
              {report.counts[key].toLocaleString("en-US")} × {SYNC_ACTION_WORDS[key]}
            </li>
          ))}
          {report.counts.deferred > 0 && <li>{report.counts.deferred.toLocaleString("en-US")} wait for the next run.</li>}
        </ul>
      )}
      {report.items.length > 0 && (
        <details>
          <summary className="cursor-pointer text-text-muted">Files and notes concerned{report.items.length >= 100 ? " (first 100)" : ""}</summary>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-text-muted">
            {report.items.map((item, i) => (
              <li key={i} className="break-words">
                <span className="text-text">{SYNC_ACTION_WORDS[item.action]}</span>: {item.path}
                {item.reason ? ` (${item.reason})` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function VaultSyncCard({ linked, preview, run, stop }: {
  linked: number;
  preview: () => Promise<ApiResponse<SyncReport>>;
  run: () => Promise<ApiResponse<SyncReport>>;
  stop: () => Promise<ApiResponse<{ forgotten: number }>>;
}) {
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const busy = useRef(false);
  const working = phase.name === "working";

  async function go<T>(what: string, call: () => Promise<ApiResponse<T>>, next: (data: T) => Phase) {
    if (busy.current) return;
    busy.current = true;
    setPhase({ name: "working", what });
    try {
      const result = await call();
      setPhase(result.success ? next(result.data) : { name: "failed", message: result.error.message });
    } catch {
      setPhase({ name: "failed", message: "Could not reach the server. Try again." });
    } finally {
      busy.current = false;
    }
  }

  return (
    <section aria-label="Folder sync" className="rounded-xl border border-border-subtle bg-surface p-4 shadow-card">
      <h2 className="text-sm font-semibold text-text">Folder sync (Obsidian)</h2>
      <p className="mt-1 text-xs text-text-muted">
        Keeps a folder of Markdown files in step with your notes. <strong>Preview</strong> shows what would change and writes nothing; <strong>Sync now</strong> does exactly that.
        Nothing is ever deleted, a note changed on both sides is left as it is, and locked notes are never written. {linked > 0 ? `${linked.toLocaleString("en-US")} ${linked === 1 ? "note is" : "notes are"} paired with a file; those follow each other every minute.` : "Nothing is paired yet."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={working} onClick={() => go("Looking at the folder…", preview, (report) => ({ name: "previewed", report }))} className="min-h-11 rounded-md border border-border px-3 text-sm text-text hover:bg-surface-hover disabled:opacity-50">
          Preview
        </button>
        {phase.name === "previewed" && changes(phase.report) > 0 && (
          <button type="button" disabled={working} onClick={() => go("Syncing…", run, (report) => ({ name: "done", report }))} className="min-h-11 rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50">
            Sync now ({changes(phase.report).toLocaleString("en-US")})
          </button>
        )}
        {linked > 0 && (
          <button
            type="button"
            disabled={working}
            onClick={() => {
              if (window.confirm("Stop syncing? Your notes and the files stay exactly as they are; they just stop following each other.")) void go("Stopping…", stop, () => ({ name: "idle" }));
            }}
            className="min-h-11 rounded-md px-3 text-sm text-text-muted hover:underline disabled:opacity-50"
          >
            Stop syncing
          </button>
        )}
      </div>
      <div aria-live="polite" className="mt-3">
        {phase.name === "working" && <p className="text-sm text-text-muted">{phase.what}</p>}
        {phase.name === "failed" && <p className="text-sm text-danger">{phase.message}</p>}
        {phase.name === "previewed" && (
          <div>
            <p className="mb-2 text-sm font-medium text-text">Preview: nothing has been written.</p>
            <Findings report={phase.report} />
          </div>
        )}
        {phase.name === "done" && (
          <div>
            <p className="mb-2 text-sm font-medium text-text">Synced.</p>
            <Findings report={phase.report} />
          </div>
        )}
      </div>
    </section>
  );
}
