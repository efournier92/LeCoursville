import { getDatabase } from "firebase-admin/database";
import { beforeUserSignedIn } from "firebase-functions/v2/identity";
import { REGION } from "./config";
import { addUserActivity } from "./user-activity";

const IP_MAX = 64;
const USER_AGENT_MAX = 512;

function clip(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

// A blocking trigger must fail open so an audit outage never stops sign-in.
export const auditLogin = beforeUserSignedIn({ region: REGION }, async (event) => {
  const uid = event.data?.uid;
  if (typeof uid !== "string" || !uid.trim()) {
    return;
  }

  const provider =
    nonEmpty(event.additionalUserInfo?.providerId) ??
    nonEmpty(event.credential?.signInMethod);

  try {
    const db = getDatabase();
    const ref = db.ref("loginAudit").push();
    const key = ref.key;
    if (!key) {
      return;
    }
    const now = Date.now();
    const updates: Record<string, unknown> = {
      [`loginAudit/${key}`]: {
        id: key,
        action: "sign_in",
        uid,
        email: typeof event.data?.email === "string" ? event.data.email : null,
        provider,
        ip: clip(event.ipAddress, IP_MAX),
        userAgent: clip(event.userAgent, USER_AGENT_MAX),
        createdAt: now,
      },
    };
    addUserActivity(updates, {
      uid,
      eventKey: `signin-${key}`,
      action: "sign_in",
      summary: "Signed in",
      sourceKey: key,
      loginAuditKey: key,
      createdAt: now,
    });
    await db.ref().update(updates);
  } catch (err) {
    // Fail open: the sign-in proceeds without an audit row.
    console.error("Could not write login audit", err);
  }
});
