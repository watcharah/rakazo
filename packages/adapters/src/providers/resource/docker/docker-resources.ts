import type {
  CreateResource,
  ManagedResource,
  ResourceLimits,
  ResourceProvider,
} from "@rakazo/core/resource-admin";
import { ClientError } from "@rakazo/core/resource-admin";

const owner = "rakazo.resource-admin";
const image = "alpine:3.23";
type Container = {
  Id: string;
  Names: string[];
  State: string;
  Labels: Record<string, string>;
};
type Inspection = { HostConfig: { Memory: number; NanoCpus: number } };

export class DockerResources implements ResourceProvider {
  constructor(
    private readonly endpoint: string,
    private readonly budget: ResourceLimits,
    private readonly request: typeof fetch = fetch,
  ) {}

  private async call(path: string, method = "GET", body?: unknown) {
    const response = await this.request(`${this.endpoint}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok && response.status !== 304) {
      // Engine responses can contain internal paths. Keep them out of public errors.
      throw new ClientError("SERVICE_UNAVAILABLE", "Docker ทำรายการไม่สำเร็จ รีเฟรชแล้วลองอีกครั้ง");
    }
    return response;
  }

  async snapshot() {
    const [infoResponse, listResponse] = await Promise.all([
      this.call("/info"),
      this.call(
        `/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ label: [`${owner}=true`] }))}`,
      ),
    ]);
    const info = (await infoResponse.json()) as { MemTotal: number; NCPU: number };
    const containers = (await listResponse.json()) as Container[];
    const resources = await Promise.all(
      containers.map(async (container): Promise<ManagedResource> => {
        const details = (await (
          await this.call(`/containers/${container.Id}/json`)
        ).json()) as Inspection;
        return {
          id: container.Names[0]!.replace(/^\//, ""),
          name: container.Labels[`${owner}.name`] ?? "Container",
          space: container.Labels[`${owner}.space`] ?? "—",
          state: container.State === "running" ? "running" : "stopped",
          memoryMb: details.HostConfig.Memory / 1048576,
          cpus: details.HostConfig.NanoCpus / 1e9,
        };
      }),
    );
    return {
      capacity: {
        memoryMb: Math.min(this.budget.memoryMb, Math.floor(info.MemTotal / 1048576)),
        cpus: Math.min(this.budget.cpus, info.NCPU),
      },
      resources: resources.sort((a, b) => a.name.localeCompare(b.name, "th", { numeric: true })),
    };
  }

  async create(input: CreateResource) {
    // Pull once per create: the engine reuses existing layers, and no background worker is needed.
    const pull = await this.call(`/images/create?fromImage=${encodeURIComponent(image)}`, "POST");
    const result = await pull.text();
    if (result.split("\n").some((line) => line.trim() && JSON.parse(line).error)) {
      throw new ClientError("SERVICE_UNAVAILABLE", "ดาวน์โหลดอิมเมจไม่สำเร็จ กรุณาลองอีกครั้ง");
    }
    await this.call(`/containers/create?name=ra-${input.requestId}`, "POST", {
      Image: image,
      User: "65534:65534",
      Cmd: ["sleep", "infinity"],
      Labels: { [owner]: "true", [`${owner}.name`]: input.name, [`${owner}.space`]: input.space },
      HostConfig: {
        ...this.limits(input),
        NetworkMode: "none",
        ReadonlyRootfs: true,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges:true"],
        PidsLimit: 128,
        RestartPolicy: { Name: "unless-stopped" },
        LogConfig: { Type: "local", Config: { "max-size": "5m", "max-file": "2" } },
      },
    });
    // Created stopped; starting is an explicit action, so a failed start cannot duplicate creation.
  }

  private limits(limits: ResourceLimits) {
    return {
      Memory: limits.memoryMb * 1048576,
      MemorySwap: limits.memoryMb * 1048576,
      NanoCpus: limits.cpus * 1e9,
    };
  }

  private async owned(id: string) {
    if (!/^ra-[a-f0-9-]{36}$/i.test(id)) throw new ClientError("NOT_FOUND", "ไม่พบเครื่องนี้");
    const details = (await (await this.call(`/containers/${id}/json`)).json()) as {
      Config: { Labels: Record<string, string> };
    };
    if (details.Config.Labels[owner] !== "true") throw new ClientError("NOT_FOUND", "ไม่พบเครื่องนี้");
  }

  async resize(id: string, limits: ResourceLimits) {
    await this.owned(id);
    await this.call(`/containers/${id}/update`, "POST", this.limits(limits));
  }

  async setRunning(id: string, running: boolean) {
    await this.owned(id);
    await this.call(`/containers/${id}/${running ? "start" : "stop"}?t=10`, "POST");
  }

  async remove(id: string) {
    await this.owned(id);
    await this.call(`/containers/${id}`, "DELETE");
  }
}
