import { BrandLockup } from "@/components/brand";
import { FailedPage, type PageErrorProps } from "@/components/failed-page";

/** The failure page with no navigation around it, for when the navigation itself, or everything, could not be drawn. */
export function FailedAlone(props: PageErrorProps) {
  return (
    <div className="flex-1 px-4 py-6 sm:px-8">
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load: moving between pages may be what broke */}
      <a href="/" aria-label="Anamnesis, go to Today" className="block w-fit">
        <BrandLockup height={48} />
      </a>
      <main>
        <FailedPage {...props} />
      </main>
    </div>
  );
}
