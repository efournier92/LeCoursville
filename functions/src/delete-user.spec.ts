import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

vi.mock("firebase-admin/auth", async () => {
  const { authMock } = await import("./test-support");
  return { getAuth: () => authMock };
});

import { deleteUser } from "./delete-user";
import { authMock, fakeDb, resetFakeState } from "./test-support";

const superAuth = {
  uid: "super-1",
  token: { email: "super@example.com" },
  rawToken: "token",
};

function invoke(data: Record<string, unknown>, auth: unknown = superAuth) {
  return deleteUser.run({ data, auth, rawRequest: {} } as never);
}

async function seedUser(
  uid: string,
  roles: Record<string, boolean>,
  email?: string
): Promise<void> {
  await fakeDb.ref(`users/${uid}`).set({
    id: uid,
    email: email ?? `${uid}@example.com`,
    roles,
  });
}

async function seedSuper(uid = "super-1"): Promise<void> {
  await seedUser(uid, { user: true, admin: true, super: true });
}

function auditEntries(): Array<Record<string, unknown>> {
  const raw = (fakeDb.store["recoveryAudit"] ?? {}) as Record<
    string,
    Record<string, unknown>
  >;
  return Object.values(raw);
}

describe("deleteUser", () => {
  beforeEach(() => resetFakeState());

  it("rejects an unauthenticated caller", async () => {
    await expect(invoke({ uid: "target-1" }, null)).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects an admin who is not super", async () => {
    await seedUser("admin-1", { user: true, admin: true, super: false });

    await expect(
      invoke({ uid: "target-1" }, {
        uid: "admin-1",
        token: { email: "admin@example.com" },
      })
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("rejects an empty or missing target uid", async () => {
    await seedSuper();

    await expect(invoke({ uid: "" })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(invoke({ uid: "   " })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(invoke({})).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("refuses to let an admin delete their own account", async () => {
    await seedSuper();

    await expect(invoke({ uid: "super-1" })).rejects.toMatchObject({
      code: "failed-precondition",
    });

    expect(fakeDb.read("users/super-1")).not.toBeNull();
    expect(authMock.deleteUser).not.toHaveBeenCalled();
    expect(auditEntries()).toHaveLength(0);
  });

  it("deletes the auth account and profile and writes one audit row", async () => {
    await seedSuper();
    await seedUser("target-1", { user: true }, "target@example.com");
    authMock.users.set("target@example.com", { uid: "target-1" });

    await expect(invoke({ uid: "target-1" })).resolves.toEqual({
      ok: true,
      uid: "target-1",
    });

    expect(authMock.deleteUser).toHaveBeenCalledWith("target-1");
    expect(fakeDb.read("users/target-1")).toBeNull();
    expect(fakeDb.read("accountLocks/target-1")).toBeNull();
    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      id: "target-1",
      email: "target@example.com",
      status: "denied",
      deniedBy: "super-1",
      deniedAt: expect.any(Number),
      updatedAt: expect.any(Number),
      authDeleted: true,
      dbDeleted: true,
    });
    const audits = auditEntries();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: "user_deleted",
      actorUid: "super-1",
      targetUid: "target-1",
      targetEmail: "target@example.com",
    });
  });

  it("rejects while a fresh account lock exists", async () => {
    await seedSuper();
    await seedUser("target-1", { user: true }, "target@example.com");
    await fakeDb.ref("accountLocks/target-1").set({
      op: "role",
      at: Date.now(),
    });

    await expect(invoke({ uid: "target-1" })).rejects.toMatchObject({
      code: "aborted",
    });
    expect(fakeDb.read("users/target-1")).not.toBeNull();
    expect(authMock.deleteUser).not.toHaveBeenCalled();
  });

  it("preserves approved history when deleting an approved user", async () => {
    await seedSuper();
    await seedUser("target-1", { user: true }, "target@example.com");
    authMock.users.set("target@example.com", { uid: "target-1" });
    await fakeDb.ref("accountEvents/target-1").set({
      id: "target-1",
      email: "target@example.com",
      name: "Target User",
      status: "approved",
      createdAt: 100,
      updatedAt: 200,
      approvedAt: 200,
      approvedBy: "super-0",
    });

    await invoke({ uid: "target-1" });

    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      status: "denied",
      createdAt: 100,
      approvedAt: 200,
      approvedBy: "super-0",
      deniedBy: "super-1",
      authDeleted: true,
      dbDeleted: true,
    });
  });

  it("retains the Auth email for an orphan auth account", async () => {
    await seedSuper();
    authMock.users.set("orphan@example.com", {
      uid: "target-1",
      email: "orphan@example.com",
    });

    await expect(invoke({ uid: "target-1" })).resolves.toEqual({
      ok: true,
      uid: "target-1",
    });

    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      id: "target-1",
      email: "orphan@example.com",
      status: "denied",
      deniedBy: "super-1",
      authDeleted: true,
      dbDeleted: true,
    });
    expect(auditEntries()[0]).toMatchObject({
      targetUid: "target-1",
      targetEmail: "orphan@example.com",
    });
  });

  it("finalizes a retried deletion when only the event remains", async () => {
    await seedSuper();
    await fakeDb.ref("accountEvents/target-1").set({
      id: "target-1",
      email: "retained@example.com",
      name: "Retained User",
      status: "approved",
      createdAt: 100,
      updatedAt: 200,
      approvedAt: 200,
      approvedBy: "super-0",
    });

    await expect(invoke({ uid: "target-1" })).resolves.toEqual({
      ok: true,
      uid: "target-1",
    });

    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      status: "denied",
      email: "retained@example.com",
      name: "Retained User",
      createdAt: 100,
      approvedAt: 200,
      approvedBy: "super-0",
      deniedBy: "super-1",
      authDeleted: true,
      dbDeleted: true,
    });
    expect(auditEntries()[0]).toMatchObject({
      action: "user_deleted",
      targetUid: "target-1",
      targetEmail: "retained@example.com",
    });
  });

  it("aborts without deleting the profile when the lock token is replaced", async () => {
    await seedSuper();
    await seedUser("target-1", { user: true }, "target@example.com");
    authMock.deleteUser.mockImplementationOnce(async () => {
      await fakeDb.ref("accountLocks/target-1").set({
        op: "role",
        at: Date.now(),
        token: "other",
      });
    });

    await expect(invoke({ uid: "target-1" })).rejects.toMatchObject({
      code: "aborted",
    });

    expect(fakeDb.read("users/target-1")).not.toBeNull();
    expect(fakeDb.read("accountEvents/target-1")).toBeNull();
    expect(auditEntries()).toHaveLength(0);
  });

  it("keeps a pending orphan event when the final update fails and finalizes on retry", async () => {
    await seedSuper();
    authMock.users.set("orphan@example.com", {
      uid: "target-1",
      email: "orphan@example.com",
      displayName: "Orphan User",
    });
    const originalRef = fakeDb.ref.bind(fakeDb);
    let failOnce = true;
    const refSpy = vi.spyOn(fakeDb, "ref").mockImplementation(((path: string) => {
      if (!path && failOnce) {
        failOnce = false;
        return {
          update: () => Promise.reject(new Error("db down")),
        } as never;
      }
      return originalRef(path);
    }) as never);

    try {
      await expect(invoke({ uid: "target-1" })).rejects.toThrow("db down");
    } finally {
      refSpy.mockRestore();
    }

    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      id: "target-1",
      email: "orphan@example.com",
      name: "Orphan User",
      status: "pending",
    });
    expect(fakeDb.read("accountEvents/target-1")).not.toMatchObject({
      authDeleted: true,
      dbDeleted: true,
    });

    await expect(invoke({ uid: "target-1" })).resolves.toEqual({
      ok: true,
      uid: "target-1",
    });
    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      id: "target-1",
      email: "orphan@example.com",
      name: "Orphan User",
      status: "denied",
      deniedBy: "super-1",
      authDeleted: true,
      dbDeleted: true,
    });
  });

  it("does not delete a newer finalized event on an Auth deletion error", async () => {
    await seedSuper();
    authMock.users.set("orphan@example.com", {
      uid: "target-1",
      email: "orphan@example.com",
      displayName: "Orphan User",
    });
    authMock.deleteUser.mockImplementationOnce(async () => {
      await fakeDb.ref("accountLocks/target-1").set({
        op: "delete",
        at: Date.now(),
        token: "newer",
      });
      await fakeDb.ref("accountEvents/target-1").set({
        id: "target-1",
        email: "orphan@example.com",
        name: "Orphan User",
        status: "denied",
        createdAt: 1,
        updatedAt: 2,
        deniedAt: 2,
        deniedBy: "super-2",
        authDeleted: true,
        dbDeleted: true,
      });
      throw Object.assign(new Error("auth failed"), {
        code: "auth/internal-error",
      });
    });

    await expect(invoke({ uid: "target-1" })).rejects.toThrow("auth failed");

    expect(fakeDb.read("accountEvents/target-1")).toMatchObject({
      status: "denied",
      deniedBy: "super-2",
      authDeleted: true,
      dbDeleted: true,
    });
  });

  it("tolerates a missing auth user but still removes the profile", async () => {
    await seedSuper();
    await seedUser("target-1", { user: true }, "target@example.com");

    await expect(invoke({ uid: "target-1" })).resolves.toEqual({
      ok: true,
      uid: "target-1",
    });

    expect(authMock.deleteUser).toHaveBeenCalledWith("target-1");
    expect(fakeDb.read("users/target-1")).toBeNull();
    expect(auditEntries()).toHaveLength(1);
  });

  it("deletes an orphan auth account with no profile", async () => {
    await seedSuper();
    authMock.users.set("target@example.com", { uid: "target-1" });

    await expect(invoke({ uid: "target-1" })).resolves.toEqual({
      ok: true,
      uid: "target-1",
    });

    expect(authMock.deleteUser).toHaveBeenCalledWith("target-1");
    expect(auditEntries()[0]).toMatchObject({
      targetUid: "target-1",
      targetEmail: null,
    });
  });

  it("rejects when neither a profile nor an auth user exists", async () => {
    await seedSuper();

    await expect(invoke({ uid: "missing" })).rejects.toMatchObject({
      code: "not-found",
    });
    expect(auditEntries()).toHaveLength(0);
  });

  it("propagates a non user-not-found auth error and keeps the profile", async () => {
    await seedSuper();
    await seedUser("target-1", { user: true }, "target@example.com");
    const failure = Object.assign(new Error("auth failed"), {
      code: "auth/internal-error",
    });
    authMock.deleteUser.mockRejectedValueOnce(failure);

    await expect(invoke({ uid: "target-1" })).rejects.toThrow("auth failed");

    expect(fakeDb.read("users/target-1")).not.toBeNull();
    expect(auditEntries()).toHaveLength(0);
  });
});
