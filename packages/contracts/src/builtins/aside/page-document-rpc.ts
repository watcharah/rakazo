import { oc } from "@orpc/contract";
import * as z from "zod";
import { PageTitleSchema } from "../../artifacts/pages.js";
import { Id } from "../../ids.js";
import { threadTarget } from "../../threads/thread-send.js";
import { PageDocumentDetailSchema, PageDocumentSchema } from "./page-document.js";

export const pageDocumentRpc = {
  createDocument: oc
    .input(
      threadTarget.and(z.strictObject({ title: PageTitleSchema, document: PageDocumentSchema })),
    )
    .output(PageDocumentDetailSchema),
  document: oc.input(z.strictObject({ pageId: Id })).output(PageDocumentDetailSchema),
  saveDocument: oc
    .input(
      z.strictObject({
        pageId: Id,
        version: z.number().int().positive(),
        title: PageTitleSchema,
        document: PageDocumentSchema,
      }),
    )
    .output(PageDocumentDetailSchema),
};
