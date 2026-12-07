import { createAuth } from "@rakazo/auth";
import type { Db } from "@rakazo/db";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";

it.each([true, false])(
  "reports registration policy on hosted servers when enabled=%s",
  async (enabled) => {
    const webOrigin = "http://127.0.0.1:5173";
    const env = loadEnv({
      NODE_ENV: "test",
      DATABASE_URL: "postgres://user:password@127.0.0.1:5433/test",
      WEB_ORIGIN: webOrigin,
      SIGNUPS_ENABLED: String(enabled),
    });
    const auth = createAuth({} as never, {
      secret: "offline-auth-secret-at-least-32-characters",
      baseURL: webOrigin,
      webOrigin,
      signupsEnabled: String(enabled),
      signupAllowlist: "",
    });
    const app = new Hono();
    mountAuthCapabilities(app, {
      env,
      auth,
      prisma: {} as Db,
      email: undefined,
      billing: undefined,
    });
    const response = await app.request("/api/auth/capabilities");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ registrationOpen: enabled });
  },
);
