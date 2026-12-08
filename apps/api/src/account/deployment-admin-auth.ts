import { timingSafeEqual } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { MiddlewareHandler } from "hono";

export function deploymentAdminAuth(token?: string): MiddlewareHandler {
  return async (c, next) => {
    c.header("cache-control", "no-store");
    if (!token) return c.notFound();
    const supplied = c.req.header("authorization")?.replace(/^Bearer /, "");
    if (
      c.req.header("origin") ||
      !supplied ||
      !/^[a-f0-9]{64}$/.test(supplied) ||
      supplied.length !== token.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))
    )
      throw new ClientError("UNAUTHORIZED", "กรุณาเข้าสู่ระบบแอดมิน");
    await next();
  };
}
