// The simpler menu (ROADMAP item 84): the menu with the pages a person hid left out. Pure rules, no Prisma.
//
// Hiding is only about the menu. A hidden page keeps its address, its keyboard shortcut and its place in the command palette, and it is
// listed again for as long as it is open. An area that is switched off (lib/areas.ts) is a separate reason for a page not to be listed.

import { ASSISTANT, NAV_GROUPS, isActive, type NavGroup, type NavItem } from "@/components/nav-items";
import { navGroupsFor, type Areas } from "@/lib/areas";

const ALWAYS = ["/", "/settings"];
const ESSENTIALS = ["/notes", "/search", "/tasks", "/calendar"];
/** The phone's bar: these first, then the next pages in the menu's order. Upkeep pages never take a place in it. */
const BAR_FIRST = ["/", "/notes", "/tasks", "/calendar"];
const NEVER_IN_BAR = ["/audit", "/trash", "/settings"];
const BAR_SIZE = 4;

const pages = (groups: NavGroup[]) => groups.flatMap((group) => group.items);

export const CAN_HIDE: readonly string[] = pages(NAV_GROUPS).map((item) => item.href).filter((href) => !ALWAYS.includes(href));

/** The stored list, without anything that is not a page that can be hidden. */
export function parseHidden(raw: unknown): string[] {
  return Array.isArray(raw) ? CAN_HIDE.filter((href) => raw.includes(href)) : [];
}

export type Menu = {
  groups: NavGroup[];
  /** The phone's bar, and what is under More beside it. */
  tabs: NavItem[];
  more: NavItem[];
  /** The hidden page that is open now, listed only while it is. */
  guest: NavItem | null;
};

export function menuFor(areas: Areas, hidden: readonly string[], pathname: string): Menu {
  const possible = navGroupsFor(areas);
  const guest = pages(possible).find((item) => hidden.includes(item.href) && isActive(pathname, item.href)) ?? null;
  const groups = possible
    .map((group) => ({ ...group, items: group.items.filter((item) => item === guest || !hidden.includes(item.href)) }))
    .filter((group) => group.items.length > 0);
  const listed = pages(groups);

  const forBar = listed.filter((item) => item !== guest && !NEVER_IN_BAR.includes(item.href));
  const tabs = [
    ...BAR_FIRST.flatMap((href) => forBar.filter((item) => item.href === href)),
    ...forBar.filter((item) => !BAR_FIRST.includes(item.href)),
  ].slice(0, BAR_SIZE);
  return { groups, tabs, more: [ASSISTANT, ...listed.filter((item) => !tabs.includes(item))], guest };
}

/** How much of the menu shows, out of what the account's areas allow. */
export function menuCount(areas: Areas, hidden: readonly string[]): { shown: number; total: number; hidden: number } {
  const possible = pages(navGroupsFor(areas));
  const gone = possible.filter((item) => hidden.includes(item.href)).length;
  return { shown: possible.length - gone, total: possible.length, hidden: gone };
}

/** What stays hidden whatever a quick button does: a choice about a page the account's areas do not show, so the person cannot see it change. */
const outOfSight = (areas: Areas, hidden: readonly string[]) => {
  const possible = pages(navGroupsFor(areas)).map((item) => item.href);
  return hidden.filter((href) => !possible.includes(href));
};

export function showEverything(areas: Areas, hidden: readonly string[]): string[] {
  return outOfSight(areas, hidden);
}

export function onlyEssentials(areas: Areas, hidden: readonly string[]): string[] {
  const possible = pages(navGroupsFor(areas)).map((item) => item.href);
  return [...outOfSight(areas, hidden), ...CAN_HIDE.filter((href) => possible.includes(href) && !ESSENTIALS.includes(href))];
}
