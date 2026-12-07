import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { DockerResources } from "@rakazo/adapters/docker-resources";
import { ResourceManager } from "@rakazo/core/resource-admin";
import { adminHandler } from "./app.js";
import { AdminAuth } from "./auth.js";
import { RakazoUsers } from "./users.js";

const passwordFile = process.env.ADMIN_PASSWORD_FILE;
if (!passwordFile) throw new Error("ADMIN_PASSWORD_FILE is required");
const auth = await AdminAuth.open(
  process.env.ADMIN_AUTH_FILE ?? "/data/admin-auth.json",
  passwordFile,
);
const memoryMb = Number(process.env.RESOURCE_MEMORY_MB ?? 8192);
const cpus = Number(process.env.RESOURCE_CPUS ?? 4);
if (!Number.isInteger(memoryMb) || memoryMb < 256 || !Number.isFinite(cpus) || cpus < 0.25)
  throw new Error("Invalid resource capacity");
const provider = new DockerResources(process.env.RESOURCE_ENGINE_URL ?? "http://engine:2375", {
  memoryMb,
  cpus,
});
const handler = adminHandler(
  new ResourceManager(provider),
  auth,
  fileURLToPath(new URL("./public", import.meta.url)),
  process.env.ADMIN_SECURE_COOKIE === "true",
  await RakazoUsers.configured(),
);
const server = createServer(handler);
server.requestTimeout = 130_000;
server.listen(Number(process.env.PORT ?? 3184), process.env.ADMIN_HOST ?? "127.0.0.1");
