import { chmod, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";

/** node-pty 1.1.0's macOS prebuilt helpers ship without their executable bits. */
export async function prepareTerminal() {
  const require = createRequire(import.meta.url);
  const root = path.dirname(require.resolve("node-pty/package.json"));
  for (const arch of ["arm64", "x64"]) {
    const helper = path.join(root, "prebuilds", `darwin-${arch}`, "spawn-helper");
    try {
      const info = await stat(helper);
      await chmod(helper, info.mode | 0o111);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}

export async function buildDesktopAside(root) {
  await prepareTerminal();
  await build({
    absWorkingDir: root,
    entryPoints: ["src/main/builtins/aside/terminal-worker.ts"],
    outfile: path.join(root, "dist", "terminal-worker.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    external: ["node-pty"],
  });
}
