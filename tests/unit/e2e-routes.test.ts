import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pageRoutes } from "../e2e/routes";

test("every page becomes an address: groups vanish and a parameter gets the made-up id", () => {
  const root = mkdtempSync(path.join(tmpdir(), "routes-"));
  try {
    for (const dir of ["(dash)", "(dash)/notes/[id]/history", "(auth)/login", "capture", "api/health"]) mkdirSync(path.join(root, dir), { recursive: true });
    for (const file of ["(dash)/page.tsx", "(dash)/notes/[id]/page.tsx", "(dash)/notes/[id]/history/page.tsx", "(auth)/login/page.tsx", "capture/page.tsx", "api/health/route.ts", "(dash)/layout.tsx"]) writeFileSync(path.join(root, file), "");
    assert.deepEqual(pageRoutes(root, "ID"), ["/", "/capture", "/login", "/notes/ID", "/notes/ID/history"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the app's own pages are found, the ones the old hand-written list missed included", () => {
  const routes = pageRoutes(path.join(process.cwd(), "src", "app"), "ID");
  for (const route of ["/", "/projects/ID", "/ai", "/canvas/ID", "/collections/new", "/plan", "/signature", "/courses/ID/print"]) assert.ok(routes.includes(route), route);
  assert.ok(routes.every((route) => !/[[\]()]/.test(route)), "no folder syntax is left in an address");
});
