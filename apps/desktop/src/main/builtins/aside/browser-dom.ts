import type { BrowserSnapshotNode } from "@rakazo/adapters/panel-browser";
import { bestEffort } from "@rakazo/logging";

export interface BrowserDebugger {
  isAttached(): boolean;
  attach(version?: string): void;
  sendCommand(method: string, params?: object, sessionId?: string): Promise<unknown>;
}
export type BrowserFrame = { id: string; sessionId?: string; contextId: number };
export type BrowserRef = { backendNodeId: number; frame: BrowserFrame; role: string; name: string };
type AxNode = {
  ignored?: boolean;
  backendDOMNodeId?: number;
  role?: { value?: string };
  name?: { value?: string };
  value?: { value?: string };
};
type FrameTree = { frame: { id: string }; childFrames?: FrameTree[] };
const controls = new Set([
  "button",
  "link",
  "textbox",
  "checkbox",
  "radio",
  "combobox",
  "listbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "switch",
  "slider",
  "spinbutton",
  "searchbox",
]);

/** CDP stays inside this view. Its isolated worlds never share helpers with the website. */
export class BrowserDom {
  readonly refs = new Map<string, BrowserRef>();
  readonly frames = new Map<string, string>();
  private nextRef = 0;
  private hidden = new Set<number>();

  constructor(readonly debuggerApi: BrowserDebugger) {}

