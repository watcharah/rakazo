import { createHash } from "node:crypto";
import type { PanelBrowser } from "@rakazo/adapters/panel-browser";
import type { DesktopAsideEvent, DesktopBrowserScope } from "@rakazo/contracts/builtins/aside";
import type { BrowserWindow, UtilityProcess } from "electron";
import { dialog, WebContentsView } from "electron";
import { desktop } from "../../desktop-state.js";
import { t } from "../../i18n.js";
import type { IpcCaller } from "../../ipc/ipc.js";
import { handleIpc, sentFrom } from "../../ipc/ipc.js";
import { NativePageBrowser } from "./browser-driver.js";
import { asideBounds, asideUrl } from "./policy.js";
import { startTerminal } from "./terminal-process.js";

type Pane =
  | {
      view: WebContentsView;
      failed: boolean;
      scope?: DesktopBrowserScope;
      driver: NativePageBrowser;
    }
  | { terminal: UtilityProcess; pending: number };
const windows = new WeakMap<BrowserWindow, Map<string, Pane>>();
const opening = new WeakMap<BrowserWindow, Set<string>>();
const idFrom = (id: unknown): id is string =>
  typeof id === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(id);

function panes(win: BrowserWindow) {
  let entries = windows.get(win);
  if (entries) return entries;
  entries = new Map();
  windows.set(win, entries);
  const close = () => {
    for (const id of entries.keys()) closePane(win, id);
  };
  win.once("closed", close);
  win.webContents.on("render-process-gone", close);
  win.webContents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) close();
  });
  return entries;
}

function emit(win: BrowserWindow, payload: DesktopAsideEvent) {
  if (!win.isDestroyed() && desktop.mainWindow === win)
    win.webContents.send("desktop.aside.event", payload);
}

function closePane(win: BrowserWindow, id: string) {
  opening.get(win)?.delete(id);
  const entries = windows.get(win);
  const pane = entries?.get(id);
  entries?.delete(id);
  if (!pane) return;
  if ("terminal" in pane) pane.terminal.kill();
  else {
    if (!win.isDestroyed()) win.contentView.removeChildView(pane.view);
    if (!pane.view.webContents.isDestroyed()) pane.view.webContents.close();
  }
}

function browserState(win: BrowserWindow, id: string, pane: Extract<Pane, { view: unknown }>) {
  const contents = pane.view.webContents;
  if (contents.isDestroyed()) return;
  emit(win, {
    id,
    type: "browser",
    url: contents.getURL(),
    title: contents.getTitle(),
    back: contents.navigationHistory.canGoBack(),
    forward: contents.navigationHistory.canGoForward(),
    failed: pane.failed,
  });
}

async function load(
  win: BrowserWindow,
  id: string,
  pane: Extract<Pane, { view: unknown }>,
  url: string,
) {
  pane.failed = false;
  try {
    await pane.view.webContents.loadURL(url);
  } catch {
    if (windows.get(win)?.get(id) !== pane || pane.view.webContents.isDestroyed()) return;
    // A subsequent navigation superseding this one is not a load failure.
    if (pane.view.webContents.isLoadingMainFrame()) return;
    pane.failed = true;
  }
  browserState(win, id, pane);
}

function validScope(value: unknown): DesktopBrowserScope | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { spaceId, botId } = value as Record<string, unknown>;
  return typeof spaceId === "string" &&
    spaceId.length > 0 &&
    spaceId.length <= 256 &&
    typeof botId === "string" &&
    botId.length > 0 &&
    botId.length <= 256
    ? { spaceId, botId }
    : undefined;
}

function createBrowserPane(win: BrowserWindow, id: string, scope?: DesktopBrowserScope) {
  const view = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: `rakazo-aside-${win.id}`,
    },
  });
  const pane = { view, failed: false, scope, driver: new NativePageBrowser(view.webContents) };
  panes(win).set(id, pane);
  view.setVisible(false);
  win.contentView.addChildView(view);
  view.webContents.setWindowOpenHandler(({ url: target }) => {
    const next = asideUrl(target);
    if (next) void load(win, id, pane, next);
    return { action: "deny" };
  });
  const navigation = (event: Electron.Event<{ url: string }>) => {
    if (!asideUrl(event.url)) event.preventDefault();
  };
  view.webContents.on("will-navigate", navigation);
  view.webContents.on("will-redirect", navigation);
  const changed = () => browserState(win, id, pane);
  view.webContents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) pane.driver.invalidate();
  });
  view.webContents.on("did-navigate", changed);
  view.webContents.on("did-navigate-in-page", changed);
  view.webContents.on("page-title-updated", changed);
  view.webContents.on("did-stop-loading", changed);
  view.webContents.on("render-process-gone", () => {
    pane.failed = true;
    browserState(win, id, pane);
  });
  return pane;
}

