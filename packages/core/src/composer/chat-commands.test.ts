import { describe, expect, it } from "vitest";
import { CHAT_COMMANDS, parseChatCommand } from "./chat-commands.js";

describe("parseChatCommand", () => {
  it("reads the complete input, including multiple lines and Unicode", () => {
    expect(parseChatCommand("  /web_search ข่าวเทคโนโลยี\nล่าสุด  ")).toEqual({
      command: CHAT_COMMANDS[0],
      input: "ข่าวเทคโนโลยี\nล่าสุด",
    });
  });
  it("recognizes a command missing its input", () => {
    expect(parseChatCommand("/web_search")).toEqual({ command: CHAT_COMMANDS[0], input: "" });
  });
  it("leaves prose, paths, unknown commands and partial command names alone", () => {
    for (const text of [
      "please /web_search cats",
      "/web_search_extra cats",
      "/web_search/file",
      "`/web_search cats`",
      "/unknown cats",
    ])
      expect(parseChatCommand(text)).toBeNull();
  });
});
