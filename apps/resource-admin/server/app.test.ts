import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { ResourceProvider } from "@rakazo/core/resource-admin";
import { ResourceManager } from "@rakazo/core/resource-admin";
import { describe, expect, it } from "vitest";
import { adminHandler } from "./app.js";
import { AdminAuth } from "./auth.js";

const password = "example-password-for-offline-tests";
function fixture() {
  let reads = 0;
  const provider: ResourceProvider = {
    async snapshot() {
      reads++;
      return { capacity: { memoryMb: 4096, cpus: 4 }, resources: [] };
    },
    async create() {},
    async resize() {},
    async setRunning() {},
    async remove() {},
  };
  const auth = new AdminAuth(password);
  const handler = adminHandler(
    new ResourceManager(provider),
    auth,
    "/nonexistent-public-directory",
  );
  async function request(
    path: string,
    method = "GET",
    body?: unknown,
    cookie?: string,
    origin = "http://localhost:5184",
  ) {
    const headers: Record<string, string> = {};
    const result = { status: 0, body: "", headers };
    const req = Object.assign(
      Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]),
      { url: path, method, headers: { host: "localhost:5184", origin, cookie } },
    ) as unknown as IncomingMessage;
    const res = Object.assign(new EventEmitter(), {
      headersSent: false,
      setHeader(key: string, value: string) {
        headers[key] = value;
      },
      writeHead(status: number, values?: Record<string, string>) {
        result.status = status;
        Object.assign(headers, values);
      },
      end(value?: string) {
        result.body = value ?? "";
      },
    }) as unknown as ServerResponse;
    await handler(req, res);
    return result;
  }
  return { request, reads: () => reads };
}

describe("admin HTTP boundary", () => {
  it("refuses unauthenticated reads and writes before reaching the engine", async () => {
    const { request, reads } = fixture();
    expect((await request("/admin/api/resources")).status).toBe(401);
    expect((await request("/admin/api/resources/create", "POST", {})).status).toBe(401);
    expect(reads()).toBe(0);
  });

  it("requires the same origin for login and mutations", async () => {
    const { request, reads } = fixture();
    expect(
      (await request("/admin/api/login", "POST", { password }, undefined, "http://example.invalid"))
        .status,
    ).toBe(403);
    const login = await request("/admin/api/login", "POST", { password });
    const cookie = login.headers["set-cookie"]!;
    expect(cookie).toContain("HttpOnly; SameSite=Strict");
    expect(
      (await request("/admin/api/resources/start", "POST", {}, cookie, "http://example.invalid"))
        .status,
    ).toBe(403);
    expect(reads()).toBe(0);
  });

  it("loads authenticated data and revokes the cookie on logout", async () => {
    const { request, reads } = fixture();
    const login = await request("/admin/api/login", "POST", { password });
    const cookie = login.headers["set-cookie"]!;
    expect((await request("/admin/api/resources", "GET", undefined, cookie)).status).toBe(200);
    expect(reads()).toBe(1);
    expect((await request("/admin/api/logout", "POST", {}, cookie)).status).toBe(200);
    expect((await request("/admin/api/resources", "GET", undefined, cookie)).status).toBe(401);
  });

  it("does not expose server paths or source files through static routes", async () => {
    const { request } = fixture();
    expect((await request("/server.js")).status).toBe(404);
    const response = await request("/assets/..%2f..%2fserver.js");
    expect(response.status).toBe(404);
    expect(response.body).not.toContain("nonexistent-public-directory");
  });
});
