import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
const before = await request("resources");
const requestId = randomUUID();
const id = `ra-${requestId}`;
const stream = await fetch(`${origin}/admin/api/notifications/subscribe`, {
  headers: { cookie },
  signal: AbortSignal.timeout(120000),
});
assert.equal(stream.status, 200);
const reader = stream.body.getReader();
await reader.read();
try {
  await request("resources/create", {
    requestId,
    name: "Smoke worker",
    space: "Smoke test",
    memoryMb: 256,
    cpus: 0.25,
  });
  const signal = new TextDecoder().decode((await reader.read()).value);
  assert.match(signal, /event: resources\ndata: \{\}/);
  await request("resources/start", { id });
  let resource = (await request("resources")).resources.find((entry) => entry.id === id);
  assert.equal(resource.state, "running");
  await request("resources/resize", { id, memoryMb: 512, cpus: 0.5 });
  resource = (await request("resources")).resources.find((entry) => entry.id === id);
  assert.equal(resource.memoryMb, 512);
  assert.equal(resource.cpus, 0.5);
  await request("resources/remove", { id }, 400);
  console.log(
    "Passed: authentication, create, start, live RAM/CPU update, deletion guard, resource notifications.",
  );
} finally {
  await reader.cancel();
  const current = (await request("resources")).resources.find((entry) => entry.id === id);
  if (current) {
    await request("resources/stop", { id });
    await request("resources/remove", { id });
  }
}
assert.deepEqual((await request("resources")).resources, before.resources);
const oldCookie = cookie;
await request("logout", {});
cookie = oldCookie;
await request("resources", undefined, 401);
console.log("Passed: stop, remove, logout revocation; existing resources unchanged.");
