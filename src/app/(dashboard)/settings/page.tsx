import { RestoreForm } from "@/components/restore-form";
import { NOT_RESTORED } from "@/lib/restore";
import Link from "next/link";
import { auth } from "@/auth";
import { requireUserId } from "@/lib/session";
import { getProfile } from "@/repositories/profile-repository";
import { ProfileForm } from "@/components/profile-form";
import { VaultSyncCard } from "@/components/vault-sync-card";
import { previewVaultSyncAction, runVaultSyncAction, stopVaultSyncAction } from "@/actions/vault-sync";
import { vaultSyncStatus } from "@/services/vault-sync-service";
import { CalendarFeedCard } from "@/components/calendar-feed-card";
import { ReindexButton } from "@/components/reindex-button";
import { getFeedLinkStatus } from "@/services/calendar-feed-service";
import { PushRemindersCard } from "@/components/push-reminders-card";
import { getPushSettings } from "@/services/reminder-push-service";
import { TwoFactorCard } from "@/components/two-factor-card";
import { twoFactorStatus } from "@/services/two-factor-service";
import { GuideCard } from "@/components/guide-card";
import { getGuideState, getSampleView } from "@/services/guide-service";
import { AreasCard } from "@/components/areas-card";
import { parseAreas } from "@/lib/areas";
import { CardScheduleCard } from "@/components/card-schedule-card";
import { parseCardSchedule } from "@/lib/fsrs";
import { SessionsCard } from "@/components/sessions-card";
import { listSessions } from "@/services/session-service";

export const metadata = { title: "Settings · Anamnesis" };

// The server's own days and clock, like every date on the page; see CalendarFeedCard.
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function SettingsPage() {
  const userId = await requireUserId();
  const [profile, session, feed, pushSettings, twoFactor, devices, sync, sample] = await Promise.all([
    getProfile(userId),
    auth(),
    getFeedLinkStatus(userId),
    getPushSettings(userId),
    twoFactorStatus(userId),
    auth().then((current) => listSessions(userId, current?.sessionId ?? null)),
    vaultSyncStatus(userId),
    getGuideState(userId).then((guide) => getSampleView(userId, guide.sample)),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-text">
          Settings
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          Signed in as {session?.user?.email ?? "your account"}.
        </p>
      </header>

      <AreasCard initial={parseAreas(profile.areas)} />
      <div className="mt-4"><CardScheduleCard initial={parseCardSchedule(profile.cardSchedule)} /></div>
      <div className="mt-4"><GuideCard sample={sample} /></div>
      <p className="mt-2 text-[13px] text-text-muted">Need a strong password for anything? <Link href="/password" className="font-semibold text-accent-ink hover:underline">Open the password generator</Link>.</p>
      <p className="mt-1 text-[13px] text-text-muted">A signature for forms? <Link href="/signature" className="font-semibold text-accent-ink hover:underline">Draw and keep one</Link>.</p>

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Profile
      </h2>
      <ProfileForm
        initial={{
          university: profile.university,
          program: profile.program,
          studentId: profile.studentId,
        }}
      />

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Two-factor sign-in
      </h2>
      <TwoFactorCard enabled={twoFactor.enabled} recoveryCodesLeft={twoFactor.recoveryCodesLeft} />

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Signed-in devices
      </h2>
      <SessionsCard
        sessions={devices.map((device) => ({
          id: device.id,
          device: device.device,
          current: device.current,
          lastActive: when.format(device.lastSeenAt),
          signedIn: when.format(device.createdAt),
        }))}
      />

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Your data
      </h2>
      <div className="flex flex-col gap-2 rounded-xl border border-border-subtle bg-surface p-4 text-sm">
        <div>
          <a href="/api/export" className="text-accent hover:underline">
            Download my data as JSON
          </a>
          <p className="mt-1 text-xs text-text-muted">
            Your notes and their versions, tasks, projects, goals, courses and grades, flashcards, events, links,
            assistant conversations and calendar feeds. Attachment files and calendar feed addresses are not in the
            file (the addresses are secrets, and the files are in the backup); deleted items and the search index are
            not either.
          </p>
        </div>
        <div>
          <a href="/api/export/vault" className="text-accent hover:underline">
            Download my notes as a Markdown vault (.zip)
          </a>
          <p className="mt-1 text-xs text-text-muted">
            One Markdown file for each note, with its attachments beside them and your{" "}
            <code className="font-mono">[[links]]</code> as they are, so Obsidian opens it as a vault. Restore from one
            under{" "}
            <Link href="/notes/import" className="text-accent underline underline-offset-2">
              Import notes
            </Link>
            . Only notes and their attachments are in it: tasks, events, flashcards, grades, earlier versions and deleted
            items are not, and the JSON file and the backup hold what a vault leaves out.
          </p>
        </div>
        <Link href="/trash" className="text-accent hover:underline">
          Restore deleted notes, tasks and projects
        </Link>
        <Link href="/focus" className="text-accent hover:underline">
          Focus tracking and its history
        </Link>
        <Link href="/audit" className="text-accent hover:underline">
          Review what the assistant proposed and what you approved
        </Link>
      </div>

      <div className="mt-6">
        {sync.folder ? (
          <VaultSyncCard linked={sync.linked} preview={previewVaultSyncAction} run={runVaultSyncAction} stop={stopVaultSyncAction} />
        ) : (
          <section aria-label="Folder sync" className="rounded-lg border border-border bg-surface p-4">
            <h2 className="text-sm font-semibold text-text">Folder sync (Obsidian)</h2>
            <p className="mt-1 text-xs text-text-muted">
              Off. To keep a folder of Markdown files in step with your notes, point the server at it: see “Obsidian folder sync” in ops/README.md.
            </p>
          </section>
        )}
      </div>

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Restore from a JSON export
      </h2>
      <RestoreForm notRestored={Object.values(NOT_RESTORED)} />

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Calendar feed
      </h2>
      <CalendarFeedCard
        active={feed.active}
        createdLabel={feed.createdAt ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(feed.createdAt) : null}
      />

      <PushRemindersCard
        configured={Boolean(process.env.NTFY_URL?.trim() && process.env.NTFY_TOKEN?.trim())}
        serverAddress={process.env.NTFY_PUBLIC_URL?.trim() || null}
        initial={pushSettings}
      />

      <h2 className="mb-2 mt-6 text-xs font-semibold text-text-faint">
        Search index
      </h2>
      <div className="rounded-xl border border-border-subtle bg-surface p-4">
        <p className="mb-3 text-sm text-text-muted">
          Indexing happens as you write, but a save made while the local model
          was stopped leaves that item out of semantic search until it is saved
          again. Rebuilding re-embeds everything you own.
        </p>
        <ReindexButton />
      </div>
    </div>
  );
}
