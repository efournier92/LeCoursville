import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import {
  MIN_RECAPTCHA_SCORE,
  SIGNUP_IP_MAX,
  guardSignup,
} from "./signup-guard";
import { hashKey } from "./helpers";
import { fakeDb, resetFakeState } from "./test-support";

const IP = "203.0.113.5";
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";

function eventFor(
  overrides: {
    ipAddress?: string;
    userAgent?: string;
    additionalUserInfo?: Record<string, unknown>;
  } = {}
) {
  return {
    data: { uid: "u1", email: "a@example.com" },
    ipAddress: overrides.ipAddress ?? IP,
    userAgent: overrides.userAgent ?? BROWSER_UA,
    additionalUserInfo: overrides.additionalUserInfo,
  } as never;
}

function rateLimitKey(ip = IP): string {
  return `rateLimits/signupIp/${hashKey(ip)}`;
}

describe("guardSignup", () => {
  beforeEach(() => {
    resetFakeState();
  });

  it("allows a normal browser and records the hashed-IP counter", async () => {
    await expect(guardSignup.run(eventFor())).resolves.toBeUndefined();
    expect(fakeDb.read(rateLimitKey())).toMatchObject({ count: 1 });
  });

  it("rejects a blank user agent without touching the limiter", async () => {
    await expect(
      guardSignup.run(eventFor({ userAgent: "   " }))
    ).rejects.toMatchObject({ code: "permission-denied" });
    expect(fakeDb.read(rateLimitKey())).toBeNull();
  });

  it("rejects headless Chrome and python-requests without touching the limiter", async () => {
    await expect(
      guardSignup.run(eventFor({ userAgent: "Mozilla/5.0 HeadlessChrome/120.0" }))
    ).rejects.toMatchObject({ code: "permission-denied" });
    await expect(
      guardSignup.run(eventFor({ userAgent: "python-requests/2.31.0" }))
    ).rejects.toMatchObject({ code: "permission-denied" });
    expect(fakeDb.read(rateLimitKey())).toBeNull();
  });

  it("allows the Auth emulator placeholder only while emulating", async () => {
    const previous = process.env.FUNCTIONS_EMULATOR;
    const placeholder = "NotYetSupportedInFirebaseAuthEmulator";
    try {
      delete process.env.FUNCTIONS_EMULATOR;
      await expect(
        guardSignup.run(eventFor({ userAgent: placeholder }))
      ).rejects.toMatchObject({ code: "permission-denied" });

      process.env.FUNCTIONS_EMULATOR = "true";
      await expect(
        guardSignup.run(eventFor({ userAgent: placeholder }))
      ).resolves.toBeUndefined();
    } finally {
      if (previous === undefined) {
        delete process.env.FUNCTIONS_EMULATOR;
      } else {
        process.env.FUNCTIONS_EMULATOR = previous;
      }
    }
  });

  it("rejects signups over the per-IP limit and leaves the counter intact", async () => {
    const seeded = { count: SIGNUP_IP_MAX, windowStart: Date.now(), previous: 0 };
    await fakeDb.ref(rateLimitKey()).set(seeded);

    await expect(guardSignup.run(eventFor())).rejects.toMatchObject({
      code: "resource-exhausted",
    });
    expect(fakeDb.read(rateLimitKey())).toEqual(seeded);
  });

  it("rejects a low reCAPTCHA score and allows a high one", async () => {
    await expect(
      guardSignup.run(
        eventFor({
          additionalUserInfo: {
            isNewUser: true,
            recaptchaScore: MIN_RECAPTCHA_SCORE - 0.1,
          },
        })
      )
    ).rejects.toMatchObject({ code: "permission-denied" });

    await expect(
      guardSignup.run(
        eventFor({
          additionalUserInfo: { isNewUser: true, recaptchaScore: 0.9 },
        })
      )
    ).resolves.toBeUndefined();
  });

  it("fails open when the limiter database is unavailable", async () => {
    const originalRef = fakeDb.ref.bind(fakeDb);
    const refSpy = vi.spyOn(fakeDb, "ref").mockImplementation((path: string) => {
      if (path.startsWith("rateLimits/")) {
        throw new Error("db down");
      }
      return originalRef(path);
    });

    try {
      await expect(guardSignup.run(eventFor())).resolves.toBeUndefined();
    } finally {
      refSpy.mockRestore();
    }
  });
});
