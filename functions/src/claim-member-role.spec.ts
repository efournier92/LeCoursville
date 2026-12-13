import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

vi.mock("firebase-admin/auth", async () => {
  const { authMock } = await import("./test-support");
  return { getAuth: () => authMock };
});

import { claimMemberRole } from "./claim-member-role";
import { authMock, fakeDb, resetFakeState } from "./test-support";

const auth = {
  uid: "member-1",
  token: { email: "member@example.com" },
  rawToken: "token",
};

function invoke(data: Record<string, unknown> = {}, caller: unknown = auth) {
  return claimMemberRole.run({ data, auth: caller, rawRequest: {} } as never);
}

describe("claimMemberRole", () => {
  beforeEach(() => resetFakeState());

  it("rejects an unauthenticated caller", async () => {
    await expect(invoke({}, null)).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("does not grant roles/user, ignoring spoofed input", async () => {
    await fakeDb.ref("users/member-1/roles/admin").set(true);

    await expect(invoke({ uid: "someone-else" })).resolves.toEqual({
      ok: true,
      uid: "member-1",
      approved: true,
      admin: true,
    });

    expect(fakeDb.read("users/member-1/roles/user")).toBeNull();
    expect(fakeDb.read("users/member-1/roles/admin")).toBe(true);
    expect(fakeDb.read("users/someone-else")).toBeNull();
    expect(authMock.setCustomUserClaims).toHaveBeenCalledWith("member-1", {
      approved: true,
      admin: true,
    });
  });

  it("is idempotent and leaves existing roles untouched", async () => {
    await fakeDb.ref("users/member-1/roles/super").set(true);

    await invoke();
    await invoke();

    expect(fakeDb.read("users/member-1/roles")).toEqual({ super: true });
    expect(authMock.setCustomUserClaims).toHaveBeenCalledTimes(2);
    expect(authMock.setCustomUserClaims).toHaveBeenCalledWith("member-1", {
      approved: true,
      admin: true,
    });
  });

  it("sets approved false when no roles node exists", async () => {
    await expect(invoke()).resolves.toEqual({
      ok: true,
      uid: "member-1",
      approved: false,
      admin: false,
    });

    expect(authMock.setCustomUserClaims).toHaveBeenCalledWith("member-1", {
      approved: false,
      admin: false,
    });
  });

  it("sets approved true for a member", async () => {
    await fakeDb.ref("users/member-1/roles/user").set(true);

    await expect(invoke()).resolves.toEqual({
      ok: true,
      uid: "member-1",
      approved: true,
      admin: false,
    });

    expect(authMock.setCustomUserClaims).toHaveBeenCalledWith("member-1", {
      approved: true,
      admin: false,
    });
  });
});
