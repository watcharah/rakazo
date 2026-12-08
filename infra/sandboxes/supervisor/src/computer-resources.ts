import type { ComputerResourceSnapshot, ResourceLimits } from "@rakazo/core/resource-admin";
import { ClientError } from "@rakazo/core/resource-admin";
import type Docker from "dockerode";

export async function computerResources(
  docker: Docker,
  image: string,
): Promise<ComputerResourceSnapshot> {
  const [capacity, listed] = await Promise.all([
    docker.info(),
    docker.listContainers({ all: true }),
  ]);
  const resources: ComputerResourceSnapshot["resources"] = [];
  for (const item of listed) {
    const labels = item.Labels ?? {};
    if (labels["rakazo.managed"] !== "true" && item.Image !== image) continue;
    const spaceId = labels["rakazo.spaceId"] ?? labels["rakazo.workspaceId"];
    const botId = labels["rakazo.botId"];
    if (!spaceId || !botId) continue;
    try {
      const info = await docker.getContainer(item.Id).inspect();
      resources.push({
        id: info.Id,
        name: info.Name.replace(/^\//, ""),
        botId,
        spaceId,
        state: info.State.Running ? "running" : "stopped",
        memoryMb: (info.HostConfig.Memory || capacity.MemTotal) / 1048576,
        cpus: info.HostConfig.NanoCpus
          ? info.HostConfig.NanoCpus / 1e9
          : (info.HostConfig.CpuQuota ?? 0) > 0
            ? (info.HostConfig.CpuQuota ?? 0) / (info.HostConfig.CpuPeriod || 100000)
            : capacity.NCPU,
      });
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode !== 404) throw error;
    }
  }
  return {
    capacity: { memoryMb: Math.floor(capacity.MemTotal / 1048576), cpus: capacity.NCPU },
    resources,
  };
}

export async function resizeComputerResources(
  container: Pick<Docker.Container, "update">,
  info: Docker.ContainerInspectInfo,
  limits: ResourceLimits,
) {
  const memory = limits.memoryMb * 1048576;
  if (info.State.Running && (!info.HostConfig.Memory || memory < info.HostConfig.Memory))
    throw new ClientError("CONFLICT", "ลด RAM ได้เมื่อเครื่องหยุดแล้วเท่านั้น เพื่อไม่ให้งานที่กำลังทำอยู่หยุดทำงาน");
  const swap = info.HostConfig.MemorySwap ?? 0;
  await container.update({
    Memory: memory,
    MemorySwap: swap === -1 ? -1 : memory + Math.max(0, swap - (info.HostConfig.Memory ?? 0)),
    NanoCpus: limits.cpus * 1e9,
  });
}