  async send<T>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    return (await this.debuggerApi.sendCommand(method, params, sessionId)) as T;
  }

  invalidate() {
    this.refs.clear();
    this.hidden.clear();
  }

  async world(id: string, sessionId?: string): Promise<BrowserFrame> {
    const { executionContextId } = await this.send<{ executionContextId: number }>(
      "Page.createIsolatedWorld",
      { frameId: id, worldName: "rakazo-panel-browser" },
      sessionId,
    );
    return { id, sessionId, contextId: executionContextId };
  }

  async mainWorld() {
    const { frameTree } = await this.send<{ frameTree: FrameTree }>("Page.getFrameTree");
    return this.world(frameTree.frame.id);
  }

  async evaluate<T>(frame: BrowserFrame, expression: string): Promise<T> {
    const answer = await this.send<{ result: { value?: T }; exceptionDetails?: unknown }>(
      "Runtime.evaluate",
      { expression, contextId: frame.contextId, returnByValue: true },
      frame.sessionId,
    );
    if (answer.exceptionDetails) throw new Error("The browser could not read this page.");
    return answer.result.value as T;
  }

  async object(ref: BrowserRef) {
    const { object } = await this.send<{ object: { objectId: string } }>(
      "DOM.resolveNode",
      { backendNodeId: ref.backendNodeId, executionContextId: ref.frame.contextId },
      ref.frame.sessionId,
    );
    return object.objectId;
  }

  async call<T>(ref: BrowserRef, declaration: string, args: unknown[] = []): Promise<T> {
    const objectId = await this.object(ref);
    try {
      const answer = await this.send<{ result: { value?: T }; exceptionDetails?: unknown }>(
        "Runtime.callFunctionOn",
        {
          objectId,
          functionDeclaration: declaration,
          arguments: args.map((value) => ({ value })),
          returnByValue: true,
        },
        ref.frame.sessionId,
      );
      if (answer.exceptionDetails)
        throw new Error(
          "This control changed or could not be used. Take a fresh browser snapshot.",
        );
      return answer.result.value as T;
    } finally {
      await bestEffort(
        "release panel browser element",
        this.debuggerApi.sendCommand("Runtime.releaseObject", { objectId }, ref.frame.sessionId),
      );
    }
  }

  async current(name: string): Promise<BrowserRef> {
    const ref = this.refs.get(name);
    if (!ref) throw new Error("Stale element ref. Take a fresh browser snapshot.");
    const { nodes } = await this.send<{ nodes: AxNode[] }>(
      "Accessibility.getPartialAXTree",
      { backendNodeId: ref.backendNodeId, fetchRelatives: false },
      ref.frame.sessionId,
    );
    const node = nodes[0];
    if (
      !node ||
      node.ignored ||
      node.name?.value !== ref.name ||
      node.role?.value !== ref.role ||
      !(await this.call<boolean>(
        ref,
        "function() { return this.isConnected && !this.matches(':disabled'); }",
      ))
    )
      throw new Error("This control changed or is disabled. Take a fresh browser snapshot.");
    return ref;
  }

  hide(ref: BrowserRef) {
    this.hidden.add(ref.backendNodeId);
  }

  async snapshot(query?: string) {
    const { frameTree } = await this.send<{ frameTree: FrameTree }>("Page.getFrameTree");
    const entries: FrameTree[] = [];
    const collect = (frame: FrameTree) => {
      entries.push(frame);
      for (const child of frame.childFrames ?? []) collect(child);
    };
    collect(frameTree);
    const elements: BrowserSnapshotNode[] = [];
    const lines: string[] = [];
    const next = new Map<string, BrowserRef>();
    const previous = new Map(
      [...this.refs].map(([id, ref]) => [`${ref.frame.id}:${ref.backendNodeId}`, { id, ref }]),
    );
    let textChars = 0;
    let controlChars = 0;
    const controlLines: string[] = [];
    let cut = false;
    for (const entry of entries) {
      const read = await bestEffort(
        "read panel browser frame",
        (async () => {
          const sessionId = this.frames.get(entry.frame.id);
          const frame = await this.world(entry.frame.id, sessionId);
          const { nodes } = await this.send<{ nodes: AxNode[] }>(
            "Accessibility.getFullAXTree",
            sessionId ? {} : { frameId: frame.id },
            sessionId,
          );
          return { frame, nodes };
        })(),
      );
      if (!read) {
        lines.push("A frame could not be read. Open its website in the panel to interact with it.");
        cut = true;
        continue;
      }
      const { frame, nodes } = read;
      for (const node of nodes) {
        if (node.ignored) continue;
        const role = node.role?.value ?? "";
        const name = String(node.name?.value ?? "").slice(0, 500);
        if (role === "StaticText") {
          if (textChars + name.length < 4500) {
            lines.push(name);
            textChars += name.length + 1;
          } else cut = true;
        }
        if (
          !controls.has(role) ||
          !node.backendDOMNodeId ||
          (query && !name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
        )
          continue;
        if (elements.length >= 80) {
          cut = true;
          continue;
        }
        const ref = { backendNodeId: node.backendDOMNodeId, frame, role, name };
        const detail = await this.call<{
          type: string;
          tag: string;
          value?: string;
          options?: BrowserSnapshotNode["options"];
        }>(
          ref,
          `function() {
          const type = this.getAttribute('type') || '';
          return { type, tag: this.tagName.toLowerCase(), value: type === 'password' || /^(cc-|one-time-code)/.test(this.getAttribute('autocomplete') || '') ? undefined : typeof this.value === 'string' ? this.value.slice(0, 500) : undefined,
            options: this instanceof HTMLSelectElement ? Array.from(this.options).slice(0, 20).map(option => ({label:option.label.slice(0,80),value:option.value.slice(0,80),selected:option.selected,disabled:option.disabled})) : undefined };
        }`,
        );
        const old = previous.get(`${frame.id}:${ref.backendNodeId}`);
        const key = old?.ref.name === name ? old.id : `e${++this.nextRef}`;
        const line = `- ${role} ${JSON.stringify(name)} [${key}]${detail.value && !this.hidden.has(ref.backendNodeId) ? ` value=${JSON.stringify(detail.value)}` : ""}${detail.options ? ` options=${JSON.stringify(detail.options)}` : ""}`;
        if (controlChars + line.length > 5500) {
          cut = true;
          continue;
        }
        controlChars += line.length + 1;
        controlLines.push(line);
        next.set(key, ref);
        elements.push({
          ref: key,
          role,
          name,
          tag: detail.tag,
          ...(!this.hidden.has(ref.backendNodeId) &&
          detail.type !== "password" &&
          detail.value !== undefined
            ? { value: detail.value }
            : {}),
          ...(detail.options ? { options: detail.options } : {}),
        });
      }
    }
    this.refs.clear();
    for (const [id, ref] of next) this.refs.set(id, ref);
    const tree = [
      ...(cut
        ? ["Page text or controls were cut off. Snapshot with a query to find other controls."]
        : []),
      ...controlLines,
      ...lines,
    ].join("\n");
    return { tree, elements };
  }
}
