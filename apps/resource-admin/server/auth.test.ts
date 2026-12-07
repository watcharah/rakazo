import { describe, expect, it } from "vitest";
import { AdminAuth } from "./auth.js";

const password = "example-password-for-offline-tests";
describe("single admin sessions", () => {
  it("checks passwords and rejects tampered, expired and logged-out cookies", () => {
    let now = 100000;
    const auth = new AdminAuth(password, () => now);
    expect(auth.login("wrong")).toBeNull();
    const token = auth.login(password)!;
    expect(auth.expires(`resource_admin=${token}`)).toBe(now + 28800000);
    expect(auth.expires(`resource_admin=${token}0`)).toBe(0);
    expect(auth.expires("resource_admin=bad")).toBe(0);
    auth.logout();
    expect(auth.expires(`resource_admin=${token}`)).toBe(0);
    const fresh = auth.login(password)!;
    now += 28800001;
    expect(auth.expires(`resource_admin=${fresh}`)).toBe(0);
  });

  it("limits guesses without a timer and rejects short startup passwords", () => {
    let now = 100000;
    const auth = new AdminAuth(password, () => now);
    for (let n = 0; n < 5; n++) expect(auth.login("wrong")).toBeNull();
    expect(auth.login(password)).toBeNull();
    now += 60000;
    expect(auth.login(password)).toBeTruthy();
    expect(() => new AdminAuth("short")).toThrow();
  });
});
