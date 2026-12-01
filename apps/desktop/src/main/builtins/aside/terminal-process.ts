import path from "node:path";
import { requestDeadline, withAbort } from "@rakazo/core";
import { utilityProcess } from "electron";

/** The native PTY lives outside the app process, so a native failure cannot close the app. */
export function startTerminal(onOutput: (data: string) => void, onExit: () => void) {
  const child = utilityProcess.fork(path.join(import.meta.dirname, "terminal-worker.cjs"), [], {
    stdio: "ignore",
    serviceName: "Rakazo terminal",
    execArgv: [],
  });
  const ready = new Promise<boolean>((resolve) => {
    child.on("message", (message: unknown) => {
      if (!message || typeof message !== "object" || !("type" in message)) return;
      if (message.type === "ready") resolve(true);
      if (message.type === "output" && "data" in message && typeof message.data === "string")
        onOutput(message.data);
      if (message.type === "exit") child.kill();
    });
    child.once("exit", () => {
      resolve(false);
      onExit();
    });
  });
  return {
    child,
    async ready() {
      const timeout = requestDeadline(10_000, "Local terminal startup timed out");
      try {
        return await withAbort(ready, timeout.signal);
      } catch (error) {
        if (!timeout.signal.aborted) throw error;
        child.kill();
        return false;
      } finally {
        timeout.dispose();
      }
    },
  };
}
