// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { DesktopAsideEvent } from "@rakazo/contracts/builtins/aside";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Panel } from "../../pages/shell/right-panel-state";
import { useAsideBuiltin } from "./use-aside-builtin";

function Probe() {
  const [panel, setPanel] = useState<Panel>(null);
  const aside = useAsideBuiltin(
    { panel, setPanel },
    { userId: "user-a", spaceId: "space-a" },
    { id: "bot-a" },
    undefined,
    false,
  );
  return <output>{aside.panel?.active ? "open" : "closed"}</output>;
}

it("opens the panel for the active bot's native browser and ignores another Space", async () => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const listeners = new Set<(event: DesktopAsideEvent) => void>();
  const previous = window.rakazoDesktop;
  Object.assign(window, {
    rakazoDesktop: {
      aside: {
        onEvent: (listener: (event: DesktopAsideEvent) => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
    },
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const emit = async (spaceId: string) =>
    act(async () => {
      for (const listener of listeners)
        listener({
          type: "open-browser",
          id: "tab-a",
          botId: "bot-a",
          spaceId,
          url: "https://example.test",
          title: "Sample",
        });
    });
  try {
    await act(async () =>
      root.render(
        <I18nProvider i18n={i18n}>
          <Probe />
        </I18nProvider>,
      ),
    );
    await emit("space-b");
    expect(host.textContent).toBe("closed");
    await emit("space-a");
    expect(host.textContent).toBe("open");
  } finally {
    act(() => root.unmount());
    host.remove();
    window.rakazoDesktop = previous;
    vi.unstubAllGlobals();
  }
});
