import { ClientError } from "../primitives/client-error.js";

export { ClientError } from "../primitives/client-error.js";

export type ResourceLimits = { memoryMb: number; cpus: number };
export type ManagedResource = ResourceLimits & {
  id: string;
  name: string;
  space: string;
  state: "running" | "stopped";
};
export type ResourceSnapshot = {
  capacity: ResourceLimits;
  resources: ManagedResource[];
};
export type CreateResource = ResourceLimits & { requestId: string; name: string; space: string };

export interface ResourceProvider {
  snapshot(): Promise<ResourceSnapshot>;
  create(input: CreateResource): Promise<void>;
  resize(id: string, limits: ResourceLimits): Promise<void>;
  setRunning(id: string, running: boolean): Promise<void>;
  remove(id: string): Promise<void>;
}

export class ResourceInputError extends ClientError {
  constructor(message: string) {
    super("BAD_REQUEST", message);
  }
}

export function resourceLimits(input: unknown): ResourceLimits {
  const value = input as Partial<ResourceLimits> | null;
  if (
    !value ||
    typeof value.memoryMb !== "number" ||
    !Number.isInteger(value.memoryMb) ||
    value.memoryMb < 256 ||
    value.memoryMb > 65536 ||
    value.memoryMb % 256 !== 0 ||
    typeof value.cpus !== "number" ||
    !Number.isFinite(value.cpus) ||
    value.cpus < 0.25 ||
    value.cpus > 16 ||
    (value.cpus * 4) % 1 !== 0
  ) {
    throw new ResourceInputError("RAM ต้องเป็นจำนวนเท่าของ 256 MB และ CPU อยู่ระหว่าง 0.25–16 vCPU");
  }
  return { memoryMb: value.memoryMb, cpus: value.cpus };
}

export function createResourceInput(input: unknown): CreateResource {
  const limits = resourceLimits(input);
  const value = input as Partial<CreateResource>;
  if (
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.trim().length > 64 ||
    typeof value.space !== "string" ||
    !value.space.trim() ||
    value.space.trim().length > 64 ||
    typeof value.requestId !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value.requestId)
  ) {
    throw new ResourceInputError("ระบุชื่อเครื่องและแผนกไม่เกิน 64 ตัวอักษร แล้วลองอีกครั้ง");
  }
  return {
    ...limits,
    name: value.name.trim(),
    space: value.space.trim(),
    requestId: value.requestId,
  };
}

/** One allocator owns the private engine; concurrent writes fail without queueing work. */
export class ResourceManager {
  private writing = false;

  constructor(private readonly provider: ResourceProvider) {}

  snapshot() {
    return this.provider.snapshot();
  }

  async mutate(
    action: "create" | "resize" | "start" | "stop" | "remove",
    id: string,
    input: unknown,
  ) {
    if (this.writing) throw new ClientError("CONFLICT", "กำลังเปลี่ยนทรัพยากร กรุณาลองอีกครั้ง");
    this.writing = true;
    try {
      const snapshot = await this.provider.snapshot();
      const current = snapshot.resources.find((resource) => resource.id === id);
      if (action !== "create" && !current) throw new ClientError("NOT_FOUND", "ไม่พบเครื่องนี้");
      if (action === "create" || action === "resize") {
        const limits = action === "create" ? createResourceInput(input) : resourceLimits(input);
        const others = snapshot.resources.filter((resource) => resource.id !== current?.id);
        const allocated = others.reduce(
          (total, resource) => ({
            memoryMb: total.memoryMb + resource.memoryMb,
            cpus: total.cpus + resource.cpus,
          }),
          { memoryMb: 0, cpus: 0 },
        );
        // A retried create keeps its original reservation and never creates a second machine.
        const existing =
          action === "create"
            ? snapshot.resources.find((r) => r.id === `ra-${(limits as CreateResource).requestId}`)
            : null;
        if (existing) return;
        if (
          allocated.memoryMb + limits.memoryMb > snapshot.capacity.memoryMb ||
          allocated.cpus + limits.cpus > snapshot.capacity.cpus
        )
          throw new ResourceInputError("ทรัพยากรที่ว่างไม่เพียงพอ ลด RAM หรือ CPU แล้วลองอีกครั้ง");
        if (action === "create") await this.provider.create(limits as CreateResource);
        else await this.provider.resize(id, limits);
      } else if (action === "remove") {
        if (current?.state === "running") throw new ResourceInputError("หยุดเครื่องก่อนลบ");
        await this.provider.remove(id);
      } else {
        await this.provider.setRunning(id, action === "start");
      }
    } finally {
      this.writing = false;
    }
  }
}
