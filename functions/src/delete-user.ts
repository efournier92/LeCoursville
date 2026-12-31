import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";
import {
  acquireAccountLock,
  compareAndSet,
  isSuper,
  ownsAccountLock,
  releaseAccountLock,
  toMillis,
  writeAudit,
} from "./helpers";

interface UserRecord {
  email?: string;
  name?: string;
  dateRegistered?: unknown;
  roles?: { user?: boolean; admin?: boolean; super?: boolean };
}

export const deleteUser = onCall(
  { region: REGION, cors: true },
  async (request) => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }
    if (!(await isSuper(actorUid))) {
      throw new HttpsError("permission-denied", "Super admin access required.");
    }

    const data = (request.data ?? {}) as Record<string, unknown>;
    const targetUid = typeof data.uid === "string" ? data.uid.trim() : "";
    if (!targetUid) {
      throw new HttpsError("invalid-argument", "Invalid user.");
    }
    if (targetUid === actorUid) {
      throw new HttpsError(
        "failed-precondition",
        "You cannot delete your own account."
      );
    }

    const lockToken = await acquireAccountLock(targetUid, "delete");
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

      // Fetch before deletion so Auth email/name survive even without a profile.
      let authUser: { email?: string; displayName?: string } | null = null;
      try {
        authUser = await getAuth().getUser(targetUid);
      } catch (err) {
        if ((err as { code?: string }).code !== "auth/user-not-found") {
          throw err;
        }
      }

      const existingSnap = await db.ref(`accountEvents/${targetUid}`).get();
      let existing = (existingSnap.val() ?? null) as Record<string, unknown> | null;
      let preCreatedAt: number | null = null;
      // An orphan Auth account has no profile/event to preserve retryability
      // across Auth deletion, so retain its identity in a pending event first.
      if (!target && !existing && authUser) {
        await assertLockOwned();
        const now = Date.now();
        existing = {
          id: targetUid,
          email: authUser.email || "",
          name: authUser.displayName || "",
          status: "pending",
          createdAt: now,
          updatedAt: now,
        };
        await db.ref(`accountEvents/${targetUid}`).set(existing);
        preCreatedAt = now;
      }

      await assertLockOwned();
      // Auth deletion is the irreversible security step, so it runs first. A
      // retry of a half-deleted account tolerates the already-missing Auth user
      // and finishes the RTDB cleanup.
      let authDeleted = false;
      try {
        await getAuth().deleteUser(targetUid);
        authDeleted = true;
      } catch (err) {
        if ((err as { code?: string }).code !== "auth/user-not-found") {
          if (preCreatedAt !== null) {
            // Only remove our own pending pre-event; a newer operation may
            // already have replaced it with a finalized denied event.
            await compareAndSet<{ status?: unknown; createdAt?: unknown }>(
              db.ref(`accountEvents/${targetUid}`),
              (current) =>
                current?.status === "pending" &&
                current?.createdAt === preCreatedAt
                  ? null
                  : undefined
            );
          }
          throw err;
        }
      }

      if (!target && !authDeleted && !existing) {
        throw new HttpsError("not-found", "User not found.");
      }

      const now = Date.now();
      const email =
        target?.email ||
        authUser?.email ||
        (existing?.email as string | undefined) ||
        "";
      const name =
        target?.name ||
        authUser?.displayName ||
        (existing?.name as string | undefined) ||
        "";
      const deniedEvent = {
        ...(existing ?? {}),
        id: targetUid,
        email,
        name,
        status: "denied",
        createdAt:
          toMillis(existing?.createdAt) ??
          toMillis(target?.dateRegistered) ??
          now,
        updatedAt: now,
        deniedAt: now,
        deniedBy: actorUid,
        authDeleted: true,
        dbDeleted: true,
      };

      // One atomic root update: profile removal and the denied event commit
      // or fail together, so a failed write stays retryable.
      await assertLockOwned();
      await db.ref().update({
        [`users/${targetUid}`]: null,
        [`accountEvents/${targetUid}`]: deniedEvent,
        [`userActivity/${targetUid}`]: null,
      });

      await writeAudit({
        action: "user_deleted",
        actorUid,
        actorEmail: request.auth?.token?.email || null,
        targetUid,
        targetEmail:
          target?.email ||
          authUser?.email ||
          (existing?.email as string | undefined) ||
          null,
        targetRoles: target?.roles ?? null,
      });

      return { ok: true, uid: targetUid };
    } finally {
      await releaseAccountLock(targetUid, lockToken);
    }
  }
);
