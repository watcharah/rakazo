import type { AgentRunRequest, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { parseChatCommand } from "@rakazo/core";
import { readMessageBlocks } from "@rakazo/db";
import { isToolPauseResult } from "../../approvals/approval-effect.js";
import type { RunContext } from "../assembly/run-context.js";
import { applyTool } from "../tools/run-tools.js";
import { chatCommandResultPrompt } from "./chat-command.prompt.js";
import { onToolCalled } from "./run-turn-tools.js";
import { toolCompletionFromResult } from "./tool-completion-audit.js";

export function chatCommandFromMessage(
  message: { id: string; role: string; blocks: unknown } | null,
) {
  if (message?.role !== "user") return null;
  const { blocks, intact } = readMessageBlocks(message);
  return intact
    ? parseChatCommand(
        blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n"),
      )
    : null;
}

/** Dispatch through the same authorization, progress and audit path as model tool calls. */
export async function* chatCommandEvents(
  ctx: RunContext,
  request: AgentRunRequest,
  { command, input }: NonNullable<ReturnType<typeof parseChatCommand>>,
): AsyncIterable<AgentRuntimeEvent> {
  if (!input) {
    yield { type: "done", text: `Usage: /${command.name} <${command.argument}>` };
    return;
  }
  const call = {
    type: "tool" as const,
    name: command.tool,
    args: { [command.argument]: input },
    executionId: `${ctx.runId}:chat-command`,
  };
  if (await onToolCalled(ctx, call, false)) return;
  const startedAt = Date.now();
  let result: unknown;
  try {
    result = await applyTool(ctx, call.name, call.args, call.executionId);
  } catch (error) {
    await request.onToolCompleted?.({
      ...call,
      durationMs: Date.now() - startedAt,
      error,
    });
    throw error;
  }
  await request.onToolCompleted?.(
    toolCompletionFromResult({ ...call, durationMs: Date.now() - startedAt }, result),
  );
  if (isToolPauseResult(result) || ctx.abortController.signal.aborted) return;
  yield* ctx.deps.runtime.run(
    { ...request, prompt: `${request.prompt}\n\n${chatCommandResultPrompt(result)}` },
    {
      ...ctx.context,
      signal: AbortSignal.any([ctx.context.signal, ctx.runtimeAbortController.signal]),
    },
  );
}
