import { getDatabase } from "firebase-admin/database";

const SUMMARY_MAX = 200;
const SOURCE_KEY_MAX = 128;
const EMAIL_MAX = 160;

export interface UserActivityEvent {
  action: string;
  createdAt: number;
  summary: string;
  sourceKey: string;
  actorUid?: string;
  actorEmail?: string;
  targetUid?: string;
  targetEmail?: string;
  loginAuditKey?: string;
}

export interface UserActivityEntry extends Omit<UserActivityEvent, "createdAt"> {
  uid: string;
  eventKey: string;
  createdAt?: number;
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function userActivityPath(
  uid: string,
  createdAt: number,
  eventKey: string
): string {
  return `userActivity/${uid}/${utcDayKey(createdAt)}/${eventKey.replace(/\//g, "_")}`;
}

function activityFields(
  entry: UserActivityEntry,
  createdAt: number
): Record<string, unknown> {
  const event: Record<string, unknown> = {
    action: entry.action,
    createdAt,
    summary: entry.summary.slice(0, SUMMARY_MAX),
    sourceKey: entry.sourceKey.slice(0, SOURCE_KEY_MAX),
  };
  if (nonEmpty(entry.actorUid)) event.actorUid = entry.actorUid;
  if (nonEmpty(entry.actorEmail)) {
    event.actorEmail = entry.actorEmail.trim().slice(0, EMAIL_MAX);
  }
  if (nonEmpty(entry.targetUid)) event.targetUid = entry.targetUid;
  if (nonEmpty(entry.targetEmail)) {
    event.targetEmail = entry.targetEmail.trim().slice(0, EMAIL_MAX);
  }
  if (nonEmpty(entry.loginAuditKey)) event.loginAuditKey = entry.loginAuditKey;
  return event;
}

export function addUserActivity(
  updates: Record<string, unknown>,
  entry: UserActivityEntry
): void {
  const createdAt = entry.createdAt ?? Date.now();
  updates[userActivityPath(entry.uid, createdAt, entry.eventKey)] = activityFields(
    entry,
    createdAt
  );
}

export async function logUserActivity(entry: UserActivityEntry): Promise<void> {
  try {
    const createdAt = entry.createdAt ?? Date.now();
    await getDatabase()
      .ref(userActivityPath(entry.uid, createdAt, entry.eventKey))
      .set(activityFields(entry, createdAt));
  } catch (err) {
    console.error("Could not write user activity", err);
  }
}
