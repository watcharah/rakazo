import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("./", import.meta.url));
const passwordPath = fileURLToPath(new URL("./.local/admin-password", import.meta.url));
let httpsNetwork;
let users;
try {
  users = JSON.parse(await readFile(new URL("./.local/users.json", import.meta.url), "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
try {
  httpsNetwork = JSON.parse(
    await readFile(new URL("./.local/https.json", import.meta.url), "utf8"),
  ).network;
  if (typeof httpsNetwork !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(httpsNetwork))
    throw new Error("Invalid HTTPS ingress network");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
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
const services = ["resource-admin", "resource-engine"];
const options = {
  up: [["up", "--build", "-d", "--wait", "--wait-timeout", "180", ...services]],
  down: [
    ["stop", ...services],
    ["rm", "-f", ...services],
  ],
  status: [["ps", ...services]],
};
if (!Object.hasOwn(options, command))
  throw new Error("Use: node infra/resource-admin/run.mjs [up|down|status]");
const env = {
  ...process.env,
  ADMIN_PASSWORD_PATH: passwordPath,
  COMPOSE_REMOVE_ORPHANS: "false",
  COMPOSE_IGNORE_ORPHANS: "true",
  ...(httpsNetwork ? { RESOURCE_ADMIN_INGRESS_NETWORK: httpsNetwork } : {}),
  ...(users
    ? {
        RAKAZO_ADMIN_API_URL: users.apiUrl,
        RAKAZO_ADMIN_USERS_NETWORK: users.network,
        RAKAZO_ADMIN_TOKEN_PATH: fileURLToPath(new URL("./.local/users-token", import.meta.url)),
      }
    : {}),
};

if (command === "up") {
  const volume = spawnSync("docker", ["volume", "create", "rakazo-admin-codex_engine-data"], {
    stdio: ["ignore", "ignore", "inherit"],
    env,
  });
  if (volume.error) throw volume.error;
  if (volume.status !== 0) process.exit(volume.status ?? 1);
}

for (const args of options[command]) {
  const child = spawnSync(
    "docker",
    [
      "compose",
      "--env-file",
      "/dev/null",
      "-p",
      "rakazo",
      "-f",
      `${directory}compose.yml`,
      ...(httpsNetwork ? ["-f", `${directory}compose.https.yml`] : []),
      ...(users ? ["-f", `${directory}compose.users.yml`] : []),
      ...args,
    ],
    {
      stdio: "inherit",
      env,
    },
  );
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
if (command === "up") {
  console.log("Admin: http://localhost:5184/admin");
  console.log(
    "Read your password from infra/resource-admin/.local/admin-password (never commit it).",
  );
}
