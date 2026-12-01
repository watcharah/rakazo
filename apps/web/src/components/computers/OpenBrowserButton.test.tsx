// @vitest-environment jsdom

import { deferred } from "@rakazo/core/test-async";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";

const openBrowser = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock("../../lib/query/rpc", () => {
  const rpc = { computer: { openBrowser } };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));
vi.mock("@rakazo/ui-web", () => ({
  toast: { error: toastError },
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
}));
vi.mock("../IconTooltip", () => ({
  IconTooltip: ({ children }: { children: ReactNode }) => children,
}));

import { OpenBrowserButton } from "./OpenBrowserButton";

let container: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;
const openComputer = vi.fn<() => Promise<boolean>>();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createQueryRoot(container);
  openBrowser.mockResolvedValue({ ok: true });
  openComputer.mockResolvedValue(true);
  act(() => root.render(<OpenBrowserButton botId="bot-1" onOpenComputer={openComputer} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  openBrowser.mockReset();
  openComputer.mockReset();
  toastError.mockReset();
  vi.unstubAllGlobals();
});

const button = () => container.querySelector<HTMLButtonElement>('[aria-label="Open browser"]')!;

it("waits for the bot's screen to wake before opening its browser", async () => {
  const wake = deferred<boolean>();
  openComputer.mockReturnValue(wake.promise);
  await act(async () => button().click());
  expect(openComputer).toHaveBeenCalledExactlyOnceWith("bot-1");
  expect(openBrowser).not.toHaveBeenCalled();
  await act(async () => wake.resolve(true));
  expect(openBrowser).toHaveBeenCalledExactlyOnceWith({ botId: "bot-1" });
});

it("does not open a browser when the computer could not wake", async () => {
  openComputer.mockResolvedValue(false);
  await act(async () => button().click());
  expect(openBrowser).not.toHaveBeenCalled();
});

it("reports a browser launch failure and lets the person try again", async () => {
  openBrowser.mockRejectedValueOnce(new Error("Browser unavailable"));
  await act(async () => button().click());
  expect(toastError).toHaveBeenCalledOnce();
  expect(button().disabled).toBe(false);
  await act(async () => button().click());
  expect(openBrowser).toHaveBeenCalledTimes(2);
});
