import { getDatabase } from "firebase-admin/database";
import { beforeUserSignedIn } from "firebase-functions/v2/identity";
import { REGION } from "./config";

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
    const ref = getDatabase().ref("loginAudit").push();
    await ref.set({
      id: ref.key,
      action: "sign_in",
      uid,
      email: typeof event.data?.email === "string" ? event.data.email : null,
      provider,
      ip: clip(event.ipAddress, IP_MAX),
      userAgent: clip(event.userAgent, USER_AGENT_MAX),
      createdAt: Date.now(),
    });
  } catch {
    // Fail open: the sign-in proceeds without an audit row.
  }
});
