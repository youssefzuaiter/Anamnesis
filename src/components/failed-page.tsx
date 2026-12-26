"use client";

import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { MAIN_BUTTON, OTHER_BUTTON, PageMessage } from "@/components/page-message";
import { errorReference, isOutdatedPage, wayOut } from "@/lib/page-error";

export type PageErrorProps = { error: unknown; retry: () => void };

/** Shown in place of a page that failed. It says nothing of what the error was, only the number to look for in the server's log. */
export function FailedPage({ error, retry }: PageErrorProps) {
  const out = wayOut(usePathname());
  const [trying, startTransition] = useTransition();
  const outdated = isOutdatedPage(error);
  const reference = errorReference(error);
  return (
    <PageMessage
      alert
      title={outdated ? "This page needs to load again" : "Something went wrong"}
      text={
        outdated
          ? "Part of it could not be loaded. Anamnesis was probably updated while this tab was open, or the connection dropped."
          : "This page could not be shown. What you have saved is not affected. It may work if you try again."
      }
      actions={
        <>
          <button
            type="button"
            disabled={trying}
            onClick={() => (outdated ? window.location.reload() : startTransition(() => retry()))}
            className={`${MAIN_BUTTON} disabled:opacity-60`}
          >
            {outdated ? "Load again" : trying ? "Trying…" : "Try again"}
          </button>
          {/* A full load, not a <Link>: whatever broke the page may have broken moving between pages too. */}
          {out && (
            <a href={out.href} className={OTHER_BUTTON}>
              Go to {out.label}
            </a>
          )}
        </>
      }
      note={reference && `Reference: ${reference}. The server's log has the details under this number.`}
    />
  );
}
