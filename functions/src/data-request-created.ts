import { getDatabase } from "firebase-admin/database";
import {
  onValueCreated,
  onValueUpdated,
} from "firebase-functions/v2/database";
import { REGION } from "./config";
import { logUserActivity } from "./user-activity";

// Collapse control characters and newlines so attacker-supplied values cannot
// forge extra lines in the plain-text alert mail.
function oneLine(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim();
}

interface DataRequest {
  id?: string;
  contact?: string;
  description?: string;
  status?: string;
  createdAt?: number;
  requesterUid?: string;
  updatedBy?: string;
  throttleKey?: string;
}

export const onDataRequestCreated = onValueCreated(
  {
    region: REGION,
    ref: "/dataRequests/{requestId}",
  },
  async (event) => {
    const request = event.data.val() as DataRequest | null;
    if (!request) {
      return;
    }
    const requestId = event.params.requestId;

    await getDatabase()
      .ref(`adminAlerts/data-request-${requestId}`)
      .set({
        type: "data_request",
        title: "Data And Privacy Request",
        body: oneLine(request.description),
        data: {
          email: oneLine(request.contact),
          requestId,
        },
        createdAt: request.createdAt ?? Date.now(),
        createdBy: "system",
        emailStatus: "pending",
        emailError: null,
        recipientCount: 0,
      });

    const requesterUid =
      typeof request.requesterUid === "string" && request.requesterUid.trim()
        ? request.requesterUid
        : null;
    if (requesterUid) {
      await logUserActivity({
        uid: requesterUid,
        eventKey: `data-request-${requestId}-created`,
        action: "data_request_created",
        summary: "Data request created",
        sourceKey: requestId,
        actorUid: requesterUid,
        createdAt: Date.now(),
      });
    }
  }
);

export const onDataRequestUpdated = onValueUpdated(
  {
    region: REGION,
    ref: "/dataRequests/{requestId}",
  },
  async (event) => {
    const before = event.data.before.val() as DataRequest | null;
    const after = event.data.after.val() as DataRequest | null;
    if (!after || after.status !== "closed" || before?.status === "closed") {
      return;
    }
    const updatedBy =
      typeof after.updatedBy === "string" && after.updatedBy.trim()
        ? after.updatedBy
        : null;
    if (!updatedBy) {
      return;
    }
    const requestId = event.params.requestId;
    await logUserActivity({
      uid: updatedBy,
      eventKey: `data-request-${requestId}-closed`,
      action: "data_request_closed",
      summary: "Data request closed",
      sourceKey: requestId,
      actorUid: updatedBy,
      createdAt: Date.now(),
    });
  }
);
