import type { PageBrowserCommand, PageBrowserResult } from "@rakazo/adapter-kit";
import { z } from "zod";

const ref = z.string().min(1).max(80);
const text = z.string().max(64 * 1024);
const origin = z.string().max(8192);
const action = z.union([
  z.object({
    kind: z.literal("click"),
    ref,
    approved: z.boolean().optional(),
    site: origin.optional(),
    label: text.optional(),
    amount: text.optional(),
    total: text.optional(),
  }),
  z.object({
    kind: z.enum(["fill", "type"]),
    ref,
    text,
    origin: origin.optional(),
    field: z.enum(["username", "password", "card", "code"]).optional(),
  }),
  z.object({
    kind: z.literal("fill"),
    text,
    origin,
    field: z.literal("card"),
    cardField: z.enum(["number", "expiry", "cvc", "postal_code"]),
  }),
  z.object({
    kind: z.literal("upload"),
    ref,
    paths: z.array(z.string().max(4096)).max(10),
    roots: z.array(z.string().max(4096)).max(16).optional(),
  }),
  z.object({ kind: z.literal("pay_token"), text, origin, merchantAccountId: z.string().max(256) }),
]);

export const panelBrowserCommand = z.discriminatedUnion("command", [
  z.object({ command: z.literal("navigate"), url: origin }),
  z.object({ command: z.literal("snapshot"), query: z.string().max(1000).optional() }),
  z.object({ command: z.literal("act"), actions: z.array(action).min(1).max(24) }),
  z.object({
    command: z.literal("purchase_check"),
    actions: z
      .array(z.object({ kind: z.string().max(40), ref: ref.optional() }))
      .max(24)
      .optional(),
    desktop: z.boolean().optional(),
    enter: z.boolean().optional(),
    points: z
      .array(z.object({ x: z.number(), y: z.number() }))
      .max(24)
      .optional(),
    unplaced: z.boolean().optional(),
  }),
]);

export type PanelBrowser = (
  scope: { spaceId: string; botId: string },
  command: PageBrowserCommand,
  signal: AbortSignal,
) => Promise<PageBrowserResult>;

export type {
  BrowserActStep,
  BrowserSnapshotNode,
  PageBrowserCommand,
  PageBrowserResult,
} from "@rakazo/adapter-kit";
