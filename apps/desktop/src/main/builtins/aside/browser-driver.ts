import { readFile } from "node:fs/promises";
import type {
  BrowserActStep,
  PageBrowserCommand,
  PageBrowserResult,
} from "@rakazo/adapters/panel-browser";
import type { WebContents } from "electron";
import type { BrowserRef } from "./browser-dom.js";
import { BrowserDom } from "./browser-dom.js";
import { asideUrl } from "./policy.js";

let purchaseScript: Promise<string> | undefined;
const purchases = () =>
  (purchaseScript ??= readFile(new URL("./browser-purchase.js", import.meta.url), "utf8"));

type Purchase = {
  label: string;
  amount: string;
  total?: string;
  amountFrom?: "button" | "page";
  reason?: string;
  items?: Array<{ name: string; amount: string }>;
};

/** Runs the existing browser tool contract against exactly one embedded WebContentsView. */
export class NativePageBrowser {
  private readonly dom: BrowserDom;
  private busy = false;
  private attached = false;
  private stepStarted = false;

  constructor(private readonly contents: WebContents) {
    this.dom = new BrowserDom(contents.debugger);
    contents.debugger.on("message", (_event, method, params) => {
      if (method === "Target.attachedToTarget" && params.targetInfo.type === "iframe")
        this.dom.frames.set(params.targetInfo.targetId, params.sessionId);
      if (method === "Target.detachedFromTarget")
        for (const [frame, session] of this.dom.frames)
          if (session === params.sessionId) this.dom.frames.delete(frame);
    });
  }

  invalidate() {
    this.dom.invalidate();
  }

  private async attach() {
    if (this.attached && this.contents.debugger.isAttached()) return;
    this.contents.debugger.attach("1.3");
    await this.dom.send("Page.enable");
    await this.dom.send("Accessibility.enable");
    await this.dom.send("Target.setAutoAttach", {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
      filter: [{ type: "iframe", exclude: false }, { exclude: true }],
    });
    this.attached = true;
  }

  async run(command: PageBrowserCommand, signal: AbortSignal): Promise<PageBrowserResult> {
    signal.throwIfAborted();
    if (this.contents.isDestroyed()) throw new Error("The panel browser was closed.");
    if (this.busy) throw new Error("This browser tab is busy. Check it before retrying.");
    this.busy = true;
    this.stepStarted = false;
    let completed = 0;
    try {
      if (command.command === "navigate") {
        const url = asideUrl(command.url);
        if (!url) return { ok: false, uncertain: false, error: "Enter a valid HTTP or HTTPS URL." };
        const stop = () => this.contents.stop();
        signal.addEventListener("abort", stop, { once: true });
        try {
          await this.contents.loadURL(url);
        } finally {
          signal.removeEventListener("abort", stop);
        }
        signal.throwIfAborted();
      }
      await this.attach();
      if (command.command === "purchase_check") return await this.checkPurchases(command, signal);
      if (command.command === "act") {
        for (const action of command.actions) {
          signal.throwIfAborted();
          await this.act(action, signal);
          completed++;
        }
      }
      return {
        ok: true,
        completed,
        url: this.contents.getURL(),
        title: this.contents.getTitle(),
        ...(await this.dom.snapshot(command.command === "snapshot" ? command.query : undefined)),
      };
    } catch (error) {
      signal.throwIfAborted();
      return {
        ok: false,
        completed,
        uncertain: completed > 0 || this.stepStarted,
        url: this.contents.isDestroyed() ? "" : this.contents.getURL(),
        title: this.contents.isDestroyed() ? "" : this.contents.getTitle(),
        error:
          error instanceof Error
            ? error.message
            : "The panel browser could not complete this request.",
      };
    } finally {
      this.busy = false;
    }
  }

  private async buying(ref: BrowserRef): Promise<Purchase | null> {
    await this.dom.evaluate(ref.frame, await purchases());
    return this.dom.call(
      ref,
      "function() { return window.__rakazoPurchase.purchaseOfNode(this, window !== window.top); }",
    );
  }

  private async checkPurchases(
    command: Extract<PageBrowserCommand, { command: "purchase_check" }>,
    signal: AbortSignal,
  ): Promise<PageBrowserResult> {
    const world = await this.dom.mainWorld();
    const site = new URL(this.contents.getURL()).host;
    if (command.desktop) throw new Error("The desktop screen is separate from the panel browser.");
    const steps: number[] = [];
    let purchase: Purchase | null = null;
    for (const [index, action] of (command.actions ?? []).entries()) {
      signal.throwIfAborted();
      if (action.kind !== "click") continue;
      const ref = action.ref && (await this.dom.current(action.ref));
      if (!ref) throw new Error("Take a fresh browser snapshot before clicking.");
      const found = await this.buying(ref);
      if (found) {
        purchase ??= found;
        steps.push(index);
      }
    }
    return {
      ok: true,
      url: await this.dom.evaluate(world, "location.href"),
      title: this.contents.getTitle(),
      site,
      purchase: purchase ? { ...purchase, steps } : null,
    };
  }

