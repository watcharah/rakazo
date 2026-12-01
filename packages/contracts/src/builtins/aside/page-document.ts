import * as z from "zod";

const MAX_DOCUMENT_CHARACTERS = 128 * 1024;

export interface PageDocumentNode {
  type: string;
  text?: string;
  attrs?: { level?: number; start?: number; language?: string | null };
  marks?: { type: "bold" | "italic" | "strike" | "code" | "underline" }[];
  content?: PageDocumentNode[];
}

const node: z.ZodType<PageDocumentNode> = z.lazy(() =>
  z.strictObject({
    type: z.enum([
      "doc",
      "paragraph",
      "text",
      "heading",
      "bulletList",
      "orderedList",
      "listItem",
      "codeBlock",
      "blockquote",
      "horizontalRule",
      "hardBreak",
    ]),
    text: z.string().optional(),
    attrs: z
      .strictObject({
        level: z.number().int().min(1).max(3).optional(),
        start: z.number().int().min(1).max(9999).optional(),
        language: z.string().max(80).nullable().optional(),
      })
      .optional(),
    marks: z
      .array(
        z.strictObject({
          type: z.enum(["bold", "italic", "strike", "code", "underline"]),
        }),
      )
      .max(5)
      .optional(),
    content: z.array(node).max(2000).optional(),
  }),
);

export const PageDocumentSchema = z
  .unknown()
  .superRefine((value, ctx) => {
    // Bound depth before the recursive schema, including hostile RPC input.
    const pending = [{ value, depth: 0 }];
    let count = 0;
    while (pending.length) {
      const item = pending.pop()!;
      if (++count > 10000 || item.depth > 20) {
        ctx.addIssue({ code: "custom", message: "Document is too complex", fatal: true });
        return z.NEVER;
      }
      if (item.value && typeof item.value === "object") {
        for (const child of Object.values(item.value))
          if (child && typeof child === "object")
            pending.push({ value: child, depth: item.depth + 1 });
      }
    }
    if (JSON.stringify(value)?.length > MAX_DOCUMENT_CHARACTERS) {
      ctx.addIssue({ code: "custom", message: "Document is too large", fatal: true });
      return z.NEVER;
    }
  })
  .pipe(node)
  .refine((value) => value.type === "doc", "Expected a document")
  .superRefine((document, ctx) => {
    const blocks = new Set([
      "paragraph",
      "heading",
      "bulletList",
      "orderedList",
      "codeBlock",
      "blockquote",
      "horizontalRule",
    ]);
    const pending = [document];
    while (pending.length) {
      const item = pending.pop()!;
      const children = item.content ?? [];
      const allowed =
        item.type === "doc" || item.type === "blockquote" || item.type === "listItem"
          ? blocks
          : item.type === "bulletList" || item.type === "orderedList"
            ? new Set(["listItem"])
            : item.type === "paragraph" || item.type === "heading"
              ? new Set(["text", "hardBreak"])
              : item.type === "codeBlock"
                ? new Set(["text"])
                : new Set<string>();
      if (
        children.some((child) => !allowed.has(child.type)) ||
        (item.type === "text" && (typeof item.text !== "string" || item.text.length === 0)) ||
        (item.type === "listItem" && children[0]?.type !== "paragraph")
      ) {
        ctx.addIssue({ code: "custom", message: "Invalid document structure" });
        return;
      }
      pending.push(...children);
    }
  });

export const PageDocumentDetailSchema = z.strictObject({
  pageId: z.string(),
  title: z.string(),
  version: z.number().int().positive(),
  document: PageDocumentSchema,
});
export type PageDocumentDetail = z.infer<typeof PageDocumentDetailSchema>;
