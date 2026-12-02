// @vitest-environment jsdom
import { pageTextEditsMessage } from "@rakazo/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pageViewerCode } from "./compile.js";
import { startPageTextEditor } from "./text-editor.js";
import { readPageTextEdits, withPageTextEdits } from "./text-edits.js";

beforeEach(() => {
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ left: 10, top: 20, width: 120, height: 24 }),
  });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("round trips text edits through compiled Pages without changing authored JSX or treating text as code", () => {
  const source = 'export default function Sample() { return <Page title="Plan" />; }';
  const edits = [
    { path: [0, 1], before: "Plan", after: '*/ </script><script>alert("test")</script>' },
  ];
  const saved = withPageTextEdits(source, edits);
  expect(saved.startsWith(source)).toBe(true);
  expect(readPageTextEdits(saved)).toEqual(edits);
  const exports: { __rakazoTextEdits?: unknown } = {};
  new Function("exports", pageViewerCode(saved))(exports);
  expect(exports.__rakazoTextEdits).toEqual(edits);
  expect(withPageTextEdits(saved, [])).toBe(source);
});

it("applies an edit only to its original text and position, including after React updates the node", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = "<p>Same</p><p>Same</p>";
  const node = host.lastChild!.firstChild!;
  startPageTextEditor(host, [{ path: [1, 0], before: "Same", after: "<b>Changed</b>" }]);
  expect(host.firstChild!.textContent).toBe("Same");
  expect(host.lastChild!.textContent).toBe("<b>Changed</b>");
  expect(host.querySelector("b")).toBeNull();
  expect(host.lastChild!.firstChild).toBe(node);
  node.textContent = "New data";
  await vi.waitFor(() => expect(node.textContent).toBe("New data"));
  node.textContent = "Same";
  await vi.waitFor(() => expect(node.textContent).toBe("<b>Changed</b>"));
});

it("edits a text run beside inline formatting and can cancel that edit without changing the DOM structure", async () => {
  const posted: unknown[] = [];
  vi.spyOn(window.parent, "postMessage").mockImplementation((message) => {
    posted.push(message);
  });
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = "<p>Read <strong>carefully</strong> today</p>";
  const node = host.firstChild!.firstChild!;
  startPageTextEditor(host, [], "Page text");
  host
    .querySelector("p")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  const input = document.querySelector("textarea")!;
  expect(input.getAttribute("aria-label")).toBe("Page text");
  input.value = "Write ";
  input.dispatchEvent(new Event("input"));
  expect(pageTextEditsMessage(posted.at(-1))).toEqual({
    edits: [{ path: [0, 0], before: "Read ", after: "Write " }],
    dirty: true,
  });
  expect(host.querySelector("strong")!.textContent).toBe("carefully");
  expect(host.firstChild!.firstChild).toBe(node);
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(host.textContent).toBe("Read carefully today");
  expect(pageTextEditsMessage(posted.at(-1))).toEqual({ edits: [], dirty: false });
});

it("lets the user restore text they deleted and saved previously", () => {
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = "<p>Original</p>";
  startPageTextEditor(host, [{ path: [0, 0], before: "Original", after: "" }], "Page text");
  const paragraph = host.querySelector("p")!;
  expect(paragraph.dataset.rakazoEmpty).toBe("Page text");
  paragraph.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  const input = document.querySelector("textarea")!;
  input.value = "Restored";
  input.dispatchEvent(new Event("input"));
  expect(paragraph.textContent).toBe("Restored");
});
