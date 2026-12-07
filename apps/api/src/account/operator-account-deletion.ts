import type { AuthEnv } from "@rakazo/auth";
import type { PrismaClient } from "@rakazo/db";
import {
  assertNoOwnedOrganizationWithMembers,
  clearAccountIdentity,
  fullMembershipOrganizationIds,
  recordAuditEvent,
  recordSecurityEvent,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";

/** The API and operator CLI share teardown, identity cleanup and the surviving audit trail. */
export async function deleteOperatorAccount(
  prisma: PrismaClient,
  hooks: Required<Pick<AuthEnv, "beforeDeleteUser" | "afterDeleteUser">>,
  revokeDevices: (userId: string) => Promise<void>,
  userId: string,
) {
  await assertNoOwnedOrganizationWithMembers(prisma, userId);
  const organizationIds = await fullMembershipOrganizationIds(prisma, userId);
  await recordSecurityEvent({
    type: "auth.account.delete_requested",
    userId,
    metadata: { by: "operator" },
  });
  await hooks.beforeDeleteUser(userId);
  await bestEffort("account deletion device revocation", revokeDevices(userId));
  const deleted = await prisma.$transaction(async (tx) => {
    await clearAccountIdentity(tx, userId);
    return tx.user.deleteMany({ where: { id: userId } });
  });
  if (!deleted.count) return;
  await recordSecurityEvent({ type: "auth.account.deleted", userId, metadata: { by: "operator" } });
  await Promise.all(
    organizationIds.map((organizationId) =>
      recordAuditEvent({
        action: "auth.account.deleted",
        actor: { type: "system", label: "operator" },
        organizationId,
        target: { type: "user", id: userId },
      }),
    ),
  );
  await hooks.afterDeleteUser(userId);
}
