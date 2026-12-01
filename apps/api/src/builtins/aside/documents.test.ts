import type { Actor } from "@rakazo/contracts";
import type { PageDocumentDetail } from "@rakazo/contracts/builtins/aside";
import { pageDocumentSource } from "@rakazo/core/builtins/aside";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import {
  createPageDocument,
  getPageDocument,
  PageDocumentConflict,
  savePageDocument,
} from "./documents.js";

const actor = { spaceId: "space-a", userId: "user-a" } as Actor;
const document = { type: "doc", content: [{ type: "paragraph" }] };
const input: PageDocumentDetail = { pageId: "page-a", title: "Plan", version: 1, document };

function database(currentVersion = 1) {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    bot: { findFirst: vi.fn(async () => ({ id: "bot-a" })) },
    chatGroup: { findFirst: vi.fn(async () => null) },
    page: {
      findFirst: vi.fn(async ({ where }: { where: { userId: string; spaceId: string } }) =>
        where.userId === actor.userId && where.spaceId === actor.spaceId
          ? { id: "page-a", title: "Plan", currentVersion }
          : null,
      ),
      create: vi.fn(async (_input: unknown) => ({ id: "page-a" })),
      update: vi.fn(async () => ({})),
    },
    pageVersion: {
      findUnique: vi.fn(async () => ({ source: pageDocumentSource("Plan", document) })),
      create: vi.fn(async () => ({})),
    },
  };
  return {
    tx,
    prisma: {
      ...tx,
      $transaction: async (work: (client: unknown) => unknown) => work(tx),
    } as unknown as PrismaClient,
  };
}

it("creates a regular compiled Page attached to the selected owned bot", async () => {
  const { tx, prisma } = database();
  expect(
    await createPageDocument({ prisma }, actor, { botId: "bot-a", title: "Plan", document }),
  ).toEqual(input);
  expect(tx.bot.findFirst).toHaveBeenCalledWith({
    where: { id: "bot-a", ...actor },
    select: { id: true },
  });
  const data = tx.page.create.mock.calls[0]?.[0] as unknown as {
    data: { botId: string; versions: { create: { code: string } } };
  };
  expect(data.data.botId).toBe("bot-a");
  expect(data.data.versions.create.code).toContain("DocumentPage");
});

it("refuses a page read belonging to another user or Space", async () => {
  const { prisma } = database();
  await expect(
    getPageDocument({ prisma }, { ...actor, userId: "user-b" }, input.pageId),
  ).rejects.toBeInstanceOf(IsolationError);
});

it("refuses to overwrite a newer document version", async () => {
  const { tx, prisma } = database(2);
  await expect(savePageDocument({ prisma }, actor, input)).rejects.toBeInstanceOf(
    PageDocumentConflict,
  );
  expect(tx.pageVersion.create).not.toHaveBeenCalled();
});

it("stores an edit as the next Page version", async () => {
  const { tx, prisma } = database();
  expect(await savePageDocument({ prisma }, actor, input)).toEqual({ ...input, version: 2 });
  expect(tx.pageVersion.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ pageId: input.pageId, version: 2 }),
  });
});
