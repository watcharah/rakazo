import * as z from "zod";

export const PAGE_TEXT_EDIT_MAX_LENGTH = 8192;
export const PAGE_TEXT_EDITS_MAX = 500;

export const PageTextEditSchema = z.strictObject({
  path: z.array(z.number().int().min(0).max(10000)).min(1).max(64),
  before: z.string().min(1).max(PAGE_TEXT_EDIT_MAX_LENGTH),
  after: z.string().max(PAGE_TEXT_EDIT_MAX_LENGTH),
});
export const PageTextEditsSchema = z.array(PageTextEditSchema).max(PAGE_TEXT_EDITS_MAX);
export type PageTextEdit = z.infer<typeof PageTextEditSchema>;

export function pageTextEditsMessage(
  value: unknown,
): { edits: PageTextEdit[]; dirty: boolean } | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("type" in value) ||
    value.type !== "rakazo-page:text-edits" ||
    !("edits" in value)
  )
    return null;
  const parsed = PageTextEditsSchema.safeParse(value.edits);
  return parsed.success
    ? { edits: parsed.data, dirty: !("dirty" in value) || value.dirty !== false }
    : null;
}
