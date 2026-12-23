"use client";

import { useLayoutEffect, useRef } from "react";
import { useServerInsertedHTML } from "next/navigation";
import { applyTheme, readPreference } from "@/lib/theme-dom";

// Runs before the first paint, so a reader who chose dark never sees a flash of
// the light theme. It mirrors resolveTheme() in src/lib/theme.ts, which it
// cannot import: this is a plain script in the document head.
const THEME_SCRIPT = `(function(){var t="system";try{var v=localStorage.getItem("anamnesis-theme");if(v==="light"||v==="dark")t=v;}catch(e){}var dark=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",dark?"dark":"light");})();`;

/**
 * Sets the theme on every page. The script is put in the server's HTML only, never rendered by React: when React
 * has to rebuild the whole document in the browser (a note, board or collection that does not exist), a script it
 * renders does not run, and <html> comes back without `data-theme`, so without any colours. The effect covers that
 * case: it sets the theme again, before the paint, each time the layout mounts.
 */
export function ThemeScript({ nonce }: { nonce?: string }) {
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
  });
  useLayoutEffect(() => applyTheme(readPreference()), []);
  return null;
}
