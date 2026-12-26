"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MAIN_BUTTON, OTHER_BUTTON, PageMessage } from "@/components/page-message";
import { hasTrash, sectionFor } from "@/lib/missing-page";

/**
 * Shown when an address leads to nothing. The words are the same whether the item never existed, was deleted or
 * belongs to someone else, so the page tells nobody which.
 */
export function MissingPage() {
  const section = sectionFor(usePathname());
  const { href, label } = section ?? { href: "/", label: "Today" };
  const trash = hasTrash(href);
  return (
    <PageMessage
      title="This page could not be found"
      text={`It may have been deleted, or the link may be wrong.${trash ? " Something you deleted may still be in the trash." : ""}`}
      actions={
        <>
          <Link href={href} className={MAIN_BUTTON}>
            Go to {label}
          </Link>
          {trash && (
            <Link href="/trash" className={OTHER_BUTTON}>
              Open the trash
            </Link>
          )}
        </>
      }
    />
  );
}
