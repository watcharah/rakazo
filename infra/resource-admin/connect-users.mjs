import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, open, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const directory = fileURLToPath(new URL("./", import.meta.url));
const target = process.argv[2] ?? "rakazo-api-1";
const image = "rakazo/app:admin-users-codex";
const supervisorImage = "rakazo/app:admin-computers-supervisor";
function run(args, options = {}) {
  const result = spawnSync("docker", args, {
    cwd: root,
    encoding: "utf8",
    stdio: "inherit",
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Docker command failed (${result.status})`);
  return result.stdout;
}
const metadata = JSON.parse(
  run(["inspect", "--format", "{{json .Config.Labels}}", target], { stdio: "pipe" }),
);
const project = metadata["com.docker.compose.project"];
if (project !== "rakazo" || metadata["com.docker.compose.service"] !== "api")
  throw new Error("Select the API service of the existing rakazo Compose project");
const files = metadata["com.docker.compose.project.config_files"]?.split(",");
const workingDirectory = metadata["com.docker.compose.project.working_dir"];
if (!files?.length || !workingDirectory) throw new Error("The API has no Compose metadata");
const baseImage = run(["inspect", "--format", "{{.Image}}", target], { stdio: "pipe" }).trim();
const baseTag = "rakazo/app:admin-users-base";
run(["tag", baseImage, baseTag]);
const supervisor = run(
  [
    "ps",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${project}`,
    "--filter",
    "label=com.docker.compose.service=supervisor",
  ],
  { stdio: "pipe" },
).trim();
if (!supervisor || supervisor.includes("\n"))
  throw new Error("Select a deployment with one running supervisor");
const supervisorBase = run(["inspect", "--format", "{{.Image}}", supervisor], {
  stdio: "pipe",
}).trim();
const supervisorBaseTag = "rakazo/app:admin-computers-supervisor-base";
run(["tag", supervisorBase, supervisorBaseTag]);
await mkdir(`${directory}.local`, { recursive: true, mode: 0o700 });
const tokenPath = `${directory}.local/users-token`;
try {
  const token = await open(tokenPath, "wx", 0o644);
  try {
    await token.writeFile(`${randomBytes(32).toString("hex")}\n`);
  } finally {
    await token.close();
  }
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}
const bundle = spawnSync("pnpm", ["--filter", "@rakazo/api", "build"], {
  cwd: root,
  stdio: "inherit",
});
if (bundle.error) throw bundle.error;
if (bundle.status !== 0) throw new Error("Build the API bundle before connecting users");
run([
  "build",
  "--build-context",
  `api_bundle=${root}apps/api/dist`,
  "--build-arg",
  `BASE_IMAGE=${baseTag}`,
  "-f",
  `${directory}Dockerfile.api`,
  "-t",
  image,
  root,
]);
const supervisorBundle = spawnSync("node", [`${root}scripts/build-server.mjs`, "src/index.ts"], {
  cwd: `${root}infra/sandboxes/supervisor`,
  stdio: "inherit",
});
if (supervisorBundle.error) throw supervisorBundle.error;
if (supervisorBundle.status !== 0)
  throw new Error("Build the supervisor bundle before connecting computers");
run([
  "build",
  "--build-context",
  `supervisor_bundle=${root}infra/sandboxes/supervisor/dist`,
  "--build-arg",
  `BASE_IMAGE=${supervisorBaseTag}`,
  "-f",
  `${directory}Dockerfile.supervisor`,
  "-t",
  supervisorImage,
  root,
]);
// Restarting the control service could interrupt an in-flight command. Never stop a computer to deploy it.
if (run(["ps", "-q", "--filter", "label=rakazo.botId"], { stdio: "pipe" }).trim())
  throw new Error("Computers are running. Leave them untouched and retry when they have stopped.");
const overlay = `${directory}compose.api-users.yml`;
const environmentFiles = metadata["com.docker.compose.project.environment_file"]?.split(",") ?? [];
run(
  [
    "compose",
    "--project-directory",
    workingDirectory,
    "-p",
    project,
    ...environmentFiles.flatMap((file) => ["--env-file", file]),
    ...[...new Set([...files.filter((file) => file !== overlay), overlay])].flatMap((file) => [
      "-f",
      file,
    ]),
    "up",
    "-d",
    "--no-deps",
    "--wait",
    "--wait-timeout",
    "180",
    "api",
    "supervisor",
  ],
  {
    env: {
      ...process.env,
      RAKAZO_ADMIN_API_IMAGE: image,
      RESOURCE_ADMIN_DIRECTORY: directory,
      RAKAZO_ADMIN_SUPERVISOR_IMAGE: supervisorImage,
      RAKAZO_ADMIN_TOKEN_PATH: tokenPath,
    },
  },
);
await writeFile(
  `${directory}.local/users.json`,
  JSON.stringify({ apiUrl: "http://api:3100", network: `${project}_resource-admin-users` }),
  { mode: 0o600 },
);
console.log(
  "The API and supervisor are connected. Run node infra/resource-admin/run.mjs to update the admin console.",
);
