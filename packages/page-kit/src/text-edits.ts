import type { PageTextEdit } from "@rakazo/contracts";
import { PageTextEditsSchema } from "@rakazo/contracts";

const MARKER = "\n/* rakazo-text-edits:1 ";

export function readPageTextEdits(source: string): PageTextEdit[] {
  const start = source.lastIndexOf(MARKER);
  if (start < 0 || !source.endsWith(" */")) return [];
  return PageTextEditsSchema.parse(JSON.parse(source.slice(start + MARKER.length, -3)));
}

/** Keep authored JSX intact. The original text guards edits when a page's data changes. */
export function withPageTextEdits(source: string, edits: PageTextEdit[]): string {
  const start = source.lastIndexOf(MARKER);
  const base = start >= 0 && source.endsWith(" */") ? source.slice(0, start) : source;
  if (!edits.length) return base;
  const json = JSON.stringify(PageTextEditsSchema.parse(edits)).replaceAll("/", "\\u002f");
  return `${base}${MARKER}${json} */`;
}
