import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AdminAuth } from "./auth.js";
import { authFixture, testPassword as password } from "./auth.test-support.js";

describe("single admin sessions", () => {
  it("checks passwords and rejects tampered, expired and logged-out cookies", async () => {
    let now = 100000;
    const { auth } = await authFixture(() => now);
    expect(await auth.login("wrong")).toBeNull();
    const token = (await auth.login(password))!;
    expect(auth.expires(`resource_admin=${token}`)).toBe(now + 28800000);
    expect(auth.expires(`resource_admin=${token}0`)).toBe(0);
    expect(auth.expires("resource_admin=bad")).toBe(0);
    auth.logout();
    expect(auth.expires(`resource_admin=${token}`)).toBe(0);
    const fresh = (await auth.login(password))!;
    now += 28800001;
    expect(auth.expires(`resource_admin=${fresh}`)).toBe(0);
  });

  it("shares a guess limit between sign-in and changing a password", async () => {
    let now = 100000;
    const { auth } = await authFixture(() => now);
    for (let n = 0; n < 4; n++) expect(await auth.login("wrong")).toBeNull();
    await expect(auth.changePassword("wrong", password, password)).rejects.toMatchObject({
      code: "CURRENT_PASSWORD_INVALID",
    });
    await expect(auth.login(password)).rejects.toMatchObject({ kind: "TOO_MANY_REQUESTS" });
    now += 60000;
    expect(await auth.login(password)).toBeTruthy();
  });

  it("persists a salted hash, revokes every session, and never falls back to the bootstrap password after restart", async () => {
    const { auth, authFile, bootstrapFile } = await authFixture();
    const next = "a-different-example-password";
    const first = (await auth.login(password))!;
    const second = (await auth.login(password))!;
    await expect(auth.changePassword("wrong", next, next)).rejects.toMatchObject({
      code: "CURRENT_PASSWORD_INVALID",
    });
    await auth.changePassword(password, next, next);
    expect(auth.expires(`resource_admin=${first}`)).toBe(0);
    expect(auth.expires(`resource_admin=${second}`)).toBe(0);
    expect(await auth.login(password)).toBeNull();
    expect(await auth.login(next)).toBeTruthy();
    const record = await readFile(authFile, "utf8");
    expect(record).not.toContain(next);
    expect(record).not.toContain(password);
    await rm(bootstrapFile);
    const restarted = await AdminAuth.open(authFile, bootstrapFile);
    expect(await restarted.login(next)).toBeTruthy();
    expect(await restarted.login(password)).toBeNull();
  });

  it("keeps the old credential and sessions when saving the replacement fails", async () => {
    const { auth, authFile, bootstrapFile, directory } = await authFixture();
    const token = (await auth.login(password))!;
    const state = join(directory, "state");
    const backup = join(directory, "backup");
    await rename(state, backup);
    await writeFile(state, "blocked");
    try {
      await expect(
        auth.changePassword(password, "another-example-password", "another-example-password"),
      ).rejects.toThrow();
      expect(auth.expires(`resource_admin=${token}`)).toBeGreaterThan(0);
      expect(await auth.login(password)).toBeTruthy();
    } finally {
      await rm(state);
      await rename(backup, state);
    }
    expect(await (await AdminAuth.open(authFile, bootstrapFile)).login(password)).toBeTruthy();
  });

  it.each(['{"version":99}', "{invalid-json"])(
    "refuses malformed storage instead of resetting the password",
    async (stored) => {
      const { authFile, bootstrapFile } = await authFixture();
      await writeFile(authFile, stored);
      await expect(AdminAuth.open(authFile, bootstrapFile)).rejects.toThrow(
        "Invalid admin password record",
      );
    },
  );

  it("does not grant an old-password login while a password replacement is in flight", async () => {
    const { auth } = await authFixture();
    const next = "new-example-password-for-concurrency";
    const change = auth.changePassword(password, next, next);
    const login = auth.login(password);
    const competing = auth.changePassword(password, next, next);
    await expect(login).resolves.toBeNull();
    await expect(competing).rejects.toMatchObject({ kind: "CONFLICT" });
    await change;
    expect(await auth.login(password)).toBeNull();
    expect(await auth.login(next)).toBeTruthy();
  });

  it.each([
    ["short", "short", "NEW_PASSWORD_INVALID"],
    ["valid-new-example-password", "different-example-password", "PASSWORD_CONFIRMATION_MISMATCH"],
  ])("rejects invalid new passwords and confirmations", async (next, confirmation, code) => {
    const { auth } = await authFixture();
    await expect(auth.changePassword(password, next, confirmation)).rejects.toMatchObject({ code });
    expect(await auth.login(password)).toBeTruthy();
  });
});
