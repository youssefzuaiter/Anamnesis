"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { hasTrash, sectionFor } from "@/lib/missing-page";

const BUTTON = "inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold transition-colors";

/**
 * Shown when an address leads to nothing. The words are the same whether the item never existed, was deleted or
 * belongs to someone else, so the page tells nobody which.
 */
export function MissingPage() {
  const section = sectionFor(usePathname());
  const { href, label } = section ?? { href: "/", label: "Today" };
  const trash = hasTrash(href);
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col items-start gap-4 pt-10 sm:pt-20">
      <h1 className="text-2xl font-semibold tracking-tight text-text">This page could not be found</h1>
      <p className="text-base text-text-muted">
        It may have been deleted, or the link may be wrong.{trash && " Something you deleted may still be in the trash."}
      </p>
      <div className="flex flex-wrap gap-2 pt-2">
        <Link href={href} className={`${BUTTON} bg-accent text-on-accent hover:bg-accent-hover`}>
          Go to {label}
        </Link>
        {trash && (
          <Link href="/trash" className={`${BUTTON} border border-border-strong text-text hover:bg-surface-subtle`}>
            Open the trash
          </Link>
        )}
      </div>
    </div>
  );
}
