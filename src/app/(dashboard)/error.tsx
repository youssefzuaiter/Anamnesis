"use client";

import { FailedPage, type PageErrorProps } from "@/components/failed-page";

/** A page of the app that failed: said inside the app, with its navigation around it. */
export default function DashboardError(props: PageErrorProps) {
  return <FailedPage {...props} />;
}
