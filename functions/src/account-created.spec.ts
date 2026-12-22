import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

vi.mock("./helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./helpers")>();
  return { ...actual, sendEmail: vi.fn(actual.sendEmail) };
});

import { onAccountCreated } from "./account-created";
import { sendEmail } from "./helpers";
import { fakeDb, resetFakeState } from "./test-support";

function eventFor(uid: string, value: unknown) {
  return { data: { val: () => value }, params: { uid } } as never;
}

function audits(): Array<Record<string, unknown>> {
  return Object.values(
    (fakeDb.store["recoveryAudit"] ?? {}) as Record<string, Record<string, unknown>>
  );
}

describe("onAccountCreated", () => {
  beforeEach(() => {
    resetFakeState();
    vi.mocked(sendEmail).mockClear();
  });

  it("writes an account_created admin alert and no owner email", async () => {
    await onAccountCreated.run(
      eventFor("u1", {
        email: "new@example.com",
        name: "New User",
        dateRegistered: 1700000000000,
        roles: { user: true },
      })
    );

    expect(fakeDb.read("accountEvents/u1")).toMatchObject({
      id: "u1",
      email: "new@example.com",
      name: "New User",
      status: "pending",
      createdAt: 1700000000000,
      updatedAt: expect.any(Number),
    });
    expect(fakeDb.read("adminAlerts/account_created_u1")).toMatchObject({
      type: "account_created",
      data: { uid: "u1", email: "new@example.com", name: "New User" },
      emailStatus: "pending",
      createdBy: "system",
      recipientCount: 0,
      emailError: null,
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(audits()[0]).toMatchObject({ action: "account_created_notified", uid: "u1" });
  });

  it("does not overwrite an existing approved event on a retried trigger", async () => {
    await fakeDb.ref("accountEvents/u1").set({
      id: "u1",
      email: "new@example.com",
      name: "New User",
      status: "approved",
      createdAt: 100,
      updatedAt: 200,
      approvedAt: 200,
      approvedBy: "super-1",
    });

    await onAccountCreated.run(
      eventFor("u1", { email: "new@example.com", name: "New User" })
    );

    expect(fakeDb.read("accountEvents/u1")).toMatchObject({
      status: "approved",
      createdAt: 100,
      approvedAt: 200,
      approvedBy: "super-1",
    });
  });

  it("does not grant roles/user to a new signup", async () => {
    await onAccountCreated.run(
      eventFor("u1", { email: "new@example.com", name: "New User" })
    );

    expect(fakeDb.read("users/u1/roles/user")).toBeNull();
    expect(fakeDb.read("adminAlerts/account_created_u1")).not.toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does nothing for an empty record", async () => {
    await onAccountCreated.run(eventFor("u1", null));
    expect(fakeDb.read("adminAlerts/account_created_u1")).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rethrows on write failure, dead-letters it, and keeps the window open", async () => {
    const originalRef = fakeDb.ref.bind(fakeDb);
    const refSpy = vi.spyOn(fakeDb, "ref").mockImplementation((path: string) => {
      if (path.startsWith("adminAlerts/")) {
        throw new Error("db down");
      }
      return originalRef(path);
    });

    try {
      await expect(
        onAccountCreated.run(eventFor("u1", { email: "new@example.com" }))
      ).rejects.toThrow("db down");
    } finally {
      refSpy.mockRestore();
    }

    expect(fakeDb.read("rateLimits/accountCreatedNotify/u1")).toBeNull();
    expect(audits()[0]).toMatchObject({ action: "account_created_notify_failed" });
  });

  it("skips a record whose name carries control characters", async () => {
    await onAccountCreated.run(
      eventFor("u1", { email: "new@example.com", name: "Bad\r\nName" })
    );
    expect(fakeDb.read("accountEvents/u1")).toMatchObject({
      email: "new@example.com",
      name: "BadName",
      status: "pending",
    });
    expect(fakeDb.read("adminAlerts/account_created_u1")).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("notifies at most once per account per day", async () => {
    const record = { email: "new@example.com", name: "New User" };
    await onAccountCreated.run(eventFor("u1", record));
    await onAccountCreated.run(eventFor("u1", record));

    const notified = audits().filter((a) => a.action === "account_created_notified");
    expect(notified).toHaveLength(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
