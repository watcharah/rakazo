import type { RakazoDesktopDevice } from "@rakazo/contracts";
import { desktop } from "../desktop-state.js";
import type { IpcCaller } from "../ipc/ipc.js";
import { handleIpc, sentFrom } from "../ipc/ipc.js";
import { remoteServerOrigin } from "../windows/app-window.js";
import { deviceName } from "./user-device.js";

export function registerUserDeviceIpc() {
  const remoteDeviceOrigin = (event: IpcCaller) =>
    sentFrom("app", event) ? remoteServerOrigin() : null;
  const deviceState = async (origin: string | null): Promise<RakazoDesktopDevice | null> => {
    const state = origin === null ? null : desktop.userDevices?.state(origin);
    return state ? { ...state, name: await deviceName() } : null;
  };
  handleIpc("desktop.device.state", (event) => deviceState(remoteDeviceOrigin(event)));
  handleIpc("desktop.device.setAllowed", async (event, allowed) => {
    const origin = remoteDeviceOrigin(event);
    if (origin === null || typeof allowed !== "boolean") return null;
    await desktop.userDevices?.setAllowed(origin, allowed);
    return deviceState(remoteDeviceOrigin(event));
  });
}
