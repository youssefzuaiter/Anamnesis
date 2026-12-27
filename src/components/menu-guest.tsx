"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { SECONDARY } from "@/components/button-style";
import { useMenu, useMenuState } from "@/components/menu-provider";

/** On a page that is not in the menu: says so, and offers to put it back. Not on the pages under it (one note, one project), where it would nag. */
export function MenuGuest() {
  const { guest } = useMenu();
  const { hidden, setHidden, error } = useMenuState();
  const pathname = usePathname();
  const said = useRef<HTMLParagraphElement>(null);
  const [kept, setKept] = useState<{ href: string; label: string } | null>(null);
  const back = kept?.href === pathname && !guest ? kept : null;

  // The button that was pressed is gone, and the focus with it.
  useEffect(() => {
    if (back && document.activeElement === document.body) said.current?.focus();
  }, [back]);

  if (back) {
    return (
      <p ref={said} tabIndex={-1} role="status" className="mx-auto mb-5 max-w-3xl rounded-lg bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-ink outline-none print:hidden">
        {back.label} is back in your menu.
      </p>
    );
  }
  if (!guest || guest.href !== pathname) return null;
  return (
    <div className="mx-auto mb-5 flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2.5 rounded-lg bg-accent-soft px-4 py-2.5 text-sm print:hidden">
      <div className="flex-[1_1_14rem]">
        <p className="font-medium text-accent-ink">This page is not in your menu. It stays listed while you are here.</p>
        {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
      </div>
      <button
        type="button"
        onClick={() => {
          setKept({ href: guest.href, label: guest.label });
          setHidden(hidden.filter((href) => href !== guest.href));
        }}
        className={SECONDARY}
      >
        Keep it in the menu
      </button>
    </div>
  );
}