  private async act(action: BrowserActStep, signal: AbortSignal) {
    if (action.kind === "upload")
      throw new Error(
        "Files on the bot's computer are not available in the desktop browser. Attach the file in the panel yourself.",
      );
    if (action.kind === "pay_token" || action.ref === undefined)
      throw new Error(
        "This secure fill needs a specific field in the desktop browser. Use a ref from browser_snapshot.",
      );
    const ref = await this.dom.current(action.ref);
    if (action.kind === "click") {
      const buying = await this.buying(ref);
      if (
        buying &&
        (buying.reason === "unreadable" ||
          !action.approved ||
          action.site !== new URL(this.contents.getURL()).host ||
          action.label !== buying.label ||
          action.amount !== buying.amount ||
          (action.total ?? "") !== (buying.total ?? ""))
      )
        throw new Error(
          "This click completes a purchase or the checkout changed. Ask for approval again.",
        );
      await this.dom.send(
        "DOM.scrollIntoViewIfNeeded",
        { backendNodeId: ref.backendNodeId },
        ref.frame.sessionId,
      );
      const point = await this.dom.call<{ x: number; y: number } | null>(
        ref,
        `function() {
        const r = this.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        return hit && (hit === this || this.contains(hit)) ? {x, y} : null;
      }`,
      );
      if (!point) throw new Error("This control is covered. Take a fresh browser snapshot.");
      this.stepStarted = true;
      // CDP input coordinates are local to the target's viewport. OOP frames have their own session.
      if (ref.frame.sessionId) {
        await this.dom.send(
          "Input.dispatchMouseEvent",
          { type: "mousePressed", button: "left", clickCount: 1, ...point },
          ref.frame.sessionId,
        );
        await this.dom.send(
          "Input.dispatchMouseEvent",
          { type: "mouseReleased", button: "left", clickCount: 1, ...point },
          ref.frame.sessionId,
        );
      } else {
        const main = await this.dom.mainWorld();
        if (main.id !== ref.frame.id)
          throw new Error(
            "This frame needs its own browser target. Open its website in the panel.",
          );
        this.contents.sendInputEvent({
          type: "mouseDown",
          button: "left",
          clickCount: 1,
          x: Math.round(point.x),
          y: Math.round(point.y),
        });
        this.contents.sendInputEvent({
          type: "mouseUp",
          button: "left",
          clickCount: 1,
          x: Math.round(point.x),
          y: Math.round(point.y),
        });
      }
      return;
    }
    if (action.field) this.dom.hide(ref);
    this.stepStarted = true;
    const prepared = await this.dom.call<{ ok: boolean; selected?: boolean; multiline?: boolean }>(
      ref,
      `function(text, expectedOrigin, field, kind) {
      if (!this.isConnected || this.matches(':disabled') || this.readOnly || expectedOrigin && location.origin !== expectedOrigin) return {ok:false};
      if (field === 'password' && (!(this instanceof HTMLInputElement) || this.type !== 'password')) return {ok:false};
      if (field === 'username' && (!(this instanceof HTMLInputElement) || !['text','email','tel'].includes(this.type))) return {ok:false};
      if (this instanceof HTMLSelectElement) {
        if (kind !== 'fill') return {ok:false};
        const options = Array.from(this.options).filter(option => !option.disabled && (option.value === text || option.label === text));
        if (options.length !== 1) return {ok:false};
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(this, options[0].value);
        this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true}));
        return {ok:this.value === options[0].value,selected:true};
      }
      if (!(this instanceof HTMLInputElement || this instanceof HTMLTextAreaElement || this.isContentEditable)) return {ok:false};
      this.focus();
      if (this.isContentEditable) { const range=document.createRange();range.selectNodeContents(this);const selection=getSelection();selection.removeAllRanges();selection.addRange(range); }
      else { if (!['text','search','email','url','tel','password','number',''].includes(this.type || '')) return {ok:false}; this.select(); }
      return {ok:true,multiline:this instanceof HTMLTextAreaElement || this.isContentEditable};
    }`,
      [action.text, action.origin ?? null, action.field ?? null, action.kind],
    );
    if (!prepared.ok)
      throw new Error(
        "The field, its origin or its value changed. Take a fresh browser snapshot before filling it.",
      );
    if (!prepared.selected) {
      let text = action.text;
      if (action.kind === "type") {
        text = text.replace(/\r\n?/g, "\n");
        if (!prepared.multiline) text = text.replace(/\n/g, "");
        for (const character of text) {
          signal.throwIfAborted();
          const focused = await this.dom.call<boolean>(
            ref,
            "function(origin) { return this.isConnected && document.activeElement === this && (!origin || location.origin === origin); }",
            [action.origin ?? null],
          );
          if (!focused)
            throw new Error(
              "Typing stopped because focus or the page changed. Check the fields before continuing.",
            );
          const enter = character === "\n";
          const key = enter ? "Enter" : character;
          await this.dom.send(
            "Input.dispatchKeyEvent",
            { type: "keyDown", key, text: enter ? "\r" : character, modifiers: enter ? 8 : 0 },
            ref.frame.sessionId,
          );
          await this.dom.send(
            "Input.dispatchKeyEvent",
            { type: "keyUp", key, modifiers: enter ? 8 : 0 },
            ref.frame.sessionId,
          );
        }
      } else await this.dom.send("Input.insertText", { text }, ref.frame.sessionId);
      const kept = await this.dom.call<boolean>(
        ref,
        "function(text) { return this.isConnected && (this.isContentEditable ? this.textContent : this.value) === text; }",
        [text],
      );
      if (!kept)
        throw new Error("The page did not keep the text. Check the field before retrying.");
    }
  }
}
