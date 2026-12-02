import type { Actor } from "@rakazo/contracts";
import { pageDocumentSource } from "@rakazo/core/builtins/aside";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { readPageTextEdits } from "@rakazo/page-kit/text-edits";
import { expect, it, vi } from "vitest";
import { PageDocumentConflict } from "./documents.js";
import { savePageText } from "./page-text.js";

const actor = { spaceId: "space-a", userId: "user-a" } as Actor;
const source =
  'export default function Sample() { return <Page title="Plan"><Text>Original</Text><CopyButton text="Keep" /></Page>; }';
const input = {
  pageId: "page-a",
  version: 1,
  edits: [{ path: [0, 0, 0], before: "Original", after: "Changed" }],
};

function database({ currentVersion = 1, owned = true, storedSource = source } = {}) {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    page: {
      findFirst: vi.fn(async () => (owned ? { title: "Plan", currentVersion } : null)),
      update: vi.fn(async () => ({})),
    },
    pageVersion: {
      findUnique: vi.fn(async () => ({
        id: "version-a",
        source: storedSource,
        images: { cover: "image-a" },
      })),
      create: vi.fn(async (_input: unknown) => ({})),
    },
  };
  return {
    tx,
    prisma: {
      ...tx,
      $transaction: async (work: (tx: unknown) => unknown) => work(tx),
    } as unknown as PrismaClient,
  };
}

it("saves rendered text as a new version preserving the JSX and existing pictures", async () => {
  const { tx, prisma } = database();
  expect(await savePageText({ prisma }, actor, input)).toEqual({
    pageId: "page-a",
    title: "Plan",
    version: 2,
  });
  const saved = tx.pageVersion.create.mock.calls[0]![0] as {
    data: { source: string; images: unknown; code: string };
  };
  expect(saved.data.source.startsWith(source)).toBe(true);
  expect(readPageTextEdits(saved.data.source)).toEqual(input.edits);
  expect(saved.data.images).toEqual({ cover: "image-a" });
  expect(saved.data.code).toContain("__rakazoTextEdits");
});

it("refuses a stale edit after the bot saved a newer version", async () => {
  const { tx, prisma } = database({ currentVersion: 2 });
  await expect(savePageText({ prisma }, actor, input)).rejects.toBeInstanceOf(PageDocumentConflict);
  expect(tx.pageVersion.create).not.toHaveBeenCalled();
});

it("checks both the owner and Space before editing a Page", async () => {
  const { tx, prisma } = database({ owned: false });
  await expect(savePageText({ prisma }, actor, input)).rejects.toBeInstanceOf(IsolationError);
  expect(tx.page.findFirst).toHaveBeenCalledWith({
    where: { id: input.pageId, userId: actor.userId, spaceId: actor.spaceId },
    select: { title: true, currentVersion: true },
  });
  expect(tx.pageVersion.create).not.toHaveBeenCalled();
});

it("keeps editable documents on their document save path", async () => {
  const { tx, prisma } = database({
    storedSource: pageDocumentSource("Plan", { type: "doc", content: [] }),
  });
  await expect(savePageText({ prisma }, actor, input)).rejects.toMatchObject({
    kind: "BAD_REQUEST",
  });
  expect(tx.pageVersion.create).not.toHaveBeenCalled();
});
