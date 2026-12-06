import type {
  AdapterContext,
  BrowserProvider,
  ComputerRef,
  PageBrowserResult,
} from "@rakazo/adapter-kit";
import { ComputerBrowserProvider } from "../screens/computer-browser.js";
import type { UserDeviceGateway } from "./user-device-protocol.js";

/** A turn stays on its chosen device, including across approval resumes and disconnects. */
export function withPanelBrowser(
  fallback: BrowserProvider,
  input: {
    devices: UserDeviceGateway;
    owner: string;
    botId: string;
    spaceId: string;
    deviceId: () => string | null | undefined;
  },
): BrowserProvider {
  const target = (): ComputerRef | undefined => {
    const deviceId = input.deviceId();
    return deviceId
      ? {
          id: `panel:${deviceId}:${input.botId}`,
          botId: input.botId,
          kind: "panel-browser",
          providerRef: deviceId,
        }
      : undefined;
  };
  const native = new ComputerBrowserProvider({
    liveDriver: async (_computer, command, context) => {
      const deviceId = input.deviceId();
      if (!deviceId) throw new Error("The panel browser is not connected.");
      let result: PageBrowserResult | undefined;
      for await (const value of input.devices.request<PageBrowserResult>(
        input.owner,
        {
          method: "pageBrowser",
          botId: input.botId,
          spaceId: input.spaceId,
          runId: context.runId,
          command,
        },
        context.signal,
        deviceId,
      ))
        result = value;
      if (!result) throw new Error("The panel browser did not answer. Check it before retrying.");
      return result;
    },
  });
  const provider = (computer: ComputerRef) => (computer.id === target()?.id ? native : fallback);
  return {
    describe: () => {
      const descriptor = fallback.describe();
      return target()
        ? { ...descriptor, capabilities: { ...descriptor.capabilities, page: true, refs: true } }
        : descriptor;
    },
    target: async (_context: AdapterContext) => target(),
    navigate: (computer, request, context) =>
      provider(computer).navigate(computer, request, context),
    snapshot: (computer, request, context) =>
      provider(computer).snapshot(computer, request, context),
    act: (computer, request, context) => provider(computer).act(computer, request, context),
    purchaseCheck: (computer, request, context) =>
      provider(computer).purchaseCheck?.(computer, request, context) ??
      Promise.resolve({ purchase: null }),
  };
}
