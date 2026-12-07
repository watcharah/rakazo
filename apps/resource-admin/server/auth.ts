import type { ScryptOptions } from "node:crypto";
import { createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { ClientError } from "@rakazo/core/resource-admin";

const lifetime = 8 * 60 * 60 * 1000;
const derive: (
  password: string,
  salt: string,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer> = promisify(scrypt);
type PasswordRecord = { version: 1; salt: string; hash: string };

function validatePassword(password: unknown): asserts password is string {
  if (typeof password !== "string" || password.length < 16 || password.length > 256) {
    throw new ClientError("BAD_REQUEST", "รหัสผ่านใหม่ต้องมี 16–256 ตัวอักษร", "NEW_PASSWORD_INVALID");
  }
}

async function hashPassword(password: string, salt: string) {
  return await derive(password, salt, 32, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
}

async function passwordRecord(password: string): Promise<PasswordRecord> {
  validatePassword(password);
  const salt = randomBytes(16).toString("hex");
  return { version: 1, salt, hash: (await hashPassword(password, salt)).toString("hex") };
}

async function saveRecord(file: string, record: PasswordRecord) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(record)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export class AdminAuth {
  private key = randomBytes(32);
  private attempts = 0;
  private windowStart = 0;
  private busy = false;

  private constructor(
    private record: PasswordRecord,
    private readonly file: string,
    private readonly now: () => number,
  ) {}

  static async open(file: string, bootstrapFile: string, now: () => number = Date.now) {
    let record: PasswordRecord;
    try {
      record = JSON.parse(await readFile(file, "utf8")) as PasswordRecord;
      if (
        record?.version !== 1 ||
        !/^[a-f0-9]{32}$/.test(record.salt) ||
        !/^[a-f0-9]{64}$/.test(record.hash)
      ) {
        throw new Error("Invalid admin password record");
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error("Invalid admin password record");
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      record = await passwordRecord((await readFile(bootstrapFile, "utf8")).trim());
      await saveRecord(file, record);
    }
    return new AdminAuth(record, file, now);
  }

  private async matches(password: string): Promise<boolean> {
    const now = this.now();
    if (now - this.windowStart >= 60_000) {
      this.attempts = 0;
      this.windowStart = now;
    }
    if (++this.attempts > 5)
      throw new ClientError("TOO_MANY_REQUESTS", "พยายามบ่อยเกินไป รอหนึ่งนาทีแล้วลองอีกครั้ง");
    return timingSafeEqual(
      Buffer.from(this.record.hash, "hex"),
      await hashPassword(password, this.record.salt),
    );
  }

  async login(password: string): Promise<string | null> {
    if (this.busy) return null;
    this.busy = true;
    try {
      if (!(await this.matches(password))) return null;
      const payload = `${this.now() + lifetime}.${randomBytes(24).toString("hex")}`;
      return `${payload}.${this.sign(payload)}`;
    } finally {
      this.busy = false;
    }
  }

  async changePassword(currentPassword: unknown, newPassword: unknown, confirmation: unknown) {
    if (this.busy) throw new ClientError("CONFLICT", "กำลังตรวจสอบรหัสผ่าน กรุณาลองอีกครั้ง");
    this.busy = true;
    try {
      if (typeof currentPassword !== "string" || !(await this.matches(currentPassword))) {
        throw new ClientError("FORBIDDEN", "รหัสผ่านเดิมไม่ถูกต้อง", "CURRENT_PASSWORD_INVALID");
      }
      validatePassword(newPassword);
      if (confirmation !== newPassword)
        throw new ClientError("BAD_REQUEST", "รหัสผ่านใหม่ไม่ตรงกัน", "PASSWORD_CONFIRMATION_MISMATCH");
      const next = await passwordRecord(newPassword);
      await saveRecord(this.file, next);
      this.record = next;
      this.attempts = 0;
      this.logout();
    } finally {
      this.busy = false;
    }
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
