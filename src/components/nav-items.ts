import type { IconName } from "@/components/icons";

export type NavBadges = { tasks: number; cards: number };

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  badge?: keyof NavBadges;
};

export type NavGroup = { label: string | null; items: NavItem[] };

// Grouped by what you are doing rather than listed flat: fifteen undifferentiated
// links were the old sidebar's main problem. The assistant is not here; it is
// a panel on every screen (⌘J), and its history page is linked from that panel.
// Unbuilt routes are deliberately absent rather than linked as dead ends.
export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [{ href: "/", label: "Today", icon: "today" }] },
  {
    label: "Capture and recall",
    items: [
      { href: "/notes", label: "Notes", icon: "notes" },
      { href: "/collections", label: "Collections", icon: "collections" },
      { href: "/canvas", label: "Canvas", icon: "canvas" },
      { href: "/search", label: "Search", icon: "search" },
    ],
  },
  {
    label: "Plan",
    items: [
      { href: "/tasks", label: "Tasks", icon: "tasks", badge: "tasks" },
      { href: "/calendar", label: "Calendar", icon: "calendar" },
      { href: "/plan", label: "Plan my week", icon: "calendar" },
      { href: "/projects", label: "Projects", icon: "projects" },
      { href: "/goals", label: "Goals", icon: "goals" },
    ],
  },
  {
    label: "Study",
    items: [
      { href: "/courses", label: "Courses", icon: "courses" },
      { href: "/cards", label: "Cards", icon: "cards", badge: "cards" },
      { href: "/review", label: "Review", icon: "review" },
      { href: "/stats", label: "Stats", icon: "stats" },
      { href: "/references", label: "References", icon: "references" },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/focus", label: "Focus", icon: "focus" },
      { href: "/audit", label: "Audit trail", icon: "audit" },
      { href: "/trash", label: "Trash", icon: "trash" },
      { href: "/settings", label: "Settings", icon: "settings" },
    ],
  },
];

/** Not in the sidebar (see above), but a page of its own: under More on a phone, and in the command palette. */
export const ASSISTANT: NavItem = { href: "/ai", label: "Assistant", icon: "assistant" };

/** `/` is only active on itself; every other section owns its subpaths. */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
