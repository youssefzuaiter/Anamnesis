import { expect, test } from "@playwright/test";

/**
 * The theme is an attribute on <html> that a script sets before the first paint. A page for something that does
 * not exist is rebuilt by React in the browser, where that script never runs again (ROADMAP item 75).
 */
const MISSING = "00000000-0000-4000-8000-000000000000";

for (const choice of ["light", "dark"] as const) {
  test(`a missing note, board or collection keeps the ${choice} theme and logs no script error`, async ({ page }) => {
    // The opposite of the choice, so following the system by mistake is caught too.
    await page.emulateMedia({ colorScheme: choice === "dark" ? "light" : "dark" });
    await page.addInitScript((value) => localStorage.setItem("anamnesis-theme", value), choice);
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("404")) errors.push(message.text());
    });

    for (const path of [`/notes/${MISSING}`, `/canvas/${MISSING}`, `/collections/${MISSING}`]) {
      await page.goto(path);
      await expect(page.getByText("This page could not be found")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", choice);
    }
    expect(errors).toEqual([]);
  });
}

test("the theme is set by the page itself, before React starts", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("anamnesis-theme", "dark"));
  // With every script file blocked, only the inline script in the document can set it.
  await page.route("**/_next/static/**/*.js*", (route) => route.abort());
  await page.goto("/notes", { waitUntil: "commit" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.head.querySelectorAll("script:not([src])").length)).toBeGreaterThan(0);
});
