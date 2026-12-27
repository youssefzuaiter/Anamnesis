"use client";

import { createContext, startTransition, useCallback, useContext, useMemo, useOptimistic, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { emptyPagesAction, setHiddenPagesAction } from "@/actions/menu";
import { MenuEditor } from "@/components/menu-editor";
import type { Areas } from "@/lib/areas";
import { menuFor } from "@/lib/menu";

type MenuState = {
  areas: Areas;
  hidden: readonly string[];
  /** Shows the change at once and saves it. A save that fails puts the menu back and sets `error`. */
  setHidden: (next: string[]) => void;
  error: string | null;
  openEditor: () => void;
};

const MenuContext = createContext<MenuState | null>(null);

export function useMenuState(): MenuState {
  const value = useContext(MenuContext);
  if (!value) throw new Error("useMenuState needs a MenuProvider above it.");
  return value;
}

/** The menu as it is on the open page. */
export function useMenu() {
  const { areas, hidden } = useMenuState();
  const pathname = usePathname();
  return useMemo(() => menuFor(areas, hidden, pathname), [areas, hidden, pathname]);
}

/** One menu for the sidebar, the phone's bar, the palette and the editor, so a tick in the editor shows in all of them at once. */
export function MenuProvider({ areas, hidden: saved, children }: { areas: Areas; hidden: string[]; children: ReactNode }) {
  const [hidden, showHidden] = useOptimistic<readonly string[]>(saved);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState<string[]>([]);
  const editor = useRef<HTMLDialogElement>(null);

  const setHidden = useCallback(
    (next: string[]) => {
      setError(null);
      startTransition(async () => {
        showHidden(next);
        const response = await setHiddenPagesAction(next).catch(() => null);
        if (!response?.success) setError(response ? response.error.message : "Could not reach the server, so your menu was not changed. Try again.");
      });
    },
    [showHidden],
  );

  const openEditor = useCallback(() => {
    setError(null);
    editor.current?.showModal();
    // Without an answer the pages are simply not marked.
    emptyPagesAction().then((response) => setEmpty(response.success ? response.data : []), () => setEmpty([]));
  }, []);

  const value = useMemo(() => ({ areas, hidden, setHidden, error, openEditor }), [areas, hidden, setHidden, error, openEditor]);

  return (
    <MenuContext.Provider value={value}>
      {children}
      <MenuEditor ref={editor} empty={empty} />
    </MenuContext.Provider>
  );
}
