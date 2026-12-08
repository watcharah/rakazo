import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { ClientError } from "@rakazo/core/resource-admin";
import { adminHandler } from "./app.js";
import { AdminAuth } from "./auth.js";
import { RakazoUsers } from "./users.js";

const passwordFile = process.env.ADMIN_PASSWORD_FILE;
if (!passwordFile) throw new Error("ADMIN_PASSWORD_FILE is required");
const auth = await AdminAuth.open(
  process.env.ADMIN_AUTH_FILE ?? "/data/admin-auth.json",
  passwordFile,
);
const backend = await RakazoUsers.configured();
const connected = () => {
  if (!backend) throw new ClientError("SERVICE_UNAVAILABLE", "ยังไม่ได้เชื่อมต่อ backend หลัก");
  return backend;
};
const handler = adminHandler(
  {
    snapshot: () => connected().resources(),
    resize: (input) => connected().resize(input),
    notifications: (signal) => connected().resourceNotifications(signal),
  },
  auth,
  fileURLToPath(new URL("./public", import.meta.url)),
  process.env.ADMIN_SECURE_COOKIE === "true",
  backend,
);
const server = createServer(handler);
server.requestTimeout = 130_000;
server.listen(Number(process.env.PORT ?? 3184), process.env.ADMIN_HOST ?? "127.0.0.1");
