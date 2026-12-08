import type Docker from "dockerode";
import { describe, expect, it } from "vitest";
import { computerResources, resizeComputerResources } from "./computer-resources.js";

const mb = 1048576;
function inspection(running = true, memory = 2048 * mb, swap = 2560 * mb) {
  return {
    Id: "container-1",
    Name: "/computer-example",
    State: { Running: running },
    HostConfig: { Memory: memory, MemorySwap: swap, NanoCpus: 2e9 },
  } as Docker.ContainerInspectInfo;
}

describe("live computer resource allocation", () => {
  it("raises RAM and changes CPU through update alone, preserving the swap allowance", async () => {
    const calls: unknown[] = [];
    const container = {
      async update(options: unknown) {
        calls.push(options);
        return {};
      },
    } as unknown as Docker.Container;
    await resizeComputerResources(container, inspection(), { memoryMb: 4096, cpus: 1 });
    expect(calls).toEqual([{ Memory: 4096 * mb, MemorySwap: 4608 * mb, NanoCpus: 1e9 }]);
  });

  it("refuses live RAM reductions and adding a finite cap to an unlimited running computer", async () => {
    let updates = 0;
    const container = {
      async update() {
        updates++;
      },
    } as unknown as Docker.Container;
    await expect(
      resizeComputerResources(container, inspection(), { memoryMb: 1024, cpus: 1 }),
    ).rejects.toMatchObject({ kind: "CONFLICT" });
    await expect(
      resizeComputerResources(container, inspection(true, 0, 0), { memoryMb: 4096, cpus: 1 }),
    ).rejects.toMatchObject({ kind: "CONFLICT" });
    expect(updates).toBe(0);
    await resizeComputerResources(container, inspection(false), { memoryMb: 1024, cpus: 1 });
    expect(updates).toBe(1);
  });

  it("reads existing managed computers, including legacy Space labels, without touching unrelated services", async () => {
    const docker = {
      async info() {
        return { MemTotal: 8192 * mb, NCPU: 8 };
      },
      async listContainers() {
        return [
          {
            Id: "container-1",
            Image: "old-image",
            Labels: {
              "rakazo.managed": "true",
              "rakazo.botId": "home-1",
              "rakazo.workspaceId": "space-1",
            },
          },
          { Id: "database", Image: "postgres", Labels: {} },
        ];
      },
      getContainer(id: string) {
        expect(id).toBe("container-1");
        return { inspect: async () => inspection() };
      },
    } as unknown as Docker;
    expect(await computerResources(docker, "new-image")).toEqual({
      capacity: { memoryMb: 8192, cpus: 8 },
      resources: [
        {
          id: "container-1",
          name: "computer-example",
          state: "running",
          spaceId: "space-1",
          botId: "home-1",
          memoryMb: 2048,
          cpus: 2,
        },
      ],
    });
  });
});
