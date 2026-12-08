import type { ComputerResourceSnapshot, ResourceLimits } from "@rakazo/core/resource-admin";
import { ClientError } from "@rakazo/core/resource-admin";

/** Uses the existing supervisor; the admin service never receives the host Docker socket. */
export class DockerComputerResources {
  constructor(
    private readonly endpoint: string,
    private readonly token: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  private async call(
    path: string,
    body?: unknown,
    identity?: { botId: string; spaceId: string },
    signal = AbortSignal.timeout(30_000),
  ) {
    const response = await this.request(`${this.endpoint.replace(/\/$/, "")}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json",
        ...(identity
          ? {
              "x-rakazo-bot-id": identity.botId,
              "x-rakazo-space-id": identity.spaceId,
            }
          : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal,
    });
    if (!response.ok) {
      const value = response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : null;
      throw new ClientError(
        response.status === 409
          ? "CONFLICT"
          : response.status === 400
            ? "BAD_REQUEST"
            : response.status === 404
              ? "NOT_FOUND"
              : "SERVICE_UNAVAILABLE",
        value?.error ?? "เชื่อมต่อระบบ computer ไม่สำเร็จ กรุณาลองอีกครั้ง",
      );
    }
    return response;
  }

  async snapshot(): Promise<ComputerResourceSnapshot> {
    return (await this.call("/resources")).json();
  }

  notifications(signal: AbortSignal) {
    return this.call("/resources/subscribe", undefined, undefined, signal);
  }

  async resize(ref: string, identity: { botId: string; spaceId: string }, limits: ResourceLimits) {
    await this.call(`/computers/${encodeURIComponent(ref)}/resources`, limits, identity);
  }
}
