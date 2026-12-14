import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";
import { isSuper, writeAudit } from "./helpers";

interface UserRecord {
  email?: string;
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

    const db = getDatabase();
    const targetSnap = await db.ref(`users/${targetUid}`).get();
    const target = (targetSnap.val() ?? null) as UserRecord | null;

    // Auth deletion is the irreversible security step, so it runs first. A retry
    // of a half-deleted account tolerates the already-missing Auth user and
    // finishes the RTDB cleanup.
    let authDeleted = false;
    try {
      await getAuth().deleteUser(targetUid);
      authDeleted = true;
    } catch (err) {
      if ((err as { code?: string }).code !== "auth/user-not-found") {
        throw err;
      }
    }

    if (!target && !authDeleted) {
      throw new HttpsError("not-found", "User not found.");
    }

    await db.ref(`users/${targetUid}`).remove();

    await writeAudit({
      action: "user_deleted",
      actorUid,
      actorEmail: request.auth?.token?.email || null,
      targetUid,
      targetEmail: target?.email ?? null,
      targetRoles: target?.roles ?? null,
    });

    return { ok: true, uid: targetUid };
  }
);
