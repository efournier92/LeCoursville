import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import { auditLogin } from "./audit-login";
import { fakeDb, resetFakeState } from "./test-support";

function eventFor(overrides: Record<string, unknown> = {}) {
  return {
    data: { uid: "u1", email: "user@example.com" },
    ipAddress: "127.0.0.1",
    userAgent: "TestAgent/1.0",
    additionalUserInfo: { providerId: "password" },
    ...overrides,
  } as never;
}

function audits(): Array<[string, Record<string, unknown>]> {
  return Object.entries(
    (fakeDb.store["loginAudit"] ?? {}) as Record<string, Record<string, unknown>>
  );
}

describe("auditLogin", () => {
  beforeEach(() => {
    resetFakeState();
  });

  it("writes one loginAudit row for a successful sign-in", async () => {
    await auditLogin.run(eventFor());

    const rows = audits();
    expect(rows).toHaveLength(1);
    const [key, row] = rows[0];
    expect(row).toMatchObject({
      id: key,
      action: "sign_in",
      uid: "u1",
      email: "user@example.com",
      provider: "password",
      ip: "127.0.0.1",
      userAgent: "TestAgent/1.0",
    });
    expect(typeof row.createdAt).toBe("number");
  });

  it("trims and caps oversized fields and stores null for missing or blank ones", async () => {
    await auditLogin.run(
      eventFor({
        ipAddress: `  ${"1".repeat(80)}  `,
        userAgent: `  ${"a".repeat(600)}  `,
      })
    );
    expect(audits()[0][1]).toMatchObject({
      ip: "1".repeat(64),
      userAgent: "a".repeat(512),
    });

    resetFakeState();
    await auditLogin.run(
      eventFor({
        data: { uid: "u2" },
        ipAddress: "   ",
        userAgent: "",
        additionalUserInfo: undefined,
        credential: undefined,
      })
    );
    expect(audits()[0][1]).toMatchObject({
      email: null,
      provider: null,
      ip: null,
      userAgent: null,
    });
  });

  it("falls back to credential.signInMethod when additionalUserInfo is absent", async () => {
    await auditLogin.run(
      eventFor({
        additionalUserInfo: undefined,
        credential: { signInMethod: "google.com" },
      })
    );
    expect(audits()[0][1]).toMatchObject({ provider: "google.com" });
  });

  it("fails open when the loginAudit write throws", async () => {
    const originalRef = fakeDb.ref.bind(fakeDb);
    const refSpy = vi.spyOn(fakeDb, "ref").mockImplementation((path: string) => {
      if (path.startsWith("loginAudit")) {
        throw new Error("db down");
      }
      return originalRef(path);
    });

    try {
      await expect(auditLogin.run(eventFor())).resolves.toBeUndefined();
    } finally {
      refSpy.mockRestore();
    }

    expect(audits()).toHaveLength(0);
  });

  it("skips writing when the uid is missing or blank", async () => {
    await auditLogin.run(eventFor({ data: { email: "user@example.com" } }));
    await auditLogin.run(eventFor({ data: { uid: "  ", email: "user@example.com" } }));
    expect(audits()).toHaveLength(0);
  });
});
