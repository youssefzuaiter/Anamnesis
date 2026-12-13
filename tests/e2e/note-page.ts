import { expect, type Page } from "@playwright/test";

/** The note page keeps everything about a note under tabs, and its occasional actions under More. A click before React has hydrated does nothing, so both retry. */
export async function openNoteTab(page: Page, name: "Links" | "Cards" | "Tools" | "Files"): Promise<void> {
  const tab = page.getByRole("tab", { name: new RegExp(`^${name}`) });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass();
}

export async function openNoteMore(page: Page): Promise<void> {
  const button = page.getByRole("group", { name: "Note actions" }).getByRole("button", { name: "More" });
  await expect(async () => {
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true", { timeout: 500 });
  }).toPass();
}
