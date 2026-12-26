"use client";

import { FailedAlone } from "@/components/failed-alone";
import type { PageErrorProps } from "@/components/failed-page";

/** Sign-in, capture, or the frame around the app's own pages failed (its counts come from the database). */
export default function RootError(props: PageErrorProps) {
  return <FailedAlone {...props} />;
}
