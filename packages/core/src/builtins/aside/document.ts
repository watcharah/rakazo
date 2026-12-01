import type { PageDocumentNode } from "@rakazo/contracts/builtins/aside";
import { PageDocumentSchema } from "@rakazo/contracts/builtins/aside";

const PREFIX = "// rakazo-document:1 ";
const literal = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");
const tags: Record<string, string> = {
  paragraph: "p",
  bulletList: "ul",
  orderedList: "ol",
  listItem: "li",
  codeBlock: "pre",
  blockquote: "blockquote",
  horizontalRule: "hr",
  hardBreak: "br",
};
const markTags = { bold: "strong", italic: "em", strike: "s", code: "code", underline: "u" };

function sourceNode(node: PageDocumentNode): string {
  if (node.type === "text") {
    let text = `{${literal(node.text ?? "")}}`;
    for (const mark of node.marks ?? []) {
      const tag = markTags[mark.type];
      text = `<${tag}>${text}</${tag}>`;
    }
    return text;
  }
  const children = (node.content ?? []).map(sourceNode).join("");
  if (node.type === "doc") return children;
  const tag = node.type === "heading" ? `h${node.attrs?.level ?? 2}` : tags[node.type];
  if (!tag) throw new Error("Unsupported document node");
  if (tag === "hr" || tag === "br") return `<${tag} />`;
  return `<${tag}>${children}</${tag}>`;
}

/** Documents remain regular Pages: existing viewers, sharing and exports still work. */
export function pageDocumentSource(title: string, document: PageDocumentNode): string {
  return `${PREFIX}${literal(document)}\nexport default function DocumentPage() { return <Page title={${literal(title)}}><div style={{lineHeight:1.7,overflowWrap:"anywhere"}}>${sourceNode(document)}</div></Page>; }`;
}

export function readPageDocument(source: string): PageDocumentNode | null {
  if (!source.startsWith(PREFIX)) return null;
  try {
    return (
      PageDocumentSchema.safeParse(JSON.parse(source.slice(PREFIX.length).split("\n", 1)[0]!))
        .data ?? null
    );
  } catch {
    return null;
  }
}
