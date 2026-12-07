import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const lifetime = 8 * 60 * 60 * 1000;

export class AdminAuth {
  private key = randomBytes(32);
  private readonly passwordHash: Buffer;
  private attempts = 0;
  private windowStart = 0;

  constructor(
    password: string,
    private readonly now: () => number = Date.now,
  ) {
    if (password.length < 16) throw new Error("Admin password must have at least 16 characters");
    this.passwordHash = createHash("sha256").update(password).digest();
  }

  login(password: string): string | null {
    const now = this.now();
    if (now - this.windowStart >= 60_000) {
      this.attempts = 0;
      this.windowStart = now;
    }
    if (++this.attempts > 5) return null;
    if (!timingSafeEqual(this.passwordHash, createHash("sha256").update(password).digest()))
      return null;
    const payload = `${now + lifetime}.${randomBytes(24).toString("hex")}`;
    return `${payload}.${this.sign(payload)}`;
  }

  expires(cookie: string | undefined): number {
    const token = cookie
      ?.split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith("resource_admin="))
      ?.slice(15);
    if (!token) return 0;
    const [expires, nonce, signature, extra] = token.split(".");
    if (!expires || !nonce || !signature || extra || !/^[a-f0-9]{64}$/.test(signature)) return 0;
    const expected = this.sign(`${expires}.${nonce}`);
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) return 0;
    const expiry = Number(expires);
    return expiry > this.now() ? expiry : 0;
  }

  private sign(payload: string) {
    return createHmac("sha256", this.key).update(payload).digest("hex");
  }

  logout() {
    this.key = randomBytes(32);
  }
}
