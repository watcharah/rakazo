import { DockerComputerResources } from "@rakazo/adapters/docker-computer-resources";
import { ClientError } from "@rakazo/core";
import type { ThreadEvents } from "@rakazo/db";
import { deploymentComputerChangesScope } from "@rakazo/db";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { clientErrorStatus } from "../client-error-status.js";
import type { AppEnv } from "../env.js";
import { readBoundedBody } from "../http/http-body.js";
import type { RouterDeps } from "../router.js";
import { mergeStreams } from "../routes/shared.js";
import { handleHttpError } from "../rpc-errors.js";
import { deploymentAdminAuth } from "./deployment-admin-auth.js";
import { DeploymentComputers } from "./deployment-computers.js";

export function mountDeploymentComputers(
  parent: Hono,
  computers: Pick<DeploymentComputers, "snapshot" | "resize">,
  token?: string,
  notifications?: (signal: AbortSignal) => Promise<Response>,
  events?: Pick<ThreadEvents, "followSpaceChanges">,
) {
  const app = new Hono();
  app.onError((error, c) =>
    error instanceof ClientError
      ? c.json({ error: error.message, code: error.code }, clientErrorStatus(error.kind))
      : handleHttpError(error, c),
  );
  const path = "/api/deployment-admin/computers";
  app.use(`${path}*`, deploymentAdminAuth(token));
  app.get(path, async (c) => c.json(await computers.snapshot()));
  app.get(`${path}/subscribe`, async (c) => {
    if (!notifications)
      throw new ClientError("SERVICE_UNAVAILABLE", "ยังไม่ได้เชื่อมต่อ supervisor สำหรับ computer");
    const abort = new AbortController();
    const upstream = await notifications(abort.signal);
    c.header("x-accel-buffering", "no");
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => abort.abort());
      const dockerChanges = async function* () {
        try {
          if (upstream.body) for await (const _ of upstream.body) yield "computerUpdates";
        } finally {
          abort.abort();
        }
      };
      const committedChanges = async function* () {
        if (events?.followSpaceChanges)
          yield* events.followSpaceChanges(deploymentComputerChangesScope, abort.signal);
      };
      try {
        for await (const kind of mergeStreams(dockerChanges(), committedChanges()))
          if (kind === "computerUpdates") await stream.writeSSE({ event: "resources", data: "{}" });
      } finally {
        abort.abort();
      }
    });
  });
  app.post(`${path}/resize`, async (c) => {
    const raw = await readBoundedBody(c.req.raw, 8192);
    let input: unknown;
    try {
      input = raw === null ? undefined : JSON.parse(raw);
    } catch {
      throw new ClientError("BAD_REQUEST", "ข้อมูลไม่ถูกต้อง");
    }
    return c.json(await computers.resize(input));
  });
  parent.route("/", app);
}

export function mountDeploymentComputerAdmin(
  app: Hono,
  deps: Pick<RouterDeps, "prisma" | "events">,
  env: Pick<AppEnv, "deploymentAdminToken" | "sandboxSupervisorToken" | "sandboxSupervisorUrl">,
) {
  if (!env.deploymentAdminToken) return;
  const provider = env.sandboxSupervisorToken
    ? new DockerComputerResources(env.sandboxSupervisorUrl, env.sandboxSupervisorToken)
    : undefined;
  const unavailable = () => {
    throw new ClientError("SERVICE_UNAVAILABLE", "ยังไม่ได้เชื่อมต่อ supervisor สำหรับ computer");
  };
  mountDeploymentComputers(
    app,
    provider
      ? new DeploymentComputers(deps.prisma, provider)
      : { snapshot: unavailable, resize: unavailable },
    env.deploymentAdminToken,
    provider ? (signal) => provider.notifications(signal) : undefined,
    deps.events,
  );
}
