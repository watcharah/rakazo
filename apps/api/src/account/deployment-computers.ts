import type { ComputerResourceProvider, ResourceSnapshot } from "@rakazo/core/resource-admin";
import { ClientError, resourceLimits } from "@rakazo/core/resource-admin";
import { runAsSystem } from "@rakazo/db";
import type { RouterDeps } from "../router.js";

export class DeploymentComputers {
  constructor(
    private readonly prisma: RouterDeps["prisma"],
    private readonly provider: ComputerResourceProvider,
  ) {}

  async snapshot(): Promise<ResourceSnapshot> {
    return runAsSystem("list computer resources for the deployment operator", async () => {
      const [snapshot, computers] = await Promise.all([
        this.provider.snapshot(),
        this.prisma.computer.findMany({
          where: { kind: "docker", providerRef: { not: null } },
          select: {
            id: true,
            providerRef: true,
            homeKey: true,
            spaceId: true,
            userId: true,
            scope: true,
            space: { select: { name: true } },
          },
        }),
      ]);
      const users = await this.prisma.user.findMany({
        where: { id: { in: [...new Set(computers.map((c) => c.userId))] } },
        select: { id: true, name: true, email: true },
      });
      const resources: ResourceSnapshot["resources"] = [];
      for (const computer of computers) {
        const resource = snapshot.resources.find(
          (r) =>
            r.id === computer.providerRef &&
            r.botId === computer.homeKey &&
            r.spaceId === computer.spaceId,
        );
        if (!resource) continue;
        const owner = users.find((u) => u.id === computer.userId);
        resources.push({
          id: computer.id,
          providerRef: resource.id,
          name: resource.name,
          space: computer.space.name,
          state: resource.state,
          memoryMb: resource.memoryMb,
          cpus: resource.cpus,
          owner: owner ? { name: owner.name, email: owner.email } : undefined,
          shared: computer.scope === "team",
        });
      }
      resources.sort(
        (a, b) =>
          Number(b.state === "running") - Number(a.state === "running") ||
          a.name.localeCompare(b.name, "th", { numeric: true }),
      );
      return { capacity: snapshot.capacity, resources };
    });
  }

  async resize(input: unknown) {
    const limits = resourceLimits(input);
    const id = (input as { id?: unknown }).id;
    if (typeof id !== "string" || !id || id.length > 128)
      throw new ClientError("BAD_REQUEST", "ไม่พบเครื่องนี้");
    return runAsSystem("resize computer resources for the deployment operator", async () => {
      const computer = await this.prisma.computer.findUnique({
        where: { id },
        select: { kind: true, providerRef: true, homeKey: true, spaceId: true },
      });
      if (computer?.kind !== "docker" || !computer.providerRef)
        throw new ClientError("NOT_FOUND", "ไม่พบเครื่องนี้");
      if ((input as { providerRef?: unknown }).providerRef !== computer.providerRef)
        throw new ClientError("CONFLICT", "computer เปลี่ยนไปแล้ว กรุณารีเฟรชก่อนปรับทรัพยากร");
      await this.provider.resize(
        computer.providerRef,
        { botId: computer.homeKey, spaceId: computer.spaceId },
        limits,
      );
      return { ok: true };
    });
  }
}
