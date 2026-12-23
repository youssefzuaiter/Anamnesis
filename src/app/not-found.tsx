import Link from "next/link";
import { BrandLockup } from "@/components/brand";
import { MissingPage } from "@/components/missing-page";

export const metadata = { title: "Not found · Anamnesis" };

/** An address that is no page of the app. It stands alone: the visitor may not be signed in. */
export default function NotFound() {
  return (
    <div className="flex-1 px-4 py-6 sm:px-8">
      <Link href="/" aria-label="Anamnesis, go to Today" className="block w-fit">
        <BrandLockup height={48} />
      </Link>
      <main>
        <MissingPage />
      </main>
    </div>
  );
}
