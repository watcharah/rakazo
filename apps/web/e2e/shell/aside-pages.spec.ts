import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  rpc,
  signup,
} from "../helpers/helpers";

test("pages save under their bot and reopen for editing", async ({ page }, testInfo) => {
  await signup(page, `desktop-page-${Date.now()}@rakazo.test`, "password12", "Page Sample");
  await completeOnboarding(page);
  await page.getByRole("button", { name: "Open side panel", exact: true }).click();
  const panel = page.getByTestId("desktop-aside");
  await expect(panel.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Enter a URL", exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "New page", exact: true }).click();
  await panel.getByRole("button", { name: "Expand panel", exact: true }).click();
  await captureScreenshot(page, testInfo, "desktop-page-empty");
  await panel.getByRole("textbox", { name: "Page title", exact: true }).fill("Project notes");
  await panel
    .getByRole("textbox", { name: "Page content", exact: true })
    .fill("A plan shared with this bot.");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("tab", { name: "Project notes" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await captureScreenshot(page, testInfo, "desktop-page-saved");
  await panel.getByRole("button", { name: "Close tab", exact: true }).click();
  await panel.getByRole("button", { name: "Close panel", exact: true }).click();
  await page.getByTestId("bot-settings-trigger").click();
  await page
    .getByTestId("bot-pages")
    .getByRole("button", { name: /Project notes/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Edit page", exact: true }).click();
  await expect(panel.getByRole("textbox", { name: "Page content", exact: true })).toContainText(
    "A plan shared with this bot.",
  );
});

test("a saved page can be read beside the chat and expanded again", async ({ page }, testInfo) => {
  await signup(page, `aside-reader-${Date.now()}@rakazo.test`, "password12", "Reader Sample");
  await completeOnboarding(page);
  await rpc(page, "pages/createDocument", {
    botId: activeBotId(page),
    title: "Reading notes",
    document: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Read beside the chat." }] }],
    },
  });
  await page.getByTestId("bot-settings-trigger").click();
  await page
    .getByTestId("bot-pages")
    .getByRole("button", { name: /^Reading notes/ })
    .click();
  const fullScreen = page.getByTestId("page-view");
  await expect(fullScreen).not.toBeVisible();
  const panel = page.getByTestId("desktop-aside");
  const body = panel
    .locator('iframe[title="Reading notes"]')
    .contentFrame()
    .locator("iframe")
    .contentFrame()
    .locator("body");
  await expect(body).toContainText("Read beside the chat.");
  await expect(panel.getByRole("button", { name: "Share", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Review page", exact: true })).toBeVisible();
  await expect(page.getByTestId("side-panel")).not.toHaveAttribute("data-overlay");
  await captureScreenshot(page, testInfo, "page-reader-aside");
  await panel.getByRole("button", { name: "Expand panel", exact: true }).click();
  await expect(page.getByTestId("side-panel")).toHaveAttribute("data-overlay", "true");
  await panel.getByRole("button", { name: "Restore panel", exact: true }).click();
  await expect(page.getByTestId("side-panel")).not.toHaveAttribute("data-overlay");
  await expect(body).toContainText("Read beside the chat.");
});
