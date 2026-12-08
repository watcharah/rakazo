import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const origin = new URL(process.argv[2] ?? "http://127.0.0.1:5184").origin;
const password = (
  await readFile(process.argv[3] ?? new URL("./.local/admin-password", import.meta.url), "utf8")
).trim();
let cookie = "";
async function request(path, body, expected = 200) {
  const response = await fetch(`${origin}/admin/api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { origin, cookie, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
  return result;
}

await request("resources", undefined, 401);
await request("login", { password });
const snapshot = await request("resources");
assert.ok(snapshot.capacity.memoryMb > 0 && snapshot.capacity.cpus > 0);
for (const resource of snapshot.resources) {
  assert.ok(resource.id && resource.name && resource.space);
  assert.ok(resource.owner?.name && resource.owner?.email);
  assert.ok(resource.memoryMb > 0 && resource.cpus > 0);
}
await request("resources/resize", { id: "unknown-computer", memoryMb: 1024, cpus: 1 }, 404);
await request("resources/resize", { memoryMb: 0, cpus: 1 }, 400);
await request("resources/create", {}, 404);
const stream = await fetch(`${origin}/admin/api/notifications/subscribe`, {
  headers: { cookie },
  signal: AbortSignal.timeout(10000),
});
assert.equal(stream.status, 200);
const reader = stream.body.getReader();
let signals = "";
const decoder = new TextDecoder();
while ((signals.match(/event: resources/g) ?? []).length < 2) {
  const next = await reader.read();
  assert.equal(next.done, false);
  signals += decoder.decode(next.value, { stream: true });
}
await reader.cancel();
console.log(
  `Passed: authentication, ${snapshot.resources.length} real computers with owners, validation, notifications. No computer was changed.`,
);
