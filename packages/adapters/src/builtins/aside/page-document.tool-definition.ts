export const pageDocumentToolFields = {
  version: {
    type: "number",
    description: "The version from the latest read. Required when changing an editable document.",
  },
  document: {
    type: "object",
    description:
      "An editable document tree. Read an existing document before changing it. Nodes: paragraph, heading (attrs.level 1–3), text (text, optional bold/italic/underline/strike/code marks), bulletList, orderedList, listItem, blockquote, codeBlock, horizontalRule, hardBreak. Keep the user's content and formatting unless asked to change them. Use instead of source, edits or images.",
    properties: {
      type: { type: "string", enum: ["doc"] },
      content: { type: "array", items: { type: "object", additionalProperties: true } },
    },
    required: ["type", "content"],
  },
};
