import type { PageTextEdit } from "@rakazo/contracts";
import { PAGE_TEXT_EDIT_MAX_LENGTH, PAGE_TEXT_EDITS_MAX } from "@rakazo/contracts";

function signature(edits: Iterable<PageTextEdit>): string {
  return JSON.stringify(
    [...edits].sort((a, b) => a.path.join(".").localeCompare(b.path.join("."))),
  );
}

const SKIP = "script,style,svg,textarea,input,select,button,[contenteditable]";

function textPath(host: Node, node: Node): number[] | null {
  const path: number[] = [];
  let current = node;
  while (current !== host) {
    const parent = current.parentNode;
    if (!parent) return null;
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, current));
    current = parent;
  }
  return path;
}

/** Change text nodes only: React keeps its elements, handlers, data and text-node identities. */
export function startPageTextEditor(
  host: HTMLElement,
  saved: PageTextEdit[],
  label?: string,
  draft?: PageTextEdit[],
) {
  if (!saved.length && !label) return;
  const edits = new Map((draft ?? saved).map((edit) => [edit.path.join("."), edit]));
  const baseline = signature(saved);
  const originals = new WeakMap<Text, string>();
  let overlay: HTMLTextAreaElement | null = null;
  const publish = () =>
    window.parent?.postMessage(
      {
        type: "rakazo-page:text-edits",
        edits: [...edits.values()],
        dirty: signature(edits.values()) !== baseline,
      },
      "*",
    );

  const visit = () => {
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let item = walker.nextNode(); item; item = walker.nextNode()) {
      const node = item as Text;
      const parent = node.parentElement;
      if (!parent || parent.closest(SKIP)) continue;
      const path = textPath(host, node);
      if (!path) continue;
      const edit = edits.get(path.join("."));
      const before = originals.get(node) ?? node.data;
      if (
        edit &&
        (node.data === edit.before || (before === edit.before && node.data === edit.after))
      ) {
        originals.set(node, edit.before);
        if (node.data !== edit.after) node.data = edit.after;
      } else {
        originals.set(node, node.data);
      }
      if (
        label &&
        (node.data.trim() || before.trim()) &&
        before.length <= PAGE_TEXT_EDIT_MAX_LENGTH
      ) {
        parent.dataset.rakazoEditable = "";
        if (!node.data && parent.childNodes.length === 1) parent.dataset.rakazoEmpty = label;
        else delete parent.dataset.rakazoEmpty;
        if (!parent.hasAttribute("tabindex")) parent.tabIndex = 0;
      }
    }
  };
  new MutationObserver(visit).observe(host, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  visit();
  if (!label) return;

  const style = document.createElement("style");
  style.textContent =
    "[data-rakazo-editable]:hover,[data-rakazo-editable]:focus-visible{outline:1px dashed var(--foreground);outline-offset:3px;cursor:text}[data-rakazo-empty]::before{content:attr(data-rakazo-empty);opacity:.5}";
  document.head.append(style);

  function open(node: Text) {
    const parent = node.parentElement;
    const path = textPath(host, node);
    if (!parent || parent.closest(SKIP) || !(originals.get(node) ?? node.data).trim() || !path)
      return;
    overlay?.blur();
    const range = document.createRange();
    range.selectNode(node);
    const textRect = range.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const rect = textRect.width ? textRect : parentRect;
    const css = getComputedStyle(parent);
    const input = document.createElement("textarea");
    overlay = input;
    const initial = node.data;
    const before = originals.get(node) ?? initial;
    const key = path.join(".");
    const prior = edits.get(key);
    input.value = initial;
    input.maxLength = PAGE_TEXT_EDIT_MAX_LENGTH;
    input.setAttribute("aria-label", label!);
    Object.assign(input.style, {
      position: "absolute",
      zIndex: "2147483647",
      left: `${Math.max(4, rect.left + scrollX - 4)}px`,
      top: `${rect.top + scrollY - 4}px`,
      width: `${Math.max(rect.width + 16, parentRect.width + 8, 120)}px`,
      height: `${Math.max(rect.height + 16, 44)}px`,
      margin: "0",
      padding: "4px",
      font: css.font,
      lineHeight: css.lineHeight,
      letterSpacing: css.letterSpacing,
      color: "var(--foreground)",
      background: "var(--background)",
      border: "1px solid var(--foreground)",
      borderRadius: "4px",
      resize: "none",
      boxSizing: "border-box",
      maxWidth: "calc(100vw - 8px)",
    });
    const resize = () => {
      input.style.height = "auto";
      input.style.height = `${Math.max(input.scrollHeight + 2, 44)}px`;
    };
    input.addEventListener("input", () => {
      if (!edits.has(key) && edits.size >= PAGE_TEXT_EDITS_MAX) {
        input.value = node.data;
        return;
      }
      node.data = input.value;
      if (input.value === before) edits.delete(key);
      else edits.set(key, { path, before, after: input.value });
      resize();
      publish();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      node.data = initial;
      if (prior) edits.set(key, prior);
      else edits.delete(key);
      publish();
      input.blur();
    });
    input.addEventListener("blur", () => {
      input.remove();
      overlay = null;
    });
    document.body.append(input);
    resize();
    input.focus();
    input.select();
  }
  host.addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const target = event.target;
      if (!(target instanceof Element) || target.closest(SKIP)) return;
      // WebKit exposes caretRangeFromPoint; Firefox exposes caretPositionFromPoint.
      const point = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node } | null;
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      };
      const hit =
        point.caretPositionFromPoint?.(event.clientX, event.clientY)?.offsetNode ??
        point.caretRangeFromPoint?.(event.clientX, event.clientY)?.startContainer;
      const node =
        hit?.nodeType === Node.TEXT_NODE && target.contains(hit)
          ? hit
          : [...target.childNodes].find(
              (child) =>
                child.nodeType === Node.TEXT_NODE &&
                (originals.get(child as Text) ?? child.textContent)?.trim(),
            );
      if (node && host.contains(node)) open(node as Text);
    },
    true,
  );
  host.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || !(event.target instanceof HTMLElement)) return;
      const node = [...event.target.childNodes].find(
        (child) =>
          child.nodeType === Node.TEXT_NODE &&
          (originals.get(child as Text) ?? child.textContent)?.trim(),
      );
      if (node) {
        event.preventDefault();
        event.stopImmediatePropagation();
        open(node as Text);
      }
    },
    true,
  );
}