export const runAsideBrowser: PanelBrowser = async (scope, command, signal) => {
  signal.throwIfAborted();
  const win = desktop.mainWindow;
  if (!win || win.isDestroyed()) throw new Error("The desktop window is closed.");
  const entries = panes(win);
  const matching = [...entries].filter(
    ([, pane]) =>
      "view" in pane && pane.scope?.spaceId === scope.spaceId && pane.scope.botId === scope.botId,
  );
  let found =
    matching.find(([, pane]) => "view" in pane && pane.view.getVisible()) ?? matching.at(-1);
  if (!found) {
    if (command.command !== "navigate")
      throw new Error("Open a website in the panel before using its browser.");
    if (entries.size >= 16) throw new Error("Close a panel tab before opening another website.");
    const id = `browser-${createHash("sha256").update(JSON.stringify(scope)).digest("hex").slice(0, 32)}`;
    found = [id, createBrowserPane(win, id, scope)];
  }
  const [id, pane] = found;
  if (!("view" in pane)) throw new Error("The browser tab is unavailable.");
  const announce = () =>
    emit(win, {
      type: "open-browser",
      ...scope,
      id,
      url: pane.view.webContents.getURL(),
      title: pane.view.webContents.getTitle(),
    });
  announce();
  const result = await pane.driver.run(command, signal);
  if (desktop.mainWindow !== win || win.isDestroyed())
    throw new Error("The desktop changed servers.");
  announce();
  return result;
};

async function openPane(event: IpcCaller, input: unknown): Promise<boolean> {
  const win = desktop.mainWindow;
  if (!win || !input || typeof input !== "object") return false;
  const value = input as Record<string, unknown>;
  if (!idFrom(value.id) || (value.kind !== "browser" && value.kind !== "terminal")) return false;
  const { id, kind } = value;
  const entries = panes(win);
  let pending = opening.get(win);
  if (!pending) {
    pending = new Set();
    opening.set(win, pending);
  }
  if (entries.has(id) || pending.has(id) || entries.size + pending.size >= 16) return false;
  const url = kind === "browser" ? asideUrl(value.url) : null;
  if (kind === "browser" && !url) return false;
  pending.add(id);
  try {
    if (kind === "terminal") {
      const { response } = await dialog.showMessageBox(win, {
        type: "question",
        message: t("Open a local terminal?"),
        detail: t("Commands in this terminal run on this computer with your account's access."),
        buttons: [t("Open terminal"), t("Cancel")],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0 || !pending.has(id) || !sentFrom("app", event)) return false;
      const session = startTerminal(
        (data) => {
          pane.pending += data.length;
          if (pane.pending >= 256 * 1024) pane.terminal.postMessage({ type: "pause" });
          emit(win, { id, type: "output", data });
        },
        () => {
          if (entries.get(id) !== pane) return;
          entries.delete(id);
          emit(win, { id, type: "exit" });
        },
      );
      const pane = { terminal: session.child, pending: 0 };
      entries.set(id, pane);
      const ready = await session.ready();
      if (!ready || !pending.has(id) || !sentFrom("app", event)) {
        closePane(win, id);
        return false;
      }
      return true;
    }
    const scope = validScope(value.scope);
    const pane = createBrowserPane(win, id, scope);
    void load(win, id, pane, url!);
    return true;
  } finally {
    pending.delete(id);
  }
}

function paneFrom(id: unknown) {
  const win = desktop.mainWindow;
  return win && idFrom(id) ? windows.get(win)?.get(id) : undefined;
}

export function registerAside() {
  handleIpc("desktop.aside.open", openPane);
  handleIpc("desktop.aside.close", (_event, id) => {
    if (desktop.mainWindow && idFrom(id)) closePane(desktop.mainWindow, id);
  });
  handleIpc("desktop.aside.viewport", (_event, id, bounds) => {
    const win = desktop.mainWindow;
    const pane = paneFrom(id);
    if (!win || !pane || !("view" in pane)) return;
    const rect = asideBounds(bounds, win.getContentBounds(), win.webContents.getZoomFactor());
    pane.view.setVisible(rect !== null);
    if (rect) pane.view.setBounds(rect);
  });
  handleIpc("desktop.aside.navigate", (_event, id, action) => {
    const win = desktop.mainWindow;
    const pane = paneFrom(id);
    if (!win || !idFrom(id) || !pane || !("view" in pane)) return false;
    const contents = pane.view.webContents;
    if (action === "back" && contents.navigationHistory.canGoBack())
      contents.navigationHistory.goBack();
    else if (action === "forward" && contents.navigationHistory.canGoForward())
      contents.navigationHistory.goForward();
    else if (action === "reload") {
      pane.failed = false;
      contents.reload();
    } else {
      const url = asideUrl(action);
      if (!url) return false;
      void load(win, id, pane, url);
    }
    return true;
  });
  handleIpc("desktop.aside.write", (_event, id, data) => {
    const pane = paneFrom(id);
    if (pane && "terminal" in pane && typeof data === "string" && data.length <= 65536)
      pane.terminal.postMessage({ type: "write", data });
  });
  handleIpc("desktop.aside.resize", (_event, id, cols, rows) => {
    const pane = paneFrom(id);
    if (
      pane &&
      "terminal" in pane &&
      typeof cols === "number" &&
      typeof rows === "number" &&
      Number.isInteger(cols) &&
      Number.isInteger(rows) &&
      cols >= 2 &&
      cols <= 1000 &&
      rows >= 1 &&
      rows <= 1000
    )
      pane.terminal.postMessage({ type: "resize", cols, rows });
  });
  handleIpc("desktop.aside.acknowledge", (_event, id, size) => {
    const pane = paneFrom(id);
    if (
      pane &&
      "terminal" in pane &&
      typeof size === "number" &&
      Number.isInteger(size) &&
      size > 0 &&
      size <= pane.pending
    ) {
      pane.pending -= size;
      if (pane.pending < 128 * 1024) pane.terminal.postMessage({ type: "resume" });
    }
  });
}
