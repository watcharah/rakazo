import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, resolve } from "node:path";
import type { ResourceBackend } from "@rakazo/core/resource-admin";
import { ClientError } from "@rakazo/core/resource-admin";
import type { AdminAuth } from "./auth.js";
import type { RakazoUsers } from "./users.js";

const statuses = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE_CONTENT: 422,
  TOO_MANY_REQUESTS: 429,
  SERVICE_UNAVAILABLE: 503,
};
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

async function jsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw new ClientError("BAD_REQUEST", "ข้อมูลยาวเกินไป");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new ClientError("BAD_REQUEST", "ข้อมูลไม่ถูกต้อง");
  }
}

export function adminHandler(
  manager: ResourceBackend,
  auth: AdminAuth,
  publicDir: string,
  secure = false,
  users?: Pick<RakazoUsers, "request">,
) {
  const listeners = new Set<ServerResponse>();
  const cookie = (value: string, age: number, secureCookie: boolean) =>
    `resource_admin=${value}; Path=/admin/api; HttpOnly; SameSite=Strict; Max-Age=${age}${secureCookie ? "; Secure" : ""}`;
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("cache-control", "no-store");
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      // Keep the loopback-only port usable while the public proxy requires HTTPS.
      const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(
        req.headers.host ?? "",
      );
      const secureCookie = secure && !loopback;
      if (url.pathname === "/health" && req.method === "GET") return send(200, { ok: true });
      if (url.pathname.startsWith("/admin/api/")) {
        if (
          req.method !== "GET" &&
          req.headers.origin !== `${secureCookie ? "https" : "http"}://${req.headers.host}`
        ) {
          throw new ClientError("FORBIDDEN", "เปิดหน้านี้จากเว็บแอดมินแล้วลองอีกครั้ง");
        }
        if (url.pathname === "/admin/api/login" && req.method === "POST") {
          const input = (await jsonBody(req)) as { password?: unknown } | null;
          const token = await auth.login(typeof input?.password === "string" ? input.password : "");
          if (!token)
            throw new ClientError(
              "UNAUTHORIZED",
              "รหัสผ่านไม่ถูกต้อง หรือพยายามบ่อยเกินไป รอหนึ่งนาทีแล้วลองอีกครั้ง",
            );
          res.setHeader("set-cookie", cookie(token, 28800, secureCookie));
          return send(200, { ok: true });
        }
        const expiry = auth.expires(req.headers.cookie);
        if (!expiry) throw new ClientError("UNAUTHORIZED", "กรุณาเข้าสู่ระบบ");
        if (url.pathname === "/admin/api/password" && req.method === "POST") {
          const input = (await jsonBody(req)) as {
            currentPassword?: unknown;
            newPassword?: unknown;
            confirmation?: unknown;
          } | null;
          await auth.changePassword(
            input?.currentPassword,
            input?.newPassword,
            input?.confirmation,
          );
          res.setHeader("set-cookie", cookie("", 0, secureCookie));
          for (const listener of listeners) listener.end();
          return send(200, { ok: true });
        }
        if (url.pathname === "/admin/api/logout" && req.method === "POST") {
          auth.logout();
          res.setHeader("set-cookie", cookie("", 0, secureCookie));
          for (const listener of listeners) listener.end();
          return send(200, { ok: true });
        }
        if (url.pathname === "/admin/api/notifications/subscribe" && req.method === "GET") {
          res.writeHead(200, {
            "content-type": "text/event-stream",
            connection: "keep-alive",
            "x-accel-buffering": "no",
          });
          res.write("retry: 3000\n\nevent: resources\ndata: {}\n\nevent: users\ndata: {}\n\n");
          listeners.add(res);
          const timeout = setTimeout(() => res.end(), expiry - Date.now());
          const abort = new AbortController();
          res.on("close", () => {
            abort.abort();
            listeners.delete(res);
            clearTimeout(timeout);
          });
          if (manager.notifications) {
            try {
              const body = await manager.notifications(abort.signal);
              for await (const chunk of body) {
                if (abort.signal.aborted) break;
                res.write(chunk);
              }
            } catch {
              // Closing makes EventSource reconnect and catch up through a fresh read.
              res.end();
            }
          }
          return;
        }
        if (url.pathname === "/admin/api/resources" && req.method === "GET")
          return send(200, await manager.snapshot());
        if (url.pathname === "/admin/api/users" && req.method === "GET") {
          if (!users) throw new ClientError("SERVICE_UNAVAILABLE", "ยังไม่ได้เชื่อมต่อระบบผู้ใช้งาน Rakazo");
          return send(200, await users.request("list", url.searchParams));
        }
        const userAction = /^\/admin\/api\/users\/(create|update|remove)$/.exec(url.pathname);
        if (userAction && req.method === "POST") {
          if (!users) throw new ClientError("SERVICE_UNAVAILABLE", "ยังไม่ได้เชื่อมต่อระบบผู้ใช้งาน Rakazo");
          try {
            const result = await users.request(
              userAction[1] as "create" | "update" | "remove",
              url.searchParams,
              await jsonBody(req),
            );
            return send(200, result);
          } finally {
            for (const listener of listeners) listener.write("event: users\ndata: {}\n\n");
          }
        }
        if (url.pathname === "/admin/api/resources/resize" && req.method === "POST") {
          const body = await jsonBody(req);
          try {
            await manager.resize(body);
          } finally {
            // Also refresh after a partial engine failure: its last completed side effect persists.
            for (const listener of listeners) listener.write("event: resources\ndata: {}\n\n");
          }
          return send(200, { ok: true });
        }
        throw new ClientError("NOT_FOUND", "ไม่พบหน้านี้");
      }
      if (req.method !== "GET") return send(404, { error: "ไม่พบหน้านี้" });
      if (url.pathname === "/") {
        res.writeHead(302, { location: "/admin" });
        return res.end();
      }
      const asset = url.pathname.startsWith("/admin/assets/");
      if (!asset && url.pathname !== "/admin" && url.pathname !== "/admin/")
        return send(404, { error: "ไม่พบหน้านี้" });
      const path = asset
        ? resolve(publicDir, `.${decodeURIComponent(url.pathname.slice("/admin".length))}`)
        : resolve(publicDir, "index.html");
      if (!path.startsWith(`${resolve(publicDir)}/`)) return send(404, { error: "ไม่พบหน้านี้" });
      const content = await readFile(path);
      res.setHeader(
        "content-security-policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      res.writeHead(200, { "content-type": mime[extname(path)] ?? "application/octet-stream" });
      res.end(content);
    } catch (error) {
      if (res.headersSent) return res.end();
      if (error instanceof ClientError)
        return send(statuses[error.kind], { error: error.message, code: error.code });
      send(503, { error: "เชื่อมต่อระบบไม่สำเร็จ กรุณาลองอีกครั้ง" });
    }
  };
}
