import { describe, expect, it } from "vitest";
import { ClientError, resourceLimits } from "./resources.js";

describe("computer resource limits", () => {
  it.each([
    null,
    {},
    { memoryMb: 0, cpus: 1 },
    { memoryMb: 1025, cpus: 1 },
    { memoryMb: 1024, cpus: Infinity },
    { memoryMb: 1024, cpus: 0 },
    { memoryMb: 1024, cpus: 1.1 },
  ])("rejects invalid engine limits %o", (value) => {
    expect(() => resourceLimits(value)).toThrow(ClientError);
  });
});
