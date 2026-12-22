import { getDatabase } from "firebase-admin/database";
import { onValueCreated } from "firebase-functions/v2/database";
import { REGION } from "./config";
import {
  checkRateLimit,
  compareAndSet,
  rateLimit,
  toMillis,
  writeAudit,
} from "./helpers";

// Control characters would forge line breaks in the alert fields.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const CONTROL_CHARS_GLOBAL = /[\u0000-\u001f\u007f]/g;
const NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000;

interface UserRecord {
  email?: string;
  name?: string;
  dateRegistered?: unknown;
}

interface AccountEvent {
  id: string;
  email: string;
  name: string;
  status: "pending";
  createdAt: number;
  updatedAt: number;
}

/**
 * Detective control for the accepted Google self-provisioning risk (C-40):
 * every first-time `users/{uid}` creation fans out an admin alert in real time.
 * Not preventive, so a stranger still holds read access until a human reacts.
 * New accounts are pending until an admin approves them (changeUserRole).
 */
export const onAccountCreated = onValueCreated(
  {
    region: REGION,
    ref: "/users/{uid}",
    retry: true,
  },
  async (event) => {
    const uid = event.params.uid;
    const user = event.data.val() as UserRecord | null;
    if (!user) {
      return;
    }

    const rawEmail = String(user.email ?? "").trim();
    const rawName = String(user.name ?? "").trim().slice(0, 200);
    const email = rawEmail.replace(CONTROL_CHARS_GLOBAL, "");
    const name = rawName.replace(CONTROL_CHARS_GLOBAL, "");
    const now = Date.now();
    const createdAt = toMillis(user.dateRegistered) ?? now;

    // Permanent retention: never overwrite a later status from a retried trigger.
    await compareAndSet<AccountEvent>(
      getDatabase().ref(`accountEvents/${uid}`),
      (current) =>
        current
          ? undefined
          : {
              id: uid,
              email,
              name,
              status: "pending",
              createdAt,
              updatedAt: now,
            }
    );

    if (CONTROL_CHARS.test(rawEmail) || CONTROL_CHARS.test(rawName)) {
      return;
    }
    // One notification per account per day bounds repeated trigger fires. The
    // window is only consumed after a successful write, so a failed delivery
    // can still be retried by Eventarc within the window.
    if (!(await checkRateLimit("accountCreatedNotify", uid, 1, NOTIFY_WINDOW_MS))) {
      return;
    }
    const label = (email || name || uid).slice(0, 200);

    try {
      await getDatabase().ref(`adminAlerts/account_created_${uid}`).set({
        type: "account_created",
        title: "New Account Created",
        body: `New account for ${label} (pending approval).`,
        data: { uid, email, name },
        createdAt: Date.now(),
        createdBy: "system",
        emailStatus: "pending",
        emailError: null,
        recipientCount: 0,
      });
    } catch (err) {
      // Dead-letter the failure so the C-40 detective control never fails
      // silently, then rethrow so Eventarc retries.
      await writeAudit({
        action: "account_created_notify_failed",
        uid,
        email,
        error: (err as Error).message,
      });
      throw err;
    }

    await rateLimit("accountCreatedNotify", uid, 1, NOTIFY_WINDOW_MS);
    // Durable record for signup-trend visibility (the alert itself expires).
    await writeAudit({ action: "account_created_notified", uid, email });
  }
);
