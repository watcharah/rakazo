import type { RouterContext } from "../../routes/context.js";
import { createPageDocument, getPageDocument, savePageDocument } from "./documents.js";

export function pageDocumentRoutes({ deps, authed }: RouterContext) {
  return {
    createDocument: authed.pages.createDocument.handler(({ context, input }) =>
      createPageDocument(deps, context.actor, input),
    ),
    document: authed.pages.document.handler(({ context, input }) =>
      getPageDocument(deps, context.actor, input.pageId),
    ),
    saveDocument: authed.pages.saveDocument.handler(({ context, input }) =>
      savePageDocument(deps, context.actor, input),
    ),
  };
}
