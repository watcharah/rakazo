// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: String.raw }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./page-reader", () => ({ default: () => <div>Page body</div> }));

import AsidePanel from "./aside-panel";

it("opens one saved page tab when StrictMode replays the open request", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <AsidePanel
            visible
            botId="bot-a"
            storageKey="request-replay"
            expanded={false}
            onExpand={() => {}}
            onClose={() => {}}
            pages={{
              request: { pageId: "page-a", title: "Notes", mode: "read" },
              consumed: vi.fn(),
              open: vi.fn(),
            }}
          />
        </StrictMode>,
      ),
    );
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});
