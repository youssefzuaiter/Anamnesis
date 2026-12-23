import { NAV_GROUPS } from "@/components/nav-items";
import { TRASH_KINDS } from "@/lib/domain";

/** The part of the app an address belongs to, so a missing item can lead back to its own list; null when it is in none. */
export function sectionFor(pathname: string): { href: string; label: string } | null {
  const first = `/${pathname.split("/")[1] ?? ""}`;
  const item = first === "/" ? undefined : NAV_GROUPS.flatMap((group) => group.items).find((entry) => entry.href === first);
  return item ? { href: item.href, label: item.label } : null;
}

/** Whether what is deleted from this list goes to the trash (events, boards, collections and others are deleted outright). */
export function hasTrash(href: string): boolean {
  return TRASH_KINDS.some((kind) => href === `/${kind}s`);
}
