import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION, isDevProject } from "./config";
import { utcDayKey } from "./user-activity";

const DAY_MS = 86400000;
const MAX_WINDOW_MS = 27 * 60 * 60 * 1000;
const MAX_EVENTS = 500;
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export interface UserActivitySignIn {
  ip: string | null;
  userAgent: string | null;
  provider: string | null;
  email: string | null;
}

export interface UserActivityItem {
  eventKey: string;
  action: string;
  createdAt: number;
  summary: string;
  signIn?: UserActivitySignIn;
}

export interface UserActivityResponse {
  uid: string;
  user: { uid: string; name: string; email: string } | null;
  events: UserActivityItem[];
  truncated: boolean;
}

interface StoredActivity {
  action?: unknown;
  createdAt?: unknown;
  summary?: unknown;
  loginAuditKey?: unknown;
}

interface StoredLoginAudit {
  ip?: unknown;
  userAgent?: unknown;
  provider?: unknown;
  email?: unknown;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function fixtureFor(
  uid: string,
  startMs: number,
  endMs: number
): UserActivityResponse {
  const span = endMs - startMs;
  return {
    uid,
    user: { uid, name: "Fixture User", email: "fixture@example.com" },
    events: [
      {
        eventKey: "fixture-signin",
        action: "sign_in",
        createdAt: startMs + Math.floor(span / 3),
        summary: "Signed in",
      },
      {
        eventKey: "fixture-role",
        action: "role_change",
        createdAt: startMs + Math.floor((2 * span) / 3),
        summary: "Role changed",
      },
    ],
    truncated: false,
  };
}

export const adminUserActivity = onCall(
  { region: REGION, cors: true },
  async (request) => {
    const callerUid = request.auth?.uid;
    if (!callerUid) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }
    const superRole = await getDatabase()
      .ref(`users/${callerUid}/roles/super`)
      .get();
    if (superRole.val() !== true) {
      throw new HttpsError("permission-denied", "Super admin access required.");
    }

    const data = (request.data ?? {}) as Record<string, unknown>;
    const targetUid = typeof data.uid === "string" ? data.uid : "";
    if (!UID_PATTERN.test(targetUid)) {
      throw new HttpsError("invalid-argument", "Invalid user id.");
    }
    const startMs = data.startMs;
    const endMs = data.endMs;
    if (
      typeof startMs !== "number" ||
      typeof endMs !== "number" ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      !Number.isInteger(startMs) ||
      !Number.isInteger(endMs) ||
      endMs <= startMs ||
      endMs - startMs > MAX_WINDOW_MS
    ) {
      throw new HttpsError("invalid-argument", "Invalid time window.");
    }

    if (process.env.FUNCTIONS_EMULATOR !== "true" && isDevProject()) {
      return fixtureFor(targetUid, startMs, endMs);
    }

    const db = getDatabase();
    const days: string[] = [];
    const endDayStart = Math.floor(endMs / DAY_MS) * DAY_MS;
    for (
      let day = Math.floor(startMs / DAY_MS) * DAY_MS;
      day <= endDayStart;
      day += DAY_MS
    ) {
      days.push(utcDayKey(day));
    }

    const [bucketSnaps, userSnap] = await Promise.all([
      Promise.all(days.map((day) => db.ref(`userActivity/${targetUid}/${day}`).get())),
      db.ref(`users/${targetUid}`).get(),
    ]);

    const found: Array<{ eventKey: string; event: StoredActivity }> = [];
    for (const snap of bucketSnaps) {
      const bucket = (snap.val() ?? null) as Record<string, unknown> | null;
      if (!bucket || typeof bucket !== "object") {
        continue;
      }
      for (const [eventKey, value] of Object.entries(bucket)) {
        if (!value || typeof value !== "object") {
          continue;
        }
        const event = value as StoredActivity;
        if (typeof event.createdAt !== "number") {
          continue;
        }
        if (event.createdAt < startMs || event.createdAt >= endMs) {
          continue;
        }
        found.push({ eventKey, event });
      }
    }
    found.sort(
      (a, b) =>
        (a.event.createdAt as number) - (b.event.createdAt as number) ||
        (a.eventKey < b.eventKey ? -1 : a.eventKey > b.eventKey ? 1 : 0)
    );
    const truncated = found.length > MAX_EVENTS;
    const page = found.slice(0, MAX_EVENTS);

    const loginKeys = [
      ...new Set(
        page
          .filter(
            (item) =>
              item.event.action === "sign_in" &&
              typeof item.event.loginAuditKey === "string" &&
              item.event.loginAuditKey
          )
          .map((item) => item.event.loginAuditKey as string)
      ),
    ];
    const loginSnaps = await Promise.all(
      loginKeys.map((key) => db.ref(`loginAudit/${key}`).get())
    );
    const loginAudits = new Map<string, StoredLoginAudit>();
    loginKeys.forEach((key, index) => {
      const value = loginSnaps[index].val();
      if (value && typeof value === "object") {
        loginAudits.set(key, value as StoredLoginAudit);
      }
    });

    const events: UserActivityItem[] = page.map(({ eventKey, event }) => {
      const action = typeof event.action === "string" ? event.action : "";
      const item: UserActivityItem = {
        eventKey,
        action,
        createdAt: event.createdAt as number,
        summary: typeof event.summary === "string" ? event.summary : "",
      };
      if (action === "sign_in" && typeof event.loginAuditKey === "string") {
        const audit = loginAudits.get(event.loginAuditKey);
        if (audit) {
          item.signIn = {
            ip: nullableString(audit.ip),
            userAgent: nullableString(audit.userAgent),
            provider: nullableString(audit.provider),
            email: nullableString(audit.email),
          };
        }
      }
      return item;
    });

    const rawUser = userSnap.val() as
      | { name?: unknown; email?: unknown }
      | null;
    const user =
      rawUser && typeof rawUser === "object"
        ? {
            uid: targetUid,
            name: typeof rawUser.name === "string" ? rawUser.name : "",
            email: typeof rawUser.email === "string" ? rawUser.email : "",
          }
        : null;

    return { uid: targetUid, user, events, truncated } satisfies UserActivityResponse;
  }
);
