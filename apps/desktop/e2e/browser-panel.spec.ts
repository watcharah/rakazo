import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { _electron as electron, expect, test } from "@playwright/test";
import type { PageBrowserCommand, PageBrowserResult } from "@rakazo/adapters/panel-browser";
import type { RakazoDesktop } from "@rakazo/contracts";
import type { DesktopAsideEvent } from "@rakazo/contracts/builtins/aside";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import { shownWindow } from "./shown-window.js";

const scope = { spaceId: "space-browser", botId: "bot-browser" };
const fixture =
  "<!doctype html><title>Desktop browser fixture</title><main>Desktop fixture ready</main>";
const website = `<!doctype html><title>Panel website</title><main>
<label>Search<input aria-label="Search" onkeydown="window.keyEvents=(window.keyEvents||0)+1"></label><button onclick="document.querySelector('output').textContent=document.querySelector('input').value">Search</button>
<label>Password<input type="password" aria-label="Password" value="fake-password"></label>
<button onclick="document.querySelector('output').textContent='paid'">Pay $9.00</button><output>Ready</output></main>`;

let app: ElectronApplication;
let page: Page;
let userData: string;
let server: ReturnType<typeof createServer>;
let sockets: WebSocketServer;
let socket: WebSocket | undefined;
let origin: string;
let counter = 0;
const answers = new Map<string, { value?: PageBrowserResult; error?: string; done?: boolean }>();

test.beforeEach(async () => {
  socket = undefined;
  answers.clear();
  server = createServer((request, response) => {
    if (request.url === "/api/devices/pair") {
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(
          JSON.stringify({ deviceId: "desktop-browser", userId: "owner", token: "ab".repeat(32) }),
        );
    } else if (request.url === "/api/devices/self/session") response.writeHead(204).end();
    else if (request.url === "/api/monitoring/config")
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ dsn: null }));
    else
      response
        .writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end(request.url?.startsWith("/website") ? website : fixture);
  });
  sockets = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, connection, head) => {
    if (new URL(request.url!, "http://device").pathname !== "/api/devices/connect")
      return connection.destroy();
    sockets.handleUpgrade(request, connection, head, (client) => {
      socket = client;
      client.on("message", (data) => {
        const message = JSON.parse(data.toString());
        if (message.type === "frame")
          answers.set(message.id, { ...answers.get(message.id), ...message.frame });
      });
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The browser fixture has no port");
  origin = `http://127.0.0.1:${address.port}`;
  userData = await mkdtemp(path.join(tmpdir(), "rakazo-panel-browser-"));
  app = await electron.launch({
    args: ["."],
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, RAKAZO_PERFORMANCE_USER_DATA: userData, RAKAZO_WEB_URL: origin },
  });
  page = await shownWindow(app);
  await expect(page.getByText("Desktop fixture ready")).toBeVisible();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });
  await page.evaluate(() => {
    const target = window as typeof window & {
      rakazoDesktop: RakazoDesktop;
      browserEvents?: DesktopAsideEvent[];
    };
    target.browserEvents = [];
    target.rakazoDesktop.aside!.onEvent((event) => {
      target.browserEvents!.push(event);
      if (event.type === "open-browser")
        void target.rakazoDesktop.aside!.viewport(event.id, {
          x: 0,
          y: 80,
          width: 700,
          height: 500,
        });
    });
  });
  await expect.poll(() => socket?.readyState).toBe(1);
});

test.afterEach(async () => {
  await app?.close();
  for (const client of sockets.clients) client.terminate();
  sockets.close();
  server.closeAllConnections();
  server.close();
  await once(server, "close");
  await rm(userData, { recursive: true, force: true });
});

async function command(command: PageBrowserCommand) {
  const id = `request-${++counter}`;
  socket!.send(
    JSON.stringify({ type: "request", id, request: { method: "pageBrowser", ...scope, command } }),
  );
  try {
    await expect
      .poll(() => Boolean(answers.get(id)?.done || answers.get(id)?.error), { timeout: 15000 })
      .toBe(true);
  } catch (error) {
    console.error(
      "Browser request state",
      [...answers],
      await app.evaluate(({ webContents }) =>
        webContents.getAllWebContents().map((contents) => ({
          type: contents.getType(),
          url: contents.getURL(),
          loading: contents.isLoading(),
          debugger: contents.debugger.isAttached(),
        })),
      ),
    );
    throw error;
  }
  const response = answers.get(id)!;
  if (response.error) throw new Error(response.error);
  return response.value!;
}

