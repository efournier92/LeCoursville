import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import { adminUserActivity } from "./admin-user-activity";
import type { UserActivityResponse } from "./admin-user-activity";
import { fakeDb, resetFakeState } from "./test-support";

const superAuth = { uid: "admin-1", token: {} };

async function seedSuper(uid = "admin-1") {
  await fakeDb.ref(`users/${uid}/roles/super`).set(true);
}

function invoke(data: Record<string, unknown>, auth: unknown = superAuth) {
  return adminUserActivity.run({ data, auth, rawRequest: {} } as never);
}

describe("adminUserActivity", () => {
  beforeEach(async () => {
    resetFakeState();
    await seedSuper();
  });

  it("rejects an unauthenticated caller", async () => {
    await expect(
      invoke({ uid: "target-1", startMs: 0, endMs: 1000 }, null)
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects a content admin who is not super", async () => {
    await fakeDb
      .ref("users/admin-2/roles")
      .set({ user: true, admin: true, super: false });

    await expect(
      invoke(
        { uid: "target-1", startMs: 0, endMs: 1000 },
        { uid: "admin-2", token: {} }
      )
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("rejects a member", async () => {
    await fakeDb.ref("users/member-1/roles").set({ user: true, super: false });

    await expect(
      invoke(
        { uid: "target-1", startMs: 0, endMs: 1000 },
        { uid: "member-1", token: {} }
      )
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("reads events across two UTC day buckets for a local-day window", async () => {
    const startMs = Date.UTC(2026, 0, 10, 22, 0, 0);
    const endMs = Date.UTC(2026, 0, 11, 2, 0, 0);
    await fakeDb.ref("users/target-1").set({
      name: "Target User",
      email: "target@example.com",
    });
    await fakeDb.ref("userActivity/target-1/2026-01-10").set({
      "evt-a": {
        action: "upload_approved",
        createdAt: Date.UTC(2026, 0, 10, 22, 30, 0),
        summary: "Approved upload file.jpg",
        sourceKey: "up-1",
      },
      "evt-before": {
        action: "media_update",
        createdAt: Date.UTC(2026, 0, 10, 21, 59, 0),
        summary: "Before window",
        sourceKey: "media-1",
      },
    });
    await fakeDb.ref("userActivity/target-1/2026-01-11").set({
      "evt-b": {
        action: "media_upload",
        createdAt: Date.UTC(2026, 0, 11, 1, 0, 0),
        summary: "Uploaded media m1",
        sourceKey: "b1",
      },
      "evt-after": {
        action: "media_delete",
        createdAt: Date.UTC(2026, 0, 11, 2, 0, 0),
        summary: "At exclusive end",
        sourceKey: "m1",
      },
    });

    const result = (await invoke({
      uid: "target-1",
      startMs,
      endMs,
    })) as UserActivityResponse;

    expect(result.uid).toBe("target-1");
    expect(result.user).toEqual({
      uid: "target-1",
      name: "Target User",
      email: "target@example.com",
    });
    expect(result.truncated).toBe(false);
    expect(result.events.map((e) => e.eventKey)).toEqual(["evt-a", "evt-b"]);
    expect(result.events[0]).toMatchObject({
      action: "upload_approved",
      createdAt: Date.UTC(2026, 0, 10, 22, 30, 0),
      summary: "Approved upload file.jpg",
    });
  });

  it("joins loginAudit for sign_in events only", async () => {
    const startMs = Date.UTC(2026, 0, 10, 0, 0, 0);
    const endMs = Date.UTC(2026, 0, 10, 23, 59, 0);
    await fakeDb.ref("loginAudit/la-1").set({
      ip: "203.0.113.9",
      userAgent: "TestAgent/1.0",
      provider: "password",
      email: "target@example.com",
    });
    await fakeDb.ref("userActivity/target-1/2026-01-10").set({
      "signin-la-1": {
        action: "sign_in",
        createdAt: Date.UTC(2026, 0, 10, 10, 0, 0),
        summary: "Signed in",
        sourceKey: "la-1",
        loginAuditKey: "la-1",
      },
      "media-up-1": {
        action: "media_upload",
        createdAt: Date.UTC(2026, 0, 10, 11, 0, 0),
        summary: "Uploaded media m1",
        sourceKey: "b1",
      },
    });

    const result = (await invoke({
      uid: "target-1",
      startMs,
      endMs,
    })) as UserActivityResponse;

    expect(result.events).toHaveLength(2);
    expect(result.events[0].signIn).toEqual({
      ip: "203.0.113.9",
      userAgent: "TestAgent/1.0",
      provider: "password",
      email: "target@example.com",
    });
    expect(result.events[1].signIn).toBeUndefined();
  });

  it("rejects an invalid uid or window", async () => {
    await expect(
      invoke({ uid: "bad/uid", startMs: 0, endMs: 1000 })
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      invoke({ uid: "target-1", startMs: 0, endMs: 27 * 3600 * 1000 + 1 })
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});
