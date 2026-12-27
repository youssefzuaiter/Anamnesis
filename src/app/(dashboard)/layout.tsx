import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getSessionUserId } from "@/lib/session";
import { CommandPalette } from "@/components/command-palette";
import { getAskIdeas, getGuideState } from "@/services/guide-service";
import { AppSidebar } from "@/components/app-sidebar";
import { BrandLockup } from "@/components/brand";
import { MenuProvider } from "@/components/menu-provider";
import { MenuGuest } from "@/components/menu-guest";
import { CommandPaletteButton } from "@/components/command-palette-trigger";
import { MobileNav } from "@/components/mobile-nav";
import { TimerProvider } from "@/components/timer-provider";
import { TimerChip } from "@/components/timer-chip";
import { ShortcutsProvider } from "@/components/shortcuts-provider";
import {
  AssistantDockProvider,
  AssistantPanel,
  AssistantToggle,
} from "@/components/assistant-dock";
import { countDueBy } from "@/repositories/task-repository";
import { getHiddenPages } from "@/repositories/menu-repository";
import { countDue } from "@/repositories/flashcard-repository";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  const userId = await getSessionUserId();
  const session = await auth();
  if (!userId || !session?.user) redirect("/login");

  const displayName = session.user.name ?? session.user.email ?? "Account";
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const [tasks, cards, hidden, { areas, ideas }] = await Promise.all([
    countDueBy(userId, endOfToday),
    countDue(userId, now),
    getHiddenPages(userId),
    getGuideState(userId).then(async ({ areas, sample }) => ({ areas, ideas: await getAskIdeas(userId, sample) })),
  ]);
  const badges = { tasks, cards };

  return (
    <AssistantDockProvider>
      <ShortcutsProvider>
        <TimerProvider>
        <MenuProvider areas={areas} hidden={hidden}>
        <a
          href="#main"
          className="sr-only z-50 rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-text focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        >
          Skip to content
        </a>
        <div className="flex min-h-dvh flex-1 print:block print:min-h-0">
          <AppSidebar displayName={displayName} badges={badges} />

          <div className="flex min-w-0 flex-1 flex-col print:block">
            <header data-chrome className="flex min-h-14 items-center print:hidden justify-between gap-3 px-4 sm:justify-end sm:px-8">
              <Link href="/" aria-label="Anamnesis, go to Today" className="sm:hidden">
                <BrandLockup height={40} />
              </Link>
              <div className="flex min-w-0 items-center gap-3">
                <TimerChip />
                <div className="hidden sm:block">
                  <AssistantToggle variant="bar" />
                </div>
                <CommandPaletteButton />
              </div>
            </header>
            {/* min-w-0 lets this flex item shrink below its content width; without it
                an overflow-x-auto child cannot clip and the whole page scrolls. The
                bottom padding on a phone clears the fixed tab bar. */}
            <main
              id="main"
              className="min-w-0 flex-1 px-4 pb-32 pt-2 sm:px-8 sm:pb-12 lg:px-10 print:p-0"
            >
              <MenuGuest />
              {children}
            </main>
          </div>

          <AssistantPanel ideas={ideas} />
        </div>
        <AssistantToggle variant="fab" />
        <MobileNav badges={badges} />
        <CommandPalette />
        </MenuProvider>
        </TimerProvider>
      </ShortcutsProvider>
    </AssistantDockProvider>
  );
}
