import { timingSafeEqual } from "node:crypto";
import { checkBreachedPassword, DeploymentUsers } from "@rakazo/auth";
import {
  DeploymentUserCreate,
  DeploymentUserDelete,
  DeploymentUserUpdate,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { Hono } from "hono";
import { accountDeletionHooks } from "../auth/session-hooks.js";
import type { DeviceStore } from "../auth/user-devices.js";
import { revokeUserDevices } from "../auth/user-devices.js";
import { clientErrorStatus } from "../client-error-status.js";
import type { AppEnv } from "../env.js";
import { readBoundedBody } from "../http/http-body.js";
import type { RouterDeps } from "../router.js";
import { handleHttpError } from "../rpc-errors.js";
import type { SpaceDeletionDeps } from "../spaces/space-deletion.js";
import { deleteOperatorAccount } from "./operator-account-deletion.js";

/** Only the independently authenticated admin backend holds this deployment-scoped key. */
export function mountDeploymentUsers(parent: Hono, users: DeploymentUsers, token?: string) {
  const app = new Hono();
  app.onError((error, c) =>
    error instanceof ClientError
      ? c.json({ error: error.message, code: error.code }, clientErrorStatus(error.kind))
      : handleHttpError(error, c),
  );
  const path = "/api/deployment-admin/users";
  app.use(`${path}*`, async (c, next) => {
    c.header("cache-control", "no-store");
    if (!token) return c.notFound();
    const supplied = c.req.header("authorization")?.replace(/^Bearer /, "");
    if (
      c.req.header("origin") ||
      !supplied ||
      !/^[a-f0-9]{64}$/.test(supplied) ||
      supplied.length !== token.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))
    )
      throw new ClientError("UNAUTHORIZED", "กรุณาเข้าสู่ระบบแอดมิน");
    await next();
  });
  app.get(path, async (c) => {
    const query = c.req.query("q") ?? "";
    const page = Number(c.req.query("page") ?? "1");
    if (query.length > 254 || !Number.isSafeInteger(page) || page < 1 || page > 100000)
      throw new ClientError("BAD_REQUEST", "คำค้นหาหรือเลขหน้าไม่ถูกต้อง");
    return c.json(await users.list(query.trim(), page));
  });
  app.post(`${path}/:action`, async (c) => {
    const raw = await readBoundedBody(c.req.raw, 8192);
    if (raw === null) throw new ClientError("BAD_REQUEST", "ข้อมูลยาวเกินไป");
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new ClientError("BAD_REQUEST", "ข้อมูลไม่ถูกต้อง");
    }
    const action = c.req.param("action");
    const schema =
      action === "create"
        ? DeploymentUserCreate
        : action === "update"
          ? DeploymentUserUpdate
          : action === "remove"
            ? DeploymentUserDelete
            : null;
    if (!schema) return c.notFound();
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new ClientError("BAD_REQUEST", "ตรวจสอบชื่อ อีเมล และรหัสผ่าน 16–256 ตัวอักษร");
    if (action === "create") return c.json(await users.create(DeploymentUserCreate.parse(body)));
    if (action === "update") return c.json(await users.update(DeploymentUserUpdate.parse(body)));
    const input = DeploymentUserDelete.parse(body);
    await users.remove(input.id, input.confirmation);
    return c.json({ ok: true });
  });
  parent.route("/", app);
}

export function mountDeploymentUserAdmin(
  app: Hono,
  deps: SpaceDeletionDeps & Pick<RouterDeps, "auth" | "events" | "billing">,
  env: Pick<AppEnv, "deploymentAdminToken" | "passwordAuth" | "breachedPasswordCheck">,
  devices: DeviceStore &
    Pick<Parameters<typeof accountDeletionHooks>[0], "pushTokens" | "workActivities">,
) {
  if (!env.deploymentAdminToken) return;
  const { prisma, auth } = deps;
  const deletion = accountDeletionHooks({
    spaceDeletion: deps,
    events: deps.events,
    billing: deps.billing,
    pushTokens: devices.pushTokens,
    workActivities: devices.workActivities,
  });
  mountDeploymentUsers(
    app,
    new DeploymentUsers({
      prisma,
      auth,
      passwordAuth: env.passwordAuth !== false,
      checkPassword: async (password) => {
        if (
          env.breachedPasswordCheck &&
          (await checkBreachedPassword(password, (await auth.$context).logger))
        )
          throw new ClientError("BAD_REQUEST", "รหัสผ่านนี้เคยรั่วไหล กรุณาใช้รหัสผ่านอื่น");
      },
      credentialsChanged: (userId) => revokeUserDevices(devices, userId),
      deleteAccount: (userId) =>
        deleteOperatorAccount(prisma, deletion, (id) => revokeUserDevices(devices, id), userId),
    }),
    env.deploymentAdminToken,
  );
}
