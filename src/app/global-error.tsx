"use client";

import { useLayoutEffect } from "react";
import { FailedAlone } from "@/components/failed-alone";
import type { PageErrorProps } from "@/components/failed-page";
import { applyTheme, readPreference } from "@/lib/theme-dom";
import "./globals.css";

/** The root layout itself failed. This replaces the whole document, so it brings its own styles and theme (and the system's font). */
export default function GlobalError(props: PageErrorProps) {
  useLayoutEffect(() => applyTheme(readPreference()), []);
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <title>Something went wrong · Anamnesis</title>
        <FailedAlone {...props} />
      </body>
    </html>
  );
}
