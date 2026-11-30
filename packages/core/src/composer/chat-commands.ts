/** Commands offered by every chat composer and dispatched by the server. */
export const CHAT_COMMANDS = [
  { name: "web_search", label: "Search the web", tool: "web_search", argument: "query" },
] as const;

export function chatCommandByName(name: string) {
  return CHAT_COMMANDS.find((command) => command.name === name);
}

/** A complete command token at the start of a message, followed by its input. */
export function parseChatCommand(text: string) {
  const match = /^\s*\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(text);
  const command = match && chatCommandByName(match[1]!);
  return command ? { command, input: (match?.[2] ?? "").trim() } : null;
}
