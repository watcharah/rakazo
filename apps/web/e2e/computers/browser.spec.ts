import { expect, test } from "@playwright/test";
import { captureScreenshot, completeOnboarding, signup } from "../helpers/helpers";

test("the chat opens the bot's browser inside Rakazo without taking control", async ({
  page,
}, testInfo) => {
  await signup(page, `browser-${Date.now()}@rakazo.test`, "password12", "Browser");
  await completeOnboarding(page);
  const opened = page.waitForResponse("**/rpc/computer/openBrowser");
  await page.getByRole("button", { name: "Open browser", exact: true }).click();
  expect((await opened).ok()).toBe(true);
  const chrome = page.getByTestId("computer-chrome");
  await expect(chrome).toBeVisible();
  await expect(chrome.getByRole("button", { name: "Take control", exact: true })).toBeVisible();
  await expect(page.getByTitle("Bot screen", { exact: true })).toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute("data-theme", value),
      theme,
    );
    await captureScreenshot(page, testInfo, `browser-embedded-${theme}`);
  }
  await page.getByRole("button", { name: "Close computer", exact: true }).click();
  await expect(page.getByTestId("open-browser")).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
});
