import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeSandboxProvider } from "@rakazo/adapters";
import { runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const token = "a".repeat(64);
const origin = "http://127.0.0.1:5173";
const password = "fixture-login-password-123";

describe.skipIf(!databaseUrl)("deployment account administration", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "rakazo-users-"));
    handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir: directory,
      deploymentAdminToken: token,
      signupsEnabled: "false",
      authSecret: "fixture-auth-secret-at-least-32-characters",
      authUrl: origin,
      webOrigin: origin,
      sandbox: new FakeSandboxProvider(),
      wakeupDriver: "memory",
    });
  });
  afterAll(async () => {
    await handles?.stop();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  function admin(
    action = "",
    body?: object,
    authorization = `Bearer ${token}`,
    extra: Record<string, string> = {},
  ) {
    return handles.app.request(`/api/deployment-admin/users${action ? `/${action}` : ""}`, {
      method: body ? "POST" : "GET",
      headers: { authorization, "content-type": "application/json", ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  function login(email: string, value = password) {
    return handles.app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email, password: value }),
    });
  }

  it("admits only the separate server credential, never browser origins or ordinary login cookies", async () => {
    expect((await admin("", undefined, "")).status).toBe(401);
    expect((await admin("", undefined, "Bearer wrong")).status).toBe(401);
    expect((await admin("", undefined, `Bearer ${"é".repeat(64)}`)).status).toBe(401);
    expect((await admin("", undefined, `Bearer ${token}`, { origin })).status).toBe(401);
    expect(
      (
        await handles.app.request("/api/deployment-admin/users", {
          headers: { cookie: "resource_admin=fake" },
        })
      ).status,
    ).toBe(401);
  });

  it("provisions a real login with signup closed, updates credentials, revokes sessions and deletes content", async () => {
    const requestId = randomUUID();
    const email = `${requestId}@example.test`;
    const nextEmail = `updated-${requestId}@example.test`;
    const input = { requestId, name: "Fixture user", email, password };
    const signup = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    expect(signup.ok).toBe(false);
    expect((await admin("create", { ...input, password: "short" })).status).toBe(400);
    expect((await admin("create", { ...input, role: "admin" })).status).toBe(400);
    const created = await admin("create", input);
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({
      id: requestId,
      email,
      hasPassword: true,
      emailVerified: false,
    });
    expect((await admin("create", input)).status).toBe(200);
    expect(
      (await admin("create", { ...input, requestId: randomUUID(), email: email.toUpperCase() }))
        .status,
    ).toBe(409);
    const listing = await handles.app.request(`/api/deployment-admin/users?q=${email}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listing.status, await listing.clone().text()).toBe(200);
    const listed = await listing.json();
    expect(listed.total).toBe(1);
    expect(listed.users[0]).not.toHaveProperty("accounts");
    expect(JSON.stringify(listed)).not.toContain(password);
    const signedIn = await login(email);
    expect(signedIn.status).toBe(200);
    const sessionCookie = signedIn.headers.get("set-cookie")!;
    expect(
      (
        await handles.app.request("/api/deployment-admin/users", {
          headers: { cookie: sessionCookie },
        })
      ).status,
    ).toBe(401);
    const before = await runAsSystem("read fixture access", () =>
      handles.prisma.session.count({ where: { userId: requestId } }),
    );
    expect(before).toBeGreaterThan(0);
    expect((await admin("update", { id: requestId, name: "Renamed fixture", email })).status).toBe(
      200,
    );
    expect(
      await runAsSystem("read unchanged fixture sessions", () =>
        handles.prisma.session.count({ where: { userId: requestId } }),
      ),
    ).toBe(before);
    await runAsSystem("set managed fixture", () =>
      handles.prisma.scimSubject.create({
        data: {
          id: requestId,
          userId: requestId,
          profileSourceId: "fixture-directory",
          revision: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }),
    );
    expect((await admin("update", { id: requestId, name: "Blocked fixture", email })).status).toBe(
      409,
    );
    expect((await admin("remove", { id: requestId, confirmation: email })).status).toBe(409);
    await runAsSystem("release managed fixture", () =>
      handles.prisma.scimSubject.delete({ where: { id: requestId } }),
    );

    await runAsSystem("mark fixture verified", () =>
      handles.prisma.user.update({ where: { id: requestId }, data: { emailVerified: true } }),
    );
    const changedEmail = await admin("update", {
      id: requestId,
      name: "Updated fixture",
      email: nextEmail,
    });
    expect(changedEmail.status).toBe(200);
    expect(await changedEmail.json()).toMatchObject({ email: nextEmail, emailVerified: false });
    expect(
      await runAsSystem("read sessions after email change", () =>
        handles.prisma.session.count({ where: { userId: requestId } }),
      ),
    ).toBe(0);
    expect((await login(email)).ok).toBe(false);
    expect((await login(nextEmail)).status).toBe(200);
    const nextPassword = "another-fixture-password-456";
    expect(
      (
        await admin("update", {
          id: requestId,
          name: "Updated fixture",
          email: nextEmail,
          password: nextPassword,
        })
      ).status,
    ).toBe(200);
    expect(
      await runAsSystem("read fixture sessions", () =>
        handles.prisma.session.count({ where: { userId: requestId } }),
      ),
    ).toBe(0);
    expect((await login(email)).ok).toBe(false);
    expect((await login(nextEmail)).ok).toBe(false);
    expect((await login(nextEmail, nextPassword)).status).toBe(200);
    expect(
      (await admin("remove", { id: requestId, confirmation: "wrong@example.test" })).status,
    ).toBe(400);
    expect((await admin("remove", { id: requestId, confirmation: nextEmail })).status).toBe(200);
    expect((await login(nextEmail, nextPassword)).ok).toBe(false);
    await runAsSystem("verify fixture deletion", async () => {
      expect(await handles.prisma.user.count({ where: { id: requestId } })).toBe(0);
      expect(await handles.prisma.account.count({ where: { userId: requestId } })).toBe(0);
      expect(await handles.prisma.session.count({ where: { userId: requestId } })).toBe(0);
      expect(await handles.prisma.space.count({ where: { createdByUserId: requestId } })).toBe(0);
    });
  });
});
