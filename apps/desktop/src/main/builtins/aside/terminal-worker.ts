import os from "node:os";
import { spawn } from "node-pty";

const port = process.parentPort;
const shell =
  process.platform === "win32"
    ? process.env.ComSpec || "cmd.exe"
    : os.userInfo().shell || "/bin/sh";
const terminal = spawn(shell, process.platform === "win32" ? [] : ["-l"], {
  name: "xterm-256color",
  cols: 80,
  rows: 24,
  cwd: os.homedir(),
  env: process.env,
});

terminal.onData((data) => port.postMessage({ type: "output", data }));
terminal.onExit(() => port.postMessage({ type: "exit" }));
port.on("message", ({ data }) => {
  switch (data.type) {
    case "write":
      terminal.write(data.data);
      break;
    case "resize":
      terminal.resize(data.cols, data.rows);
      break;
    case "pause":
      terminal.pause();
      break;
    case "resume":
      terminal.resume();
      break;
  }
});
port.postMessage({ type: "ready" });
