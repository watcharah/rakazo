import { describe, expect, it } from "vitest";
import { DockerComputerResources } from "./docker-resources.js";

describe("computer resources through the supervisor", () => {
  it("sends only limits and the database identity to the existing computer", async () => {
    const calls: { path: string; init?: RequestInit }[] = [];
    const provider = new DockerComputerResources(
      "http://supervisor:7091/",
      "fixture-token",
      async (path, init) => {
        calls.push({ path: String(path), init });
        return Response.json({ ok: true });
      },
    );
    await provider.resize(
      "container-1",
      { botId: "home-1", spaceId: "space-1" },
      { memoryMb: 4096, cpus: 1 },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      path: "http://supervisor:7091/computers/container-1/resources",
      init: {
        method: "POST",
        redirect: "error",
        headers: {
          authorization: "Bearer fixture-token",
          "x-rakazo-bot-id": "home-1",
          "x-rakazo-space-id": "space-1",
        },
        body: JSON.stringify({ memoryMb: 4096, cpus: 1 }),
      },
    });
  });

  it("propagates a refused live RAM reduction as a domain error", async () => {
    const provider = new DockerComputerResources(
      "http://supervisor:7091",
      "fixture-token",
      async () =>
        Response.json({ error: "Stop the computer before reducing RAM" }, { status: 409 }),
    );
    await expect(
      provider.resize(
        "container-1",
        { botId: "home-1", spaceId: "space-1" },
        { memoryMb: 1024, cpus: 1 },
      ),
    ).rejects.toMatchObject({ kind: "CONFLICT", message: "Stop the computer before reducing RAM" });
  });
});
