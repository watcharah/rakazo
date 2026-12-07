import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { AdminAuth } from "./auth.js";

export const testPassword = "example-password-for-offline-tests";

export async function authFixture(now: () => number = Date.now) {
  const directory = await mkdtemp(join(tmpdir(), "resource-admin-auth-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const bootstrapFile = join(directory, "bootstrap");
  const authFile = join(directory, "state", "admin-auth.json");
  await writeFile(bootstrapFile, `${testPassword}\n`, { mode: 0o600 });
  const auth = await AdminAuth.open(authFile, bootstrapFile, now);
  return { auth, authFile, bootstrapFile, directory };
}
