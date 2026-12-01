import type { Actor } from "@rakazo/contracts";
import type { PageDocumentDetail, PageDocumentNode } from "@rakazo/contracts/builtins/aside";
import { ClientError } from "@rakazo/core";
import { pageDocumentSource, readPageDocument } from "@rakazo/core/builtins/aside";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { IsolationError, lockPage, signalPage } from "@rakazo/db";
import { checkPageSource } from "@rakazo/page-kit/validate";

type Dependencies = { prisma: PrismaClient; events?: ThreadEvents };

export class PageDocumentConflict extends ClientError {
  constructor() {
    super("CONFLICT", "This page changed. Reopen it before saving again.");
  }
}

function compiledDocument(title: string, document: PageDocumentNode) {
  const source = pageDocumentSource(title, document);
  const checked = checkPageSource(source);
  if (!checked.ok) throw new ClientError("BAD_REQUEST", "This document could not be saved.");
  return { source, code: checked.code };
}

export async function createPageDocument(
  deps: Dependencies,
  actor: Actor,
  input: { botId?: string; groupId?: string; title: string; document: PageDocumentNode },
): Promise<PageDocumentDetail> {
  const compiled = compiledDocument(input.title, input.document);
  const page = await deps.prisma.$transaction(async (tx) => {
    const owner = { spaceId: actor.spaceId, userId: actor.userId };
    const target = input.groupId
      ? await tx.chatGroup.findFirst({
          where: { ...owner, id: input.groupId },
          select: { id: true },
        })
      : await tx.bot.findFirst({ where: { ...owner, id: input.botId }, select: { id: true } });
    if (!target) throw new IsolationError();
    return tx.page.create({
      data: {
        ...owner,
        botId: input.botId,
        groupId: input.groupId,
        title: input.title,
        versions: { create: { version: 1, title: input.title, ...compiled } },
      },
      select: { id: true },
    });
  });
  if (deps.events) await signalPage(deps.prisma, deps.events, page.id);
  return { pageId: page.id, title: input.title, version: 1, document: input.document };
}

export async function getPageDocument(
  deps: Dependencies,
  actor: Actor,
  pageId: string,
): Promise<PageDocumentDetail> {
  const page = await deps.prisma.page.findFirst({
    where: { id: pageId, userId: actor.userId, spaceId: actor.spaceId },
    select: { id: true, title: true, currentVersion: true },
  });
  if (!page) throw new IsolationError();
  const version = await deps.prisma.pageVersion.findUnique({
    where: { pageId_version: { pageId, version: page.currentVersion } },
    select: { source: true },
  });
  const document = version && readPageDocument(version.source);
  if (!document) throw new ClientError("BAD_REQUEST", "This page is not an editable document.");
  return { pageId, title: page.title, version: page.currentVersion, document };
}

export async function savePageDocument(
  deps: Dependencies,
  actor: Actor,
  input: PageDocumentDetail,
): Promise<PageDocumentDetail> {
  const compiled = compiledDocument(input.title, input.document);
  const version = await deps.prisma.$transaction(async (tx) => {
    await lockPage(tx, input.pageId);
    const page = await tx.page.findFirst({
      where: { id: input.pageId, userId: actor.userId, spaceId: actor.spaceId },
      select: { currentVersion: true },
    });
    if (!page) throw new IsolationError();
    if (page.currentVersion !== input.version) throw new PageDocumentConflict();
    const current = await tx.pageVersion.findUnique({
      where: { pageId_version: { pageId: input.pageId, version: input.version } },
      select: { source: true },
    });
    if (!current || !readPageDocument(current.source))
      throw new ClientError("BAD_REQUEST", "This page is not an editable document.");
    const next = input.version + 1;
    await tx.pageVersion.create({
      data: { pageId: input.pageId, version: next, title: input.title, ...compiled },
    });
    await tx.page.update({
      where: { id: input.pageId },
      data: { title: input.title, currentVersion: next, updatedAt: new Date() },
    });
    return next;
  });
  if (deps.events) await signalPage(deps.prisma, deps.events, input.pageId);
  return { ...input, version };
}
