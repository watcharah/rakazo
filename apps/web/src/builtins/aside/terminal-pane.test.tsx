// @vitest-environment jsdom
import type { DesktopAside } from "@rakazo/contracts/builtins/aside";
import type { ReactNode } from "react";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: String.raw }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    textarea = document.createElement("textarea");
    loadAddon() {}
    open(host: HTMLElement) {
      host.append(this.textarea);
    }
    onData() {
      return { dispose() {} };
    }
    dispose() {
      this.textarea.remove();
    }
    focus() {}
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));

import TerminalPane from "./terminal-pane";

it("opens one terminal on the first click when StrictMode replays the mount", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const open = vi.fn(async () => true);
  const bridge = {
    open,
    close: vi.fn(async () => {}),
    onEvent: () => () => {},
  } as unknown as DesktopAside;
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <TerminalPane id="terminal-a" bridge={bridge} visible />
        </StrictMode>,
      ),
    );
    expect(open).toHaveBeenCalledExactlyOnceWith({ id: "terminal-a", kind: "terminal" });
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
