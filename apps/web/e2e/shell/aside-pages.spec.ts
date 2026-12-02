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

test("a bot's JSX Page can be edited visually and reopened without changing its layout", async ({
  page,
}, testInfo) => {
  await signup(page, `page-text-${Date.now()}@rakazo.test`, "password12", "Page Reader");
  await completeOnboarding(page);
  const title = "Project overview";
  const source = `export default function Overview() { return <Page title="Project overview"><Grid columns={2}><Section heading="Plan"><p>First draft</p></Section><Section heading="Notes"><p>Keep this card</p></Section></Grid></Page>; }`;
  const composer = page.getByRole("combobox", { name: /^Message/ });
  await composer.fill(`call save_page with ${JSON.stringify({ title, source })}\nthen say Done.`);
  await composer.press("Enter");
  const card = page.getByTestId("page-card");
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  await card.getByRole("button", { name: `Open ${title}` }).click();
  const panel = page.getByTestId("desktop-aside");
  await panel.getByRole("button", { name: "Edit page", exact: true }).click();
  const frame = panel
    .locator(`iframe[title="${title}"]`)
    .contentFrame()
    .locator("iframe")
    .contentFrame();
  await frame.getByText("First draft", { exact: true }).click();
  await frame.getByRole("textbox", { name: "Page text", exact: true }).fill("Revised plan");
  await captureScreenshot(page, testInfo, "jsx-page-editing");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByTestId("page-text-editor")).not.toBeVisible();
  await expect(frame.getByText("Revised plan", { exact: true })).toBeVisible();
  await expect(frame.locator(".rk-grid > .rk-section")).toHaveCount(2);
  await expect(frame.getByText("Keep this card", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Edit page", exact: true }).click();
  await frame.getByText("Revised plan", { exact: true }).click();
  await frame.getByRole("textbox", { name: "Page text", exact: true }).fill("Discard this edit");
  await panel.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(frame.getByText("Revised plan", { exact: true })).toBeVisible();
  await captureScreenshot(page, testInfo, "jsx-page-edited");
});
