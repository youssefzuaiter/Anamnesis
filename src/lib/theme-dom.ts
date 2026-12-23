import { THEME_STORAGE_KEY, parseThemePreference, resolveTheme, type ThemePreference } from "@/lib/theme";

/** The browser half of the theme: reads the stored choice and writes `data-theme` on <html>. Call it only in the browser. */
export const SYSTEM_QUERY = "(prefers-color-scheme: dark)";

export function readPreference(): ThemePreference {
  try {
    return parseThemePreference(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    // Storage can be blocked (private windows, site data cleared). The theme
    // then simply follows the system, which is what it does by default.
    return "system";
  }
}

export function applyTheme(preference: ThemePreference) {
  const systemDark = window.matchMedia(SYSTEM_QUERY).matches;
  document.documentElement.setAttribute("data-theme", resolveTheme(preference, systemDark));
}
