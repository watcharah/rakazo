import type { DesktopAsideBounds } from "@rakazo/contracts/builtins/aside";

export function asideUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 8192) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function asideBounds(
  value: unknown,
  window: { width: number; height: number },
  zoom: number,
): DesktopAsideBounds | null {
  if (!value || typeof value !== "object") return null;
  const rect = value as Record<string, unknown>;
  if (
    ![rect.x, rect.y, rect.width, rect.height].every(
      (n) => typeof n === "number" && Number.isFinite(n),
    )
  )
    return null;
  const x = Math.max(0, Math.min(window.width, Math.round((rect.x as number) * zoom)));
  const y = Math.max(0, Math.min(window.height, Math.round((rect.y as number) * zoom)));
  const width = Math.max(0, Math.min(window.width - x, Math.round((rect.width as number) * zoom)));
  const height = Math.max(
    0,
    Math.min(window.height - y, Math.round((rect.height as number) * zoom)),
  );
  return width && height ? { x, y, width, height } : null;
}
