import { randomUUID } from "node:crypto";
import type { DeploymentUser, DeploymentUserList } from "@rakazo/contracts";
import { ClientError, isMessagingEmail } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { bootstrapUserSpace, recordSecurityEvent, runAsSystem } from "@rakazo/db";
import type { Auth } from "./index.js";

const userSelect = {
  id: true,
  name: true,
  email: true,
  emailVerified: true,
  deactivatedAt: true,
  createdAt: true,
  accounts: { where: { providerId: "credential" }, select: { password: true } },
  scimSubject: { select: { profileSourceId: true } },
  scimUsers: { select: { id: true }, take: 1 },
} satisfies Prisma.UserSelect;

function publicUser(user: Prisma.UserGetPayload<{ select: typeof userSelect }>): DeploymentUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    active: !user.deactivatedAt,
    managed: Boolean(user.scimSubject?.profileSourceId || user.scimUsers.length),
    hasPassword: user.accounts.some((account) => Boolean(account.password)),
    createdAt: user.createdAt.toISOString(),
  };
}

/** Operator provisioning uses the same credential hashing and personal Space as signup. */
export class DeploymentUsers {
  constructor(
    private readonly deps: {
      prisma: PrismaClient;
      auth: Auth;
      passwordAuth: boolean;
      checkPassword(password: string): Promise<void>;
      credentialsChanged(userId: string): Promise<void>;
      deleteAccount(userId: string): Promise<void>;
    },
  ) {}

  list(search: string, page: number): Promise<DeploymentUserList> {
    return runAsSystem("list accounts for the deployment operator", async () => {
      const where: Prisma.UserWhereInput = search
        ? {
            OR: ["name", "email"].map((field) => ({
              [field]: { contains: search, mode: "insensitive" },
            })),
          }
        : {};
      const pageSize = 25;
      const [users, total] = await this.deps.prisma.$transaction(async (tx) => {
        const users = await tx.user.findMany({
          where,
          select: userSelect,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          take: pageSize,
          skip: (page - 1) * pageSize,
        });
        return [users, await tx.user.count({ where })] as const;
      });
      return {
        users: users.map(publicUser),
        total,
        page,
        pageSize,
        passwordAuth: this.deps.passwordAuth,
      };
    });
  }

  async create(input: { requestId: string; name: string; email: string; password: string }) {
    this.checkEmail(input.email);
    const hash = await this.hashPassword(input.password);
    return this.write(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id: input.requestId },
        select: userSelect,
      });
      if (existing?.email === input.email) return publicUser(existing);
      await this.uniqueEmail(tx, input.email);
      const user = await tx.user.create({
        data: {
          id: input.requestId,
          name: input.name,
          email: input.email,
          accounts: {
            create: {
              id: randomUUID(),
              accountId: input.requestId,
              providerId: "credential",
              password: hash,
            },
          },
        },
        select: userSelect,
      });
      await bootstrapUserSpace(tx, user);
      return publicUser(user);
    }).then(async (user) => {
      await recordSecurityEvent({
        type: "auth.sign_up",
        userId: user.id,
        metadata: { by: "operator" },
      });
      return user;
    });
  }

  async update(input: { id: string; name: string; email: string; password?: string }) {
    this.checkEmail(input.email);
    const hash = input.password === undefined ? undefined : await this.hashPassword(input.password);
    const result = await this.write(async (tx) => {
      const before = await this.editable(tx, input.id);
      await this.uniqueEmail(tx, input.email, input.id);
      const credentialsChanged = before.email !== input.email || hash !== undefined;
      if (hash !== undefined) {
        const credential = await tx.account.findFirst({
          where: { userId: input.id, providerId: "credential" },
          select: { id: true },
        });
        if (credential)
          await tx.account.update({ where: { id: credential.id }, data: { password: hash } });
        else
          await tx.account.create({
            data: {
              id: randomUUID(),
              userId: input.id,
              accountId: input.id,
              providerId: "credential",
              password: hash,
            },
          });
      }
      const user = await tx.user.update({
        where: { id: input.id },
        data: {
          name: input.name,
          email: input.email,
          ...(before.email !== input.email ? { emailVerified: false } : {}),
        },
        select: userSelect,
      });
      if (credentialsChanged) {
        await tx.session.deleteMany({ where: { userId: input.id } });
        await tx.pageApp.deleteMany({ where: { userId: input.id } });
      }
      return { user: publicUser(user), credentialsChanged };
    });
    if (result.credentialsChanged) await this.deps.credentialsChanged(input.id);
    await recordSecurityEvent({
      type: hash === undefined ? "deployment.settings.changed" : "auth.password.changed",
      userId: input.id,
      metadata: { by: "operator", action: "user_updated" },
    });
    return result.user;
  }

  remove(id: string, confirmation: string) {
    return runAsSystem("delete an account for the deployment operator", async () => {
      const user = await this.editable(this.deps.prisma, id);
      if (confirmation !== user.email)
        throw new ClientError("BAD_REQUEST", "พิมพ์อีเมลของผู้ใช้งานให้ตรงกันก่อนลบ");
      await this.deps.deleteAccount(id);
    });
  }

  private async editable(tx: Pick<Prisma.TransactionClient, "user">, id: string) {
    const user = await tx.user.findUnique({ where: { id }, select: userSelect });
    if (!user) throw new ClientError("NOT_FOUND", "ไม่พบผู้ใช้งานนี้");
    if (publicUser(user).managed)
      throw new ClientError("CONFLICT", "บัญชีนี้จัดการผ่านผู้ให้บริการยืนยันตัวตน กรุณาแก้ไขที่ต้นทาง");
    return user;
  }

  private checkEmail(email: string) {
    if (isMessagingEmail(email)) throw new ClientError("BAD_REQUEST", "ไม่สามารถใช้อีเมลนี้ได้");
  }

  private async hashPassword(password: string) {
    if (!this.deps.passwordAuth) throw new ClientError("CONFLICT", "ระบบนี้ไม่เปิดให้เข้าสู่ระบบด้วยรหัสผ่าน");
    await this.deps.checkPassword(password);
    return (await this.deps.auth.$context).password.hash(password);
  }

  private async uniqueEmail(
    tx: Pick<Prisma.TransactionClient, "user">,
    email: string,
    id?: string,
  ) {
    if (
      await tx.user.count({
        where: {
          email: { equals: email, mode: "insensitive" },
          ...(id ? { id: { not: id } } : {}),
        },
      })
    )
      throw new ClientError("CONFLICT", "มีผู้ใช้งานอีเมลนี้แล้ว");
  }

  private write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return runAsSystem("provision an account for the deployment operator", async () => {
      try {
        return await this.deps.prisma.$transaction(work);
      } catch (error) {
        if (typeof error === "object" && error && "code" in error && error.code === "P2002")
          throw new ClientError("CONFLICT", "มีผู้ใช้งานอีเมลนี้แล้ว");
        throw error;
      }
    });
  }
}
