import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { DockerResources } from "@rakazo/adapters/docker-resources";
import { ResourceManager } from "@rakazo/core/resource-admin";
import { adminHandler } from "./app.js";
import { AdminAuth } from "./auth.js";

const passwordFile = process.env.ADMIN_PASSWORD_FILE;
if (!passwordFile) throw new Error("ADMIN_PASSWORD_FILE is required");
const password = (await readFile(passwordFile, "utf8")).trim();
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
  new AdminAuth(password),
  fileURLToPath(new URL("./public", import.meta.url)),
  process.env.ADMIN_SECURE_COOKIE === "true",
);
const server = createServer(handler);
server.requestTimeout = 130_000;
server.listen(Number(process.env.PORT ?? 3184), process.env.ADMIN_HOST ?? "127.0.0.1");
