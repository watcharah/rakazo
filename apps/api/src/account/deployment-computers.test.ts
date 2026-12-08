import type { ComputerResourceProvider } from "@rakazo/core/resource-admin";
import type { Db } from "@rakazo/db";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { DeploymentComputers } from "./deployment-computers.js";
import { mountDeploymentComputers } from "./deployment-computers-route.js";

const token = "a".repeat(64);
function fixture() {
  const identity = {
    kind: "docker",
    providerRef: "container-1",
    homeKey: "home-1",
    spaceId: "space-1",
  };
  const prisma = {
    computer: {
      findMany: async () => [
        {
          ...identity,
          id: "computer-1",
          userId: "user-1",
          scope: "team",
          space: { name: "Example space" },
        },
      ],
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === "computer-1" ? identity : null,
    },
    user: {
      findMany: async () => [{ id: "user-1", name: "Example user", email: "user@example.test" }],
    },
  } as unknown as Db;
  const resized: unknown[] = [];
  const provider: ComputerResourceProvider = {
    async snapshot() {
      return {
        capacity: { memoryMb: 8192, cpus: 8 },
        resources: [
          {
            id: "container-1",
            botId: "home-1",
            spaceId: "space-1",
            name: "computer-example",
            state: "running",
            memoryMb: 2048,
            cpus: 2,
          },
          {
            id: "orphan",
            botId: "home-other",
            spaceId: "space-other",
            name: "other-computer",
            state: "running",
            memoryMb: 2048,
            cpus: 2,
          },
        ],
      };
    },
    async resize(...args) {
      resized.push(args);
    },
  };
  const computers = new DeploymentComputers(prisma, provider);
  const app = new Hono();
  mountDeploymentComputers(app, computers, token);
  return { app, computers, resized, identity };
}

describe("deployment computer administration", () => {
  it("joins only known computer identities to owners and real container names", async () => {
    const { computers, identity } = fixture();
    expect((await computers.snapshot()).resources).toEqual([
      {
        id: "computer-1",
        providerRef: "container-1",
        name: "computer-example",
        space: "Example space",
        state: "running",
        memoryMb: 2048,
        cpus: 2,
        owner: { name: "Example user", email: "user@example.test" },
        shared: true,
      },
    ]);
    identity.spaceId = "wrong-space";
    expect((await computers.snapshot()).resources).toEqual([]);
  });

  it("resolves the container and identity from the database, refusing arbitrary Docker IDs and options", async () => {
    const { computers, resized } = fixture();
    await expect(
      computers.resize({ id: "arbitrary-container", memoryMb: 2048, cpus: 1 }),
    ).rejects.toMatchObject({ kind: "NOT_FOUND" });
    await expect(
      computers.resize({ id: "computer-1", memoryMb: 0, cpus: 1 }),
    ).rejects.toMatchObject({ kind: "BAD_REQUEST" });
    await expect(
      computers.resize({
        id: "computer-1",
        providerRef: "stale-container",
        memoryMb: 2048,
        cpus: 1,
      }),
    ).rejects.toMatchObject({ kind: "CONFLICT" });
    await computers.resize({
      id: "computer-1",
      memoryMb: 4096,
      cpus: 1,
      providerRef: "container-1",
      Privileged: true,
    });
    expect(resized).toEqual([
      ["container-1", { botId: "home-1", spaceId: "space-1" }, { memoryMb: 4096, cpus: 1 }],
    ]);
  });

  it("requires the separate backend credential for reads, updates and notifications, refusing browser origins", async () => {
    const { app } = fixture();
    for (const [path, method] of [
      ["", "GET"],
      ["/resize", "POST"],
      ["/subscribe", "GET"],
    ]) {
      const url = `/api/deployment-admin/computers${path}`;
      expect((await app.request(url, { method })).status).toBe(401);
      expect(
        (
          await app.request(url, {
            method,
            headers: { authorization: `Bearer ${token}`, origin: "http://example.test" },
          })
        ).status,
      ).toBe(401);
    }
    const read = await app.request("/api/deployment-admin/computers", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
  });
});
