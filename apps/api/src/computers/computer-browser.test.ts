import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { appHandler, handle } from "../router-test-support.js";

const actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@rakazo.test",
  isDeploymentOwner: true,
} satisfies Actor;

function fixture(
  options: {
    kind?: string;
    state?: string;
    missing?: boolean;
    failed?: boolean;
    controlledByOther?: boolean;
  } = {},
) {
  const act = vi.fn(async () => ({ completed: options.failed ? 0 : 1 }));
  const enqueue = vi.fn(async () => undefined);
  const prisma = {
    computer: { findUnique: vi.fn(async () => null) },
    bot: {
      findFirst: vi.fn(async () =>
        options.missing
          ? null
          : {
              id: "bot-1",
              userId: "user-1",
              spaceId: "space-1",
              computer: {
                id: "computer-1",
                kind: options.kind ?? "docker",
                state: options.state ?? "running",
                scope: "dedicated",
                homeKey: "home-1",
                providerRef: "owned-computer",
                controlHolder: options.controlledByOther ? "user" : "agent",
                controlUserId: options.controlledByOther ? "another-user" : null,
                controlBotId: options.controlledByOther ? "bot-1" : null,
                controlLeaseId: options.controlledByOther ? "another-lease" : null,
                controlLeaseExpiresAt: options.controlledByOther ? new Date("2999-01-01") : null,
              },
            },
      ),
    },
    computerExecutionLease: {
      findUnique: vi.fn(async () => ({
        runId: "run-1",
        fence: 7,
        expiresAt: new Date("2999-01-01"),
      })),
    },
  } as unknown as PrismaClient;
  const handler = appHandler({
    prisma,
    sandbox: { act },
    jobs: { enqueue },
    env: { defaultProvider: "fake", defaultModel: "fake-model", sandboxProvider: "docker" },
  } as unknown as RouterDeps);
  const call = (signedIn: Actor | null = actor) =>
    handle(
      handler,
      new Request("http://127.0.0.1/rpc/computer/openBrowser", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: { botId: "bot-1" } }),
      }),
      { prefix: "/rpc", context: { actor: signedIn } },
    );
  return { call, act, enqueue };
}

describe("open the bot's server browser", () => {
  it("reuses the bot's screen and active run without navigating or taking user control", async () => {
    const { call, act, enqueue } = fixture();
    const response = await call();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ json: { ok: true } });
    expect(act).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: "owned-computer",
        kind: "docker",
        providerRef: "owned-computer",
      }),
      { actions: [{ kind: "focus", application: "browser" }], observe: false },
      expect.objectContaining({ botId: "bot-1", spaceId: "space-1", screenLeaseId: "run-1:7" }),
    );
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("requires sign-in before reaching the computer", async () => {
    const { call, act } = fixture();
    expect((await call(null)).status).toBe(401);
    expect(act).not.toHaveBeenCalled();
  });

  it("cannot open a bot outside the caller's accessible space", async () => {
    const { call, act } = fixture({ missing: true });
    expect((await call()).status).toBe(404);
    expect(act).not.toHaveBeenCalled();
  });

  it("refuses a stopped computer instead of creating an unrelated browser", async () => {
    const { call, act } = fixture({ state: "stopped" });
    expect((await call()).status).toBe(409);
    expect(act).not.toHaveBeenCalled();
  });

  it("does not turn server browsing into access to the person's own apps", async () => {
    const { call, act } = fixture({ kind: "desktop" });
    expect((await call()).status).toBe(400);
    expect(act).not.toHaveBeenCalled();
  });

  it("does not raise the browser while another person controls the computer", async () => {
    const { call, act } = fixture({ controlledByOther: true });
    expect((await call()).status).toBe(409);
    expect(act).not.toHaveBeenCalled();
  });

  it("reports an incomplete launch instead of claiming the browser opened", async () => {
    const { call, enqueue } = fixture({ failed: true });
    expect((await call()).status).toBe(409);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
