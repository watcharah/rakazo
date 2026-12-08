import { ClientError } from "../primitives/client-error.js";

export { ClientError } from "../primitives/client-error.js";

export type ResourceLimits = { memoryMb: number; cpus: number };
export type ManagedResource = ResourceLimits & {
  id: string;
  providerRef: string;
  name: string;
  space: string;
  state: "running" | "stopped";
  owner?: { name: string; email: string };
  shared?: boolean;
};
export type ComputerResource = ResourceLimits & {
  id: string;
  name: string;
  botId: string;
  spaceId: string;
  state: "running" | "stopped";
};
export type ComputerResourceSnapshot = {
  capacity: ResourceLimits;
  resources: ComputerResource[];
};
export type ResourceSnapshot = {
  capacity: ResourceLimits;
  resources: ManagedResource[];
};
export interface ComputerResourceProvider {
  snapshot(): Promise<ComputerResourceSnapshot>;
  resize(
    ref: string,
    identity: { botId: string; spaceId: string },
    limits: ResourceLimits,
  ): Promise<void>;
}

export interface ResourceBackend {
  snapshot(): Promise<ResourceSnapshot>;
  resize(input: unknown): Promise<unknown>;
  notifications?(signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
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
