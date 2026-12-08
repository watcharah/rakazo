import { readFile } from "node:fs/promises";
import type { ClientErrorKind } from "@rakazo/core";
import type { ResourceSnapshot } from "@rakazo/core/resource-admin";
import { ClientError } from "@rakazo/core/resource-admin";

/** This credential never reaches the browser or shares the admin login's password. */
export class RakazoUsers {
  constructor(
    private readonly baseURL: string,
    private readonly token: string,
  ) {}

  static async configured(env = process.env): Promise<RakazoUsers | undefined> {
    if (!env.RAKAZO_API_URL && !env.RAKAZO_DEPLOYMENT_ADMIN_TOKEN_FILE) return undefined;
    if (!env.RAKAZO_API_URL || !env.RAKAZO_DEPLOYMENT_ADMIN_TOKEN_FILE)
      throw new Error("Configure both the Rakazo API URL and deployment admin token file");
    const url = new URL(env.RAKAZO_API_URL);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw new Error("The Rakazo API URL must be an HTTP origin");
    const token = (await readFile(env.RAKAZO_DEPLOYMENT_ADMIN_TOKEN_FILE, "utf8")).trim();
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Invalid deployment admin token");
    return new RakazoUsers(url.origin, token);
  }

  async request(
    action: "list" | "create" | "update" | "remove",
    query: URLSearchParams,
    body?: unknown,
  ) {
    const url = new URL(
      `/api/deployment-admin/users${action === "list" ? "" : `/${action}`}`,
      this.baseURL,
    );
    if (action === "list") {
      url.searchParams.set("q", query.get("q") ?? "");
      url.searchParams.set("page", query.get("page") ?? "1");
    }
    return this.call(
      url,
      action === "list" ? "GET" : "POST",
      body,
      action === "remove" ? 16 * 60_000 : 30_000,
    );
  }

  async resources(): Promise<ResourceSnapshot> {
    return this.call(new URL("/api/deployment-admin/computers", this.baseURL), "GET");
  }

  async resize(body: unknown) {
    return this.call(new URL("/api/deployment-admin/computers/resize", this.baseURL), "POST", body);
  }

  async resourceNotifications(signal: AbortSignal) {
    const response = await fetch(
      new URL("/api/deployment-admin/computers/subscribe", this.baseURL),
      {
        headers: { authorization: `Bearer ${this.token}` },
        redirect: "error",
        signal,
      },
    );
    if (!response.ok || !response.body)
      throw new ClientError("SERVICE_UNAVAILABLE", "เชื่อมต่อการอัปเดต computer ไม่สำเร็จ");
    return response.body;
  }

  private async call(url: URL, method: "GET" | "POST", body?: unknown, timeout = 30_000) {
    const response = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    const value = response.headers.get("content-type")?.includes("application/json")
      ? await response.json()
      : null;
    if (!response.ok) {
      const kinds: Partial<Record<number, ClientErrorKind>> = {
        400: "BAD_REQUEST",
        401: "SERVICE_UNAVAILABLE",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        429: "TOO_MANY_REQUESTS",
      };
      const kind = kinds[response.status];
      throw new ClientError(
        kind ?? "SERVICE_UNAVAILABLE",
        value?.error ?? "เชื่อมต่อ backend หลักไม่สำเร็จ กรุณาลองอีกครั้ง",
      );
    }
    return value;
  }
}
