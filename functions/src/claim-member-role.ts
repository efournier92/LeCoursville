import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";

interface Roles {
  user?: boolean;
  admin?: boolean;
  super?: boolean;
}

// Mirrors the server-owned RTDB membership into the token so Storage rules see
// it for accounts approved before claims shipped. It cannot self-grant: it only
// reads RTDB and ignores client input.
export const claimMemberRole = onCall(
  { region: REGION, cors: true },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }

    const snap = await getDatabase().ref(`users/${uid}/roles`).get();
    const roles = (snap.val() ?? {}) as Roles;
    const approved =
      roles.user === true || roles.admin === true || roles.super === true;
    const admin = roles.admin === true || roles.super === true;

    await getAuth().setCustomUserClaims(uid, { approved, admin });

    return { ok: true, uid, approved, admin };
  }
);
