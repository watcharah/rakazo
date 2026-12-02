import type { Actor, PageTextEdit } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { readPageDocument } from "@rakazo/core/builtins/aside";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { IsolationError, lockPage, pageVersionImages, signalPage } from "@rakazo/db";
import { withPageTextEdits } from "@rakazo/page-kit/text-edits";
import { checkPageSource } from "@rakazo/page-kit/validate";
import { PageDocumentConflict } from "./documents.js";

export async function savePageText(
  deps: { prisma: PrismaClient; events?: ThreadEvents },
  actor: Actor,
  input: { pageId: string; version: number; edits: PageTextEdit[] },
) {
  const saved = await deps.prisma.$transaction(async (tx) => {
    await lockPage(tx, input.pageId);
    const page = await tx.page.findFirst({
      where: { id: input.pageId, userId: actor.userId, spaceId: actor.spaceId },
      select: { title: true, currentVersion: true },
    });
    if (!page) throw new IsolationError();
    if (page.currentVersion !== input.version) throw new PageDocumentConflict();
    const current = await tx.pageVersion.findUnique({
      where: { pageId_version: { pageId: input.pageId, version: input.version } },
      select: { id: true, source: true, images: true },
    });
    if (!current) throw new IsolationError();
    if (readPageDocument(current.source))
      throw new ClientError("BAD_REQUEST", "Use the document editor for this page.");
    const source = withPageTextEdits(current.source, input.edits);
    const checked = checkPageSource(source);
    if (!checked.ok) throw new ClientError("BAD_REQUEST", "This page could not be saved.");
    const version = input.version + 1;
    await tx.pageVersion.create({
      data: {
        pageId: input.pageId,
        version,
        title: page.title,
        source,
        code: checked.code,
        abilities: checked.abilities,
        images: pageVersionImages(current, "reject"),
      },
    });
    await tx.page.update({
      where: { id: input.pageId },
      data: { currentVersion: version, updatedAt: new Date() },
    });
    return { pageId: input.pageId, title: page.title, version };
  });
  if (deps.events) await signalPage(deps.prisma, deps.events, input.pageId);
  return saved;
}
