import { describe, expect, it } from "vitest";
import { DockerResources } from "./docker-resources.js";

describe("private Docker resource provider", () => {
  it("checks ownership before mutations, including names that point outside the managed set", async () => {
    const calls: string[] = [];
    const request: typeof fetch = async (input) => {
      calls.push(String(input));
      return Response.json({ Config: { Labels: {} } });
    };
    const provider = new DockerResources(
      "http://engine:2375",
      { memoryMb: 4096, cpus: 4 },
      request,
    );
    await expect(provider.remove("unrelated")).rejects.toMatchObject({ kind: "NOT_FOUND" });
    expect(calls).toHaveLength(0);
    await expect(
      provider.setRunning("ra-11111111-1111-4111-8111-111111111111", true),
    ).rejects.toMatchObject({ kind: "NOT_FOUND" });
    expect(calls).toHaveLength(1);
  });

  it("creates a stopped, unprivileged machine with hard limits and no host access", async () => {
    let body: Record<string, unknown> | undefined;
    const request: typeof fetch = async (input, init) => {
      if (String(input).includes("/images/create"))
        return new Response('{"status":"Downloaded"}\n');
      body = JSON.parse(String(init?.body));
      return Response.json({ Id: "fake" });
    };
    const provider = new DockerResources(
      "http://engine:2375",
      { memoryMb: 4096, cpus: 4 },
      request,
    );
    await provider.create({
      requestId: "11111111-1111-4111-8111-111111111111",
      name: "Worker",
      space: "Example",
      memoryMb: 1024,
      cpus: 0.5,
    });
    expect(body).toMatchObject({
      User: "65534:65534",
      HostConfig: {
        Memory: 1073741824,
        MemorySwap: 1073741824,
        NanoCpus: 500000000,
        NetworkMode: "none",
        ReadonlyRootfs: true,
        CapDrop: ["ALL"],
        PidsLimit: 128,
      },
    });
    expect(body?.HostConfig).not.toHaveProperty("Binds");
    expect(body?.HostConfig).not.toHaveProperty("Privileged");
  });

  it("does not create a machine when the image pull stream reports an error", async () => {
    let calls = 0;
    const request: typeof fetch = async () => {
      calls++;
      return new Response('{"error":"unavailable"}\n');
    };
    const provider = new DockerResources(
      "http://engine:2375",
      { memoryMb: 4096, cpus: 4 },
      request,
    );
    await expect(
      provider.create({
        requestId: "11111111-1111-4111-8111-111111111111",
        name: "Worker",
        space: "Example",
        memoryMb: 1024,
        cpus: 1,
      }),
    ).rejects.toMatchObject({ kind: "SERVICE_UNAVAILABLE" });
    expect(calls).toBe(1);
  });
});
