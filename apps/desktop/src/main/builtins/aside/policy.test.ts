import { expect, it } from "vitest";
import { asideBounds, asideUrl } from "./policy.js";

it("limits embedded browsing to credential-free HTTP and HTTPS", () => {
  expect(asideUrl("https://example.com/path")).toBe("https://example.com/path");
  for (const url of [
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,test",
    "https://user:password@example.com",
    "rakazo://app",
    "invalid",
  ])
    expect(asideUrl(url)).toBeNull();
});

it("clamps native browser bounds to its window after applying page zoom", () => {
  expect(
    asideBounds({ x: 400, y: 50, width: 800, height: 900 }, { width: 1000, height: 700 }, 1.5),
  ).toEqual({ x: 600, y: 75, width: 400, height: 625 });
  expect(
    asideBounds({ x: 0, y: 0, width: Number.NaN, height: 100 }, { width: 1000, height: 700 }, 1),
  ).toBeNull();
});
