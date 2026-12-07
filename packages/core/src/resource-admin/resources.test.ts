import { deferred } from "@rakazo/core/test-async";
import { describe, expect, it } from "vitest";
import type { CreateResource, ResourceProvider, ResourceSnapshot } from "./resources.js";
import { ClientError, createResourceInput, ResourceManager, resourceLimits } from "./resources.js";

const requestId = "11111111-1111-4111-8111-111111111111";
const input: CreateResource = {
  requestId,
  name: "Worker 01",
  space: "Example team",
  memoryMb: 1024,
  cpus: 1,
};
function fixture() {
  const state: ResourceSnapshot = { capacity: { memoryMb: 4096, cpus: 4 }, resources: [] };
  const calls: string[] = [];
  const provider: ResourceProvider = {
    async snapshot() {
      return state;
    },
    async create(value) {
      calls.push("create");
      state.resources.push({ ...value, id: `ra-${value.requestId}`, state: "stopped" });
    },
    async resize(id, limits) {
      calls.push("resize");
      Object.assign(state.resources.find((r) => r.id === id)!, limits);
    },
    async setRunning(id, running) {
      calls.push("state");
      state.resources.find((r) => r.id === id)!.state = running ? "running" : "stopped";
    },
    async remove(id) {
      calls.push("remove");
      state.resources = state.resources.filter((r) => r.id !== id);
    },
  };
  return { state, calls, provider, manager: new ResourceManager(provider) };
}

describe("isolated resource allocation", () => {
  it("reserves stopped machines, refuses oversubscription, and replaces a machine's own limits", async () => {
    const { manager, state, calls } = fixture();
    await manager.mutate("create", "", { ...input, memoryMb: 3072, cpus: 3 });
    await expect(
      manager.mutate("create", "", {
        ...input,
        requestId: "22222222-2222-4222-8222-222222222222",
        memoryMb: 2048,
      }),
    ).rejects.toBeInstanceOf(ClientError);
    await manager.mutate("resize", state.resources[0]!.id, { memoryMb: 4096, cpus: 4 });
    expect(state.resources[0]).toMatchObject({ memoryMb: 4096, cpus: 4, state: "stopped" });
    expect(calls).toEqual(["create", "resize"]);
  });

  it("reuses an idempotency key and refuses unknown or running deletions", async () => {
    const { manager, calls } = fixture();
    await manager.mutate("create", "", input);
    await manager.mutate("create", "", input);
    const id = `ra-${requestId}`;
    await manager.mutate("start", id, {});
    await expect(manager.mutate("remove", id, {})).rejects.toBeInstanceOf(ClientError);
    await manager.mutate("stop", id, {});
    await manager.mutate("remove", id, {});
    await expect(manager.mutate("start", id, {})).rejects.toBeInstanceOf(ClientError);
    expect(calls).toEqual(["create", "state", "state", "remove"]);
  });

  it("refuses competing allocations immediately and releases the allocator after a failure", async () => {
    const { manager, provider } = fixture();
    const held = deferred();
    provider.create = () => held.promise;
    const first = manager.mutate("create", "", input);
    await Promise.resolve();
    await expect(manager.mutate("create", "", input)).rejects.toMatchObject({ kind: "CONFLICT" });
    held.resolve();
    await first;
    await expect(
      manager.mutate("create", "", { ...input, memoryMb: 100000 }),
    ).rejects.toBeInstanceOf(ClientError);
    await expect(manager.mutate("stop", "unknown", {})).rejects.toMatchObject({
      kind: "NOT_FOUND",
    });
  });

  it.each([
    null,
    {},
    { memoryMb: 0, cpus: 1 },
    { memoryMb: 1025, cpus: 1 },
    { memoryMb: 1024, cpus: Infinity },
    { memoryMb: 1024, cpus: 0 },
    { memoryMb: 1024, cpus: 1.1 },
  ])("rejects invalid engine limits %o", (value) => {
    expect(() => resourceLimits(value)).toThrow(ClientError);
  });

  it("requires a bounded display name, department and UUID instead of accepting Docker options", () => {
    expect(createResourceInput({ ...input, name: "  Worker 01  ", Privileged: true })).toEqual(
      input,
    );
    expect(() => createResourceInput({ ...input, requestId: "../../other-container" })).toThrow(
      ClientError,
    );
    expect(() => createResourceInput({ ...input, space: " " })).toThrow(ClientError);
    expect(() => createResourceInput({ ...input, name: "a".repeat(65) })).toThrow(ClientError);
  });
});
