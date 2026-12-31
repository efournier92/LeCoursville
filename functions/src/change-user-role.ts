import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";
import {
  acquireAccountLock,
  ownsAccountLock,
  releaseAccountLock,
  toMillis,
} from "./helpers";
import { addUserActivity } from "./user-activity";

interface Roles {
  user: boolean;
  admin: boolean;
  super: boolean;
}

interface UserRecord {
  email?: string;
  name?: string;
  dateRegistered?: unknown;
  roles?: Partial<Roles>;
}

function toRoles(raw: unknown): Roles {
  const roles = (raw ?? {}) as Partial<Roles>;
  const superRole = roles.super === true;
  return {
    user: roles.user === true,
    admin: roles.admin === true || superRole,
    super: superRole,
  };
}

/** Normalizes and validates desired roles; null means the payload is invalid. */
function parseRoles(raw: unknown): Roles | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const input = raw as Record<string, unknown>;
  for (const key of ["user", "admin", "super"]) {
    if (typeof input[key] !== "boolean") {
      return null;
    }
  }
  const roles = toRoles(input);
  // A revoked member is a ban: no privilege can survive without membership.
  if (!roles.user) {
    roles.admin = false;
    roles.super = false;
  }
  return roles;
}

async function superCount(): Promise<number> {
  const users = ((await getDatabase().ref("users").get()).val() ??
    {}) as Record<string, UserRecord>;
  return Object.values(users).filter((user) => user?.roles?.super === true)
    .length;
}

export const changeUserRole = onCall(
  { region: REGION, cors: true },
  async (request) => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }
    const actorRole = await getDatabase()
      .ref(`users/${actorUid}/roles/super`)
      .get();
    if (actorRole.val() !== true) {
      throw new HttpsError("permission-denied", "Super admin access required.");
    }

    const data = (request.data ?? {}) as Record<string, unknown>;
    const targetUid = typeof data.uid === "string" ? data.uid.trim() : "";
    const after = parseRoles(data.roles);
    if (!targetUid || !after) {
      throw new HttpsError("invalid-argument", "Invalid role change.");
    }

    const lockToken = await acquireAccountLock(targetUid, "role");
    if (!lockToken) {
      throw new HttpsError("aborted", "Account is being updated. Try again.");
    }
    const assertLockOwned = async () => {
      if (!(await ownsAccountLock(targetUid, lockToken))) {
        throw new HttpsError("aborted", "Account is being updated. Try again.");
      }
    };
    try {
      const db = getDatabase();
      const targetSnap = await db.ref(`users/${targetUid}`).get();
      const target = (targetSnap.val() ?? null) as UserRecord | null;
      if (!target) {
        throw new HttpsError("not-found", "User not found.");
      }
      const before = toRoles(target.roles);

      if (before.super && !after.super && (await superCount()) <= 1) {
        throw new HttpsError(
          "failed-precondition",
          "Cannot demote the last super admin."
        );
      }

      const auditRef = db.ref("roleAudit").push();
      const auditKey = auditRef.key ?? "";
      const auditNow = Date.now();
      const actorEmail = request.auth?.token?.email || null;
      const targetEmail = target.email || null;
      const audit = {
        actorId: actorUid,
        actorEmail,
        targetId: targetUid,
        targetEmail,
        before,
        after,
        at: auditNow,
      };

      // Mirror approval and admin into the auth token (Storage rules read them).
      // We deliberately do NOT revoke the
      // target's refresh tokens: revoking makes the client's next getIdToken(true)
      // fail, which signs the user out mid-session and leaves the SPA in a
      // half-state (cached nav, no auth). The client refreshes its own token when
      // it sees the approval change; the old ID token was valid up to an hour
      // either way, so this does not widen the practical access window.
      // Set the claim BEFORE the role write: the write is what wakes the client's
      // listener, and its follow-up token refresh must already see the new claim.
      await assertLockOwned();
      await getAuth().setCustomUserClaims(targetUid, {
        approved: after.user === true,
        admin: after.admin === true,
      });

      // Multi-path update: RTDB applies the role grant and its audit together,
      // so a failed write cannot leave either one behind.
      const updates: Record<string, unknown> = {
        [`users/${targetUid}/roles`]: after,
        [`roleAudit/${auditKey}`]: audit,
      };
      const roleSummary = `Roles for ${targetEmail ?? targetUid}: ${JSON.stringify(
        before
      )} -> ${JSON.stringify(after)}`.slice(0, 200);
      addUserActivity(updates, {
        uid: actorUid,
        eventKey: `role-${auditKey}-actor`,
        action: "role_change",
        summary: roleSummary,
        sourceKey: auditKey,
        actorUid,
        actorEmail: actorEmail ?? undefined,
        targetUid,
        targetEmail: targetEmail ?? undefined,
        createdAt: auditNow,
      });
      if (targetUid !== actorUid) {
        addUserActivity(updates, {
          uid: targetUid,
          eventKey: `role-${auditKey}-target`,
          action: "role_changed",
          summary: roleSummary,
          sourceKey: auditKey,
          actorUid,
          actorEmail: actorEmail ?? undefined,
          targetUid,
          targetEmail: targetEmail ?? undefined,
          createdAt: auditNow,
        });
      }
      if (!before.user && after.user) {
        const existingSnap = await db.ref(`accountEvents/${targetUid}`).get();
        const existing = (existingSnap.val() ?? null) as {
          email?: string;
          name?: string;
          createdAt?: unknown;
        } | null;
        const now = Date.now();
        updates[`accountEvents/${targetUid}`] = {
          id: targetUid,
          email: target.email ?? existing?.email ?? "",
          name: target.name ?? existing?.name ?? "",
          status: "approved",
          createdAt:
            toMillis(existing?.createdAt) ??
            toMillis(target.dateRegistered) ??
            now,
          updatedAt: now,
          approvedAt: now,
          approvedBy: actorUid,
        };
      }
      await assertLockOwned();
      await db.ref().update(updates);

      return { ok: true, before, after };
    } finally {
      await releaseAccountLock(targetUid, lockToken);
    }
  }
);
