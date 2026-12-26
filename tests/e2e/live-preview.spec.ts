import { test, expect, type Page } from "@playwright/test";

// All on the New note page and never saved: the preview is drawn from unsaved text, and saving would wait for the model.

const main = (page: Page) => page.locator("main");
const field = (page: Page) => page.locator('textarea[name="content"]');
const preview = (page: Page) => main(page).getByRole("region", { name: "Preview" });
const view = (page: Page, name: string) => main(page).getByRole("group", { name: "View" }).getByRole("button", { name, exact: true });
const caretLine = (page: Page) =>
  field(page).evaluate((el: HTMLTextAreaElement) => el.value.slice(0, el.selectionStart).split("\n").length);

async function open(page: Page, text: string) {
  await page.goto("/notes/new");
  // The preview only shows once the page runs, so what is typed after it is not lost to hydration.
  await expect(main(page).getByRole("group", { name: "View" })).toBeVisible();
  await expect(preview(page)).toBeVisible();
  await field(page).fill(text);
}

test("the preview reads as the note will, marks the part being written and names what is wrong", async ({ page }) => {
  const gone = `Never written ${Date.now()}`;
  await open(page, `## Plan\n\nThe **loss** is $x^2$, see [[${gone}]].\n\n- [ ] Read\n- [ ] Plot\n\n$$\n\\frac{1}{2\n$$`);
  await expect(preview(page).getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(preview(page).locator("strong")).toHaveText("loss");
  // Drawn once: without the maths styles the copy for screen readers shows as well.
  await expect(preview(page).locator(".katex-html").first()).toBeVisible();
  expect(await preview(page).locator(".katex-mathml").first().evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(2);

  const status = main(page).getByRole("status").filter({ hasText: "cannot be read" });
  await expect(status).toContainText("1 formula cannot be read");
  await status.getByRole("button", { name: `No note is called “${gone}” yet` }).click();
  await expect(field(page)).toBeFocused();
  expect(await caretLine(page)).toBe(3);
  await expect(preview(page).locator("[data-current]")).toContainText("The loss is");

  // Mended, the label goes.
  await field(page).fill("All good.");
  await expect(main(page).getByText("No problems found in this note.")).toBeVisible();
});

test("a press in the preview goes to its text, a link included, and a box is ticked in the text", async ({ page }) => {
  await open(page, "First\n\nSecond\n\n- [ ] Read\n- [ ] Plot\n\nA [site](https://example.com/)");
  await preview(page).getByText("Second").click();
  await expect(field(page)).toBeFocused();
  expect(await caretLine(page)).toBe(3);

  await preview(page).getByRole("checkbox", { name: "Plot" }).click();
  await expect(field(page)).toHaveValue(/- \[ \] Read\n- \[x\] Plot/);
  expect(await caretLine(page)).toBe(3);
  await expect(preview(page).getByRole("checkbox", { name: "Plot" })).toBeChecked();
  await expect(main(page).getByText("Up to date")).toBeVisible();
  await expect(preview(page).getByRole("checkbox", { name: "Plot" })).toBeChecked();
  await expect(preview(page).getByRole("checkbox", { name: "Read" })).not.toBeChecked();

  const link = preview(page).getByRole("link", { name: "site" });
  await link.click();
  expect(await caretLine(page)).toBe(8);

  // Unticked in the text, the box a person pressed follows. By now a followed link would have opened its tab.
  await field(page).fill((await field(page).inputValue()).replace("[x] Plot", "[ ] Plot"));
  await expect(preview(page).getByRole("checkbox", { name: "Plot" })).not.toBeChecked();
  expect(page.context().pages()).toHaveLength(1);
});

test("the two sides move together, and the outline goes to a heading", async ({ page }) => {
  const parts = Array.from({ length: 40 }, (_, i) => `## Part ${i + 1}\n\n${"Some words that wrap. ".repeat(12)}`);
  await open(page, parts.join("\n\n"));
  await expect(preview(page).getByRole("heading", { name: "Part 40" })).toBeAttached();

  await field(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(preview(page).getByRole("heading", { name: "Part 40" })).toBeInViewport();
  await field(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(preview(page).getByRole("heading", { name: "Part 1", exact: true })).toBeInViewport();

  await main(page).getByRole("button", { name: "Outline" }).click();
  await main(page).getByRole("navigation", { name: "Headings in this note" }).getByRole("button", { name: "Part 20" }).click();
  await expect(field(page)).toBeFocused();
  expect(await caretLine(page)).toBe(19 * 4 + 1);
  await expect(preview(page).getByRole("heading", { name: "Part 20" })).toBeInViewport();
});

test("views, the shortcut, the divider and full screen, remembered where they should be", async ({ page }) => {
  await open(page, "Words");
  await field(page).focus();
  // Side by side, then preview alone, then the text alone.
  const key = process.platform === "darwin" ? "Meta+e" : "Control+e";
  await page.keyboard.press(key);
  await expect(field(page)).toBeHidden();
  await expect(preview(page)).toBeFocused();
  await page.keyboard.press(key);
  await expect(preview(page)).toBeHidden();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("Words");

  await view(page, "Side by side").click();
  const divider = main(page).getByRole("separator", { name: "Width of the text" });
  await divider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(divider).toHaveAttribute("aria-valuenow", "55");
  const from = (await divider.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 2000, from.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "30");

  await main(page).getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("complementary").first()).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("complementary").first()).toBeVisible();

  await view(page, "Write").click();
  await page.reload();
  await expect(view(page, "Write")).toHaveAttribute("aria-pressed", "true");
  await view(page, "Side by side").click();
  await expect(divider).toHaveAttribute("aria-valuenow", "30");
  await view(page, "Preview").click();
  await page.reload();
  await expect(view(page, "Side by side")).toHaveAttribute("aria-pressed", "true");
});

test("on a phone one side shows at a time", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/notes/new");
  await expect(view(page, "Write")).toHaveAttribute("aria-pressed", "true");
  await expect(view(page, "Side by side")).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: "Full screen" })).toHaveCount(0);
  await field(page).fill("One\n\nTwo");
  await view(page, "Preview").click();
  await expect(field(page)).toBeHidden();
  await preview(page).getByText("Two").click();
  await expect(field(page)).toBeFocused();
  expect(await caretLine(page)).toBe(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("text over the limit is not sent to be drawn, and the preview comes back when it is shorter", async ({ page }) => {
  await open(page, "Words");
  await expect(preview(page).getByText("Words")).toBeVisible();
  let sent = 0;
  page.on("request", (request) => (sent += request.method() === "POST" ? 1 : 0));
  await field(page).fill("x".repeat(100_001));
  await expect(main(page).getByText("Too long to preview.")).toBeVisible();
  await expect(main(page).getByRole("alert")).toHaveCount(0);
  await field(page).fill("Short again");
  await expect(preview(page).getByText("Short again")).toBeVisible();
  expect(sent).toBe(1);
});

test("a preview that cannot be drawn says so and can be tried again", async ({ page }) => {
  await open(page, "Words");
  await expect(preview(page).getByText("Words")).toBeVisible();
  await page.route("**/notes/new", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await field(page).fill("Other words");
  await expect(main(page).getByRole("alert")).toContainText("could not be updated");
  await expect(field(page)).toHaveValue("Other words");
  await page.unroute("**/notes/new");
  await main(page).getByRole("button", { name: "Try again" }).click();
  await expect(preview(page).getByText("Other words")).toBeVisible();
});
