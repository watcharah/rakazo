import type { AdapterContext } from "@rakazo/adapter-kit";
import { expect, it, vi } from "vitest";
import { FakeBrowserProvider } from "../../browser/fake-browser.js";
import type { HostComputerRequest } from "./host-computer-protocol.js";
import { withPanelBrowser } from "./panel-browser-provider.js";
import type { UserDeviceGateway } from "./user-device-protocol.js";

const context: AdapterContext = {
  operationId: "operation",
  traceId: "trace",
  spaceId: "space-a",
  userId: "owner",
  runId: "run-a",
  signal: new AbortController().signal,
};

function fixture() {
  const requests: Array<{ owner: string; deviceId?: string; request: HostComputerRequest }> = [];
  let offline = false;
  const devices: UserDeviceGateway = {
    connected: async () => null,
    list: async () => [],
    pairedSince: async () => null,
    async *request<T>(
      owner: string,
      request: HostComputerRequest,
      _signal: AbortSignal,
      deviceId?: string,
    ) {
      requests.push({ owner, deviceId, request });
      if (offline) throw new Error("Device disconnected");
      yield {
        ok: true,
        url: "https://example.test",
        title: "Panel page",
        tree: '- button "Search" [e1]',
        elements: [{ ref: "e1", role: "button", name: "Search" }],
      } as T;
    },
  };
  const fallback = new FakeBrowserProvider();
  const navigate = vi.spyOn(fallback, "navigate");
  const provider = withPanelBrowser(fallback, {
    devices,
    owner: "owner",
    spaceId: "space-a",
    botId: "bot-a",
    deviceId: () => "device-a",
  });
  return {
    provider,
    navigate,
    requests,
    disconnect: () => {
      offline = true;
    },
  };
}

it("runs navigation in the bound desktop with the run's scope", async () => {
  const f = fixture();
  const target = await f.provider.target!(context);
  const result = await f.provider.navigate(target!, { url: "https://example.test" }, context);
  expect(result.title).toBe("Panel page");
  expect(f.requests).toEqual([
    {
      owner: "owner",
      deviceId: "device-a",
      request: {
        method: "pageBrowser",
        botId: "bot-a",
        spaceId: "space-a",
        runId: "run-a",
        command: { command: "navigate", url: "https://example.test", downloads: undefined },
      },
    },
  ]);
  expect(f.navigate).not.toHaveBeenCalled();
});

it("reports a disconnected desktop without opening a different browser", async () => {
  const f = fixture();
  const target = await f.provider.target!(context);
  f.disconnect();
  const result = await f.provider.navigate(target!, { url: "https://example.test" }, context);
  expect(result.error).toContain("Device disconnected");
  expect(f.navigate).not.toHaveBeenCalled();
});