async function readOutput() {
  return app.evaluate(({ webContents }, origin) => {
    const contents = webContents
      .getAllWebContents()
      .find((contents) => contents.getURL() === `${origin}/website`);
    return contents?.executeJavaScript("document.querySelector('output').textContent");
  }, origin);
}

test("the bot controls the same browser tab opened in the desktop panel", async () => {
  await page.evaluate(
    ({ origin, scope }) =>
      (window as typeof window & { rakazoDesktop: RakazoDesktop }).rakazoDesktop.aside!.open({
        id: "older-browser",
        kind: "browser",
        url: `${origin}/website?older`,
        scope,
      }),
    { origin, scope },
  );
  expect(
    await page.evaluate(
      ({ origin, scope }) =>
        (window as typeof window & { rakazoDesktop: RakazoDesktop }).rakazoDesktop.aside!.open({
          id: "manual-browser",
          kind: "browser",
          url: `${origin}/website`,
          scope,
        }),
      { origin, scope },
    ),
  ).toBe(true);
  await page.evaluate(() =>
    (window as typeof window & { rakazoDesktop: RakazoDesktop }).rakazoDesktop.aside!.viewport(
      "manual-browser",
      { x: 0, y: 80, width: 700, height: 500 },
    ),
  );
  const opened = await command({ command: "navigate", url: `${origin}/website` });
  expect(opened.ok).toBe(true);
  const field = opened.elements!.find((node) => node.role === "textbox" && node.name === "Search")!;
  const button = opened.elements!.find((node) => node.role === "button" && node.name === "Search")!;
  const result = await command({
    command: "act",
    actions: [
      { kind: "fill", ref: field.ref, text: "Same browser session" },
      { kind: "click", ref: button.ref },
    ],
  });
  expect(result.ok).toBe(true);
  expect(await readOutput()).toBe("Same browser session");
  const events = await page.evaluate(() =>
    (window as typeof window & { browserEvents: DesktopAsideEvent[] }).browserEvents.filter(
      (event) => event.type === "open-browser",
    ),
  );
  expect(events.map((event) => event.id)).toEqual(expect.arrayContaining(["manual-browser"]));
  expect(events.every((event) => event.id === "manual-browser")).toBe(true);
});

test("type replaces text using keyboard events", async () => {
  const opened = await command({ command: "navigate", url: `${origin}/website` });
  const field = opened.elements!.find((node) => node.role === "textbox" && node.name === "Search")!;
  const result = await command({
    command: "act",
    actions: [
      { kind: "fill", ref: field.ref, text: "Previous text" },
      { kind: "type", ref: field.ref, text: "Keys" },
    ],
  });
  expect(result.ok).toBe(true);
  expect(
    result.elements!.find((node) => node.name === "Search" && node.role === "textbox")?.value,
  ).toBe("Keys");
  expect(
    await app.evaluate(({ webContents }, origin) => {
      const contents = webContents
        .getAllWebContents()
        .find((contents) => contents.getURL() === `${origin}/website`)!;
      return contents.executeJavaScript("window.keyEvents");
    }, origin),
  ).toBe(4);
});

test("the panel refuses filling a saved secret on a different origin", async () => {
  const opened = await command({ command: "navigate", url: `${origin}/website` });
  expect(JSON.stringify(opened)).not.toContain("fake-password");
  const password = opened.elements!.find((node) => node.name === "Password")!;
  const result = await command({
    command: "act",
    actions: [
      {
        kind: "fill",
        ref: password.ref,
        text: "fake-replacement",
        field: "password",
        origin: "https://other.example.test",
      },
    ],
  });
  expect(result.ok).toBe(false);
  expect(result.error).toContain("origin");
});

test("a checkout click in the panel still requires purchase approval", async () => {
  const opened = await command({ command: "navigate", url: `${origin}/website` });
  const button = opened.elements!.find((node) => node.name === "Pay $9.00")!;
  const probe = await command({
    command: "purchase_check",
    actions: [{ kind: "click", ref: button.ref }],
  });
  expect(probe.purchase).toMatchObject({ label: "Pay $9.00", amount: "$9.00", steps: [0] });
  const result = await command({ command: "act", actions: [{ kind: "click", ref: button.ref }] });
  expect(result.ok).toBe(false);
  expect(await readOutput()).toBe("Ready");
});
