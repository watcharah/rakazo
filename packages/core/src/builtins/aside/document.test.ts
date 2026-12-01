import { PageDocumentSchema } from "@rakazo/contracts/builtins/aside";
import { expect, it } from "vitest";
import { pageDocumentSource, readPageDocument } from "./document.js";

it("keeps document text as data rather than executable page source", () => {
  const document = PageDocumentSchema.parse({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: '</script><script>alert("test")</script>{danger}',
            marks: [{ type: "bold" }],
          },
        ],
      },
    ],
  });
  const source = pageDocumentSource('Title "quotes"', document);
  expect(readPageDocument(source)).toEqual(document);
  expect(source).not.toContain("</script>");
  expect(source).toContain("<strong>{");
});

it("rejects executable nodes and excessive document nesting before recursive validation", () => {
  expect(
    PageDocumentSchema.safeParse({ type: "doc", content: [{ type: "script", text: "test" }] })
      .success,
  ).toBe(false);
  let value: unknown = { type: "text", text: "test" };
  for (let i = 0; i < 100; i++) value = { type: "blockquote", content: [value] };
  expect(PageDocumentSchema.safeParse({ type: "doc", content: [value] }).success).toBe(false);
});
