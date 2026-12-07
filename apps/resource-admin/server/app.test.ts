import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { ResourceProvider } from "@rakazo/core/resource-admin";
import { ResourceManager } from "@rakazo/core/resource-admin";
import { describe, expect, it } from "vitest";
import { adminHandler } from "./app.js";
import { AdminAuth } from "./auth.js";

const password = "example-password-for-offline-tests";
function fixture(secure = false, publicDir = "/nonexistent-public-directory") {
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
  const handler = adminHandler(new ResourceManager(provider), auth, publicDir, secure);
  async function request(
    path: string,
    method = "GET",
    body?: unknown,
    cookie?: string,
    origin = "http://localhost:5184",
    host = "localhost:5184",
  ) {
    const headers: Record<string, string> = {};
    const result = { status: 0, body: "", headers };
    const req = Object.assign(
      Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]),
      { url: path, method, headers: { host, origin, cookie } },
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
        result.body = value === undefined ? "" : String(value);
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
    const response = await request("/admin/assets/..%2f..%2fserver.js");
    expect(response.status).toBe(404);
    expect(response.body).not.toContain("nonexistent-public-directory");
  });

  it("requires HTTPS origins and Secure cookies on the public proxy, while retaining loopback access", async () => {
    const { request } = fixture(true);
    const login = await request(
      "/admin/api/login",
      "POST",
      { password },
      undefined,
      "https://admin.example.com",
      "admin.example.com",
    );
    expect(login.status).toBe(200);
    expect(login.headers["set-cookie"]).toContain("; Secure");
    expect(
      (
        await request(
          "/admin/api/login",
          "POST",
          { password },
          undefined,
          "http://admin.example.com",
          "admin.example.com",
        )
      ).status,
    ).toBe(403);
    const local = await request("/admin/api/login", "POST", { password });
    expect(local.status).toBe(200);
    expect(local.headers["set-cookie"]).not.toContain("; Secure");
  });

  it("serves the admin shell and assets under /admin without taking over main-app assets", async () => {
    const directory = await mkdtemp(join(tmpdir(), "resource-admin-static-"));
    try {
      await mkdir(join(directory, "assets"));
      await writeFile(join(directory, "index.html"), "admin shell");
      await writeFile(join(directory, "assets", "index.js"), "admin asset");
      const { request } = fixture(false, directory);
      expect((await request("/admin")).body).toBe("admin shell");
      expect((await request("/admin/")).body).toBe("admin shell");
      expect((await request("/admin/assets/index.js")).body).toBe("admin asset");
      expect((await request("/assets/index.js")).status).toBe(404);
      expect((await request("/admin/api/resources")).status).toBe(401);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
