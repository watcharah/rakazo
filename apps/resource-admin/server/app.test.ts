import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { ResourceBackend } from "@rakazo/core/resource-admin";
import { describe, expect, it } from "vitest";
import { adminHandler } from "./app.js";
import { authFixture, testPassword as password } from "./auth.test-support.js";
import type { RakazoUsers } from "./users.js";

async function fixture(
  secure = false,
  publicDir = "/nonexistent-public-directory",
  users?: Pick<RakazoUsers, "request">,
) {
  let reads = 0;
  const resized: unknown[] = [];
  const provider: ResourceBackend = {
    async snapshot() {
      reads++;
      return { capacity: { memoryMb: 4096, cpus: 4 }, resources: [] };
    },
    async resize(input) {
      resized.push(input);
    },
  };
  const { auth } = await authFixture();
  const handler = adminHandler(provider, auth, publicDir, secure, users);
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
  return { request, reads: () => reads, resized };
}

describe("admin HTTP boundary", () => {
  it("keeps user management behind the separate admin session and same-origin protection", async () => {
    const calls: unknown[] = [];
    const { request } = await fixture(false, "/nonexistent-public-directory", {
      async request(action, query, body) {
        calls.push({ action, query: query.toString(), body });
        return { users: [], total: 0 };
      },
    });
    expect(
      (
        await request(
          "/admin/api/users",
          "GET",
          undefined,
          "better-auth.session_token=ordinary-user",
        )
      ).status,
    ).toBe(401);
    expect((await request("/admin/api/users/create", "POST", {})).status).toBe(401);
    expect(calls).toHaveLength(0);
    const login = await request("/admin/api/login", "POST", { password });
    const cookie = login.headers["set-cookie"]!;
    expect(
      (await request("/admin/api/users/create", "POST", {}, cookie, "https://other.example.test"))
        .status,
    ).toBe(403);
    expect(calls).toHaveLength(0);
    expect(
      (await request("/admin/api/users?q=fixture&page=2", "GET", undefined, cookie)).status,
    ).toBe(200);
    expect(calls).toEqual([{ action: "list", query: "q=fixture&page=2", body: undefined }]);
    expect(
      (await request("/admin/api/users/create", "POST", { name: "Fixture" }, cookie)).status,
    ).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it("refuses unauthenticated reads and writes before reaching the engine", async () => {
    const { request, reads } = await fixture();
    expect((await request("/admin/api/resources")).status).toBe(401);
    expect((await request("/admin/api/resources/create", "POST", {})).status).toBe(401);
    expect((await request("/admin/api/password", "POST", {})).status).toBe(401);
    expect(reads()).toBe(0);
  });

  it("requires the same origin for login and mutations", async () => {
    const { request, reads } = await fixture();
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

  it("forwards only resizing to the main backend and exposes no standalone computer actions", async () => {
    const { request, resized } = await fixture();
    const login = await request("/admin/api/login", "POST", { password });
    const cookie = login.headers["set-cookie"]!;
    const input = { id: "computer-1", providerRef: "container-1", memoryMb: 4096, cpus: 1 };
    expect((await request("/admin/api/resources/resize", "POST", input, cookie)).status).toBe(200);
    for (const action of ["create", "start", "stop", "remove"])
      expect((await request(`/admin/api/resources/${action}`, "POST", input, cookie)).status).toBe(
        404,
      );
    expect(resized).toEqual([input]);
  });

  it("loads authenticated data and revokes the cookie on logout", async () => {
    const { request, reads } = await fixture();
    const login = await request("/admin/api/login", "POST", { password });
    const cookie = login.headers["set-cookie"]!;
    expect((await request("/admin/api/resources", "GET", undefined, cookie)).status).toBe(200);
    expect(reads()).toBe(1);
    expect((await request("/admin/api/logout", "POST", {}, cookie)).status).toBe(200);
    expect((await request("/admin/api/resources", "GET", undefined, cookie)).status).toBe(401);
  });

  it("requires the old password and matching confirmation, then revokes existing cookies", async () => {
    const { request } = await fixture();
    const next = "new-example-password-for-http";
    const login = await request("/admin/api/login", "POST", { password });
    const cookie = login.headers["set-cookie"]!;
    const body = { currentPassword: password, newPassword: next, confirmation: next };
    expect(
      (await request("/admin/api/password", "POST", body, cookie, "http://example.invalid")).status,
    ).toBe(403);
    const wrong = await request(
      "/admin/api/password",
      "POST",
      { ...body, currentPassword: "wrong" },
      cookie,
    );
    expect(wrong.status).toBe(403);
    expect(JSON.parse(wrong.body).code).toBe("CURRENT_PASSWORD_INVALID");
    const mismatch = await request(
      "/admin/api/password",
      "POST",
      { ...body, confirmation: "different" },
      cookie,
    );
    expect(mismatch.status).toBe(400);
    expect(JSON.parse(mismatch.body).code).toBe("PASSWORD_CONFIRMATION_MISMATCH");
    const changed = await request("/admin/api/password", "POST", body, cookie);
    expect(changed.status).toBe(200);
    expect(changed.headers["set-cookie"]).toContain("Max-Age=0");
    expect((await request("/admin/api/resources", "GET", undefined, cookie)).status).toBe(401);
    expect((await request("/admin/api/login", "POST", { password })).status).toBe(401);
    const fresh = await request("/admin/api/login", "POST", { password: next });
    expect(fresh.status).toBe(200);
    expect(
      (await request("/admin/api/resources", "GET", undefined, fresh.headers["set-cookie"])).status,
    ).toBe(200);
  });

  it("does not expose server paths or source files through static routes", async () => {
    const { request } = await fixture();
    expect((await request("/server.js")).status).toBe(404);
    const response = await request("/admin/assets/..%2f..%2fserver.js");
    expect(response.status).toBe(404);
    expect(response.body).not.toContain("nonexistent-public-directory");
  });

  it("requires HTTPS origins and Secure cookies on the public proxy, while retaining loopback access", async () => {
    const { request } = await fixture(true);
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
      const { request } = await fixture(false, directory);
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
