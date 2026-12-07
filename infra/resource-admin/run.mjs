import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("./", import.meta.url));
const passwordPath = fileURLToPath(new URL("./.local/admin-password", import.meta.url));
await mkdir(new URL("./.local/", import.meta.url), { recursive: true, mode: 0o700 });
try {
  const file = await open(passwordPath, "wx", 0o644);
  try {
    await file.writeFile(`${randomBytes(24).toString("base64url")}\n`);
  } finally {
    await file.close();
  }
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}

const command = process.argv[2] ?? "up";
const options = {
  up: ["up", "--build", "-d", "--wait", "--wait-timeout", "180"],
  down: ["down"],
  status: ["ps"],
};
if (!Object.hasOwn(options, command))
  throw new Error("Use: node infra/resource-admin/run.mjs [up|down|status]");
const child = spawn(
  "docker",
  [
    "compose",
    "--env-file",
    "/dev/null",
    "-p",
    "rakazo-admin-codex",
    "-f",
    `${directory}compose.yml`,
    ...options[command],
  ],
  {
    stdio: "inherit",
    env: { ...process.env, ADMIN_PASSWORD_PATH: passwordPath },
  },
);
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
  if (code === 0 && command === "up") {
    console.log("Admin: http://localhost:5184/admin");
    console.log(
      "Read your password from infra/resource-admin/.local/admin-password (never commit it).",
    );
  }
});
