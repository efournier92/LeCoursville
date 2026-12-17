import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

vi.mock("./helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./helpers")>();
  return { ...actual, sendEmail: vi.fn(actual.sendEmail) };
});

import { onAdminAlertCreated } from "./admin-alert-created";
import { sendEmail } from "./helpers";
import { fakeDb, resetFakeState } from "./test-support";

async function seedAlert(id: string, value: Record<string, unknown> = {}) {
  await fakeDb.ref(`adminAlerts/${id}`).set({
    title: "LeCoursville alert",
    body: "body",
    data: {},
    createdAt: 1,
    createdBy: "system",
    emailStatus: "pending",
    emailError: null,
    recipientCount: 0,
    ...value,
  });
}

function eventFor(id: string) {
  return {
    data: {
      val: () => fakeDb.read(`adminAlerts/${id}`),
    },
    params: { alertId: id },
  } as never;
}

describe("onAdminAlertCreated", () => {
  beforeEach(async () => {
    resetFakeState();
    vi.mocked(sendEmail).mockClear();
    await fakeDb.ref("config/adminAlertRecipients").set(["admin@example.com"]);
  });

  it("marks the alert stubbed and counts recipients under dry-run", async () => {
    await seedAlert("a1");

    await onAdminAlertCreated.run(eventFor("a1"));

    expect(fakeDb.read("adminAlerts/a1")).toMatchObject({
      emailStatus: "stubbed",
      recipientCount: 1,
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("records failed and rethrows so Eventarc retries the delivery", async () => {
    await seedAlert("a1");
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("resend down"));

    await expect(onAdminAlertCreated.run(eventFor("a1"))).rejects.toThrow(
      "resend down"
    );

    expect(fakeDb.read("adminAlerts/a1")).toMatchObject({
      emailStatus: "failed",
      emailError: "resend down",
    });
  });

  it("re-processes a previously failed alert on retry", async () => {
    await seedAlert("a1", { emailStatus: "failed", emailError: "prior" });

    await onAdminAlertCreated.run(eventFor("a1"));

    expect(fakeDb.read("adminAlerts/a1")).toMatchObject({ emailStatus: "stubbed" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("skips recipients already recorded as sent and completes the rest", async () => {
    await fakeDb
      .ref("config/adminAlertRecipients")
      .set(["a@example.com", "b@example.com"]);
    await seedAlert("a1", { emailStatus: "failed", sentTo: ["a@example.com"] });

    await onAdminAlertCreated.run(eventFor("a1"));

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendEmail).mock.calls[0][0]).toMatchObject({
      to: "b@example.com",
    });
    expect(fakeDb.read("adminAlerts/a1")).toMatchObject({
      emailStatus: "stubbed",
      sentTo: ["a@example.com", "b@example.com"],
    });
  });

  it("collapses newlines in alert values so the text cannot be forged", async () => {
    await seedAlert("a1", { data: { note: "ok\nInjected: admin-approved" } });

    await onAdminAlertCreated.run(eventFor("a1"));

    const raw = (fakeDb.store["outboundEmails"] ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    const mail = Object.values(raw)[0];
    expect(String(mail.text)).toContain("note: ok Injected: admin-approved");
    expect(String(mail.text)).not.toContain("ok\nInjected");
  });

  it("renders a recovery request as a styled table with an admin link", async () => {
    await seedAlert("recovery-1", {
      type: "recovery_request",
      title: "New account recovery request",
      body: "Ada Lovelace (ada@example.com) requested account recovery.",
      data: {
        requestId: "req-123",
        email: "ada@example.com",
        name: "Ada Lovelace",
        alternateContact: "555-0100",
        message: "Locked out after a move.\nPlease help.",
      },
    });

    await onAdminAlertCreated.run(eventFor("recovery-1"));

    const args = vi.mocked(sendEmail).mock.calls[0][0];
    expect(args.subject).toBe("[LeCoursville] New Account Recovery Request");
    expect(args.link).toContain("/admin/support");
    expect(args.html).toContain("<table");
    for (const [label, value] of [
      ["Name", "Ada Lovelace"],
      ["Email", "ada@example.com"],
      ["Alternate Contact", "555-0100"],
      ["Message", "Locked out after a move."],
      ["Request ID", "req-123"],
    ]) {
      expect(args.html).toContain(label);
      expect(args.html).toContain(value);
    }
    expect(args.html).toContain("/admin/support");
    expect(args.html).toContain("<br>");
    expect(args.html).not.toContain("requested account recovery.");
    expect(args.text).toContain("Name: Ada Lovelace");
    expect(args.text).toContain("Alternate Contact: 555-0100");
    expect(args.text).toContain("Request ID: req-123");
    expect(args.text).toContain("/admin/support");
    expect(args.text).not.toContain("requested account recovery.");
  });

  it("renders a new-account alert as a styled, mobile-friendly approval mail", async () => {
    await seedAlert("account-1", {
      type: "account_created",
      title: "New Account Created",
      body: "New Person created an account.",
      data: { uid: "uid-123", email: "new@example.com", name: "New Person" },
    });

    await onAdminAlertCreated.run(eventFor("account-1"));

    const args = vi.mocked(sendEmail).mock.calls[0][0];
    expect(args.subject).toBe("[LeCoursville] New Account Created");
    expect(args.link).toContain("/admin/support");
    expect(args.link).toContain("account=uid-123");
    expect(args.html).toContain("<table");
    expect(args.html).toContain("viewport");
    expect(args.html).toContain("New Person");
    expect(args.html).toContain("new@example.com");
    expect(args.html).toContain("Approve or deny it from your phone");
    expect(args.html).toContain("Review Account");
    expect(args.html).toContain("account=uid-123");
    expect(args.text).toContain("New Person");
    expect(args.text).toContain("new@example.com");
    expect(args.text).toContain("Review account: ");
    expect(args.text).toContain("/admin/support?account=uid-123");
    expect(args.text).toContain("Approve or deny");
  });

  it("keeps the generic body for non-recovery alerts", async () => {
    await seedAlert("a1", {
      type: "rate_limit_breach",
      title: "Recovery request global cap reached",
      body: "The global cap was reached.",
      data: { layer: "global" },
    });

    await onAdminAlertCreated.run(eventFor("a1"));

    const args = vi.mocked(sendEmail).mock.calls[0][0];
    expect(args.subject).toBe("[LeCoursville] Recovery request global cap reached");
    expect(args.html).toContain("<p>The global cap was reached.</p>");
    expect(args.html).not.toContain("<table");
    expect(args.text).toContain("The global cap was reached.");
  });

  it("skips an alert that already reached a terminal state", async () => {
    await seedAlert("a1", { emailStatus: "sent" });

    await onAdminAlertCreated.run(eventFor("a1"));

    expect(fakeDb.read("adminAlerts/a1")).toMatchObject({ emailStatus: "sent" });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("skips sending when no recipients are configured", async () => {
    await fakeDb.ref("config/adminAlertRecipients").set(null);
    await fakeDb
      .ref("users/super")
      .set({ email: "super@example.com", roles: { super: true } });
    await seedAlert("a1");

    await onAdminAlertCreated.run(eventFor("a1"));

    expect(sendEmail).not.toHaveBeenCalled();
    expect(fakeDb.read("adminAlerts/a1")).toMatchObject({
      emailStatus: "skipped",
      recipientCount: 0,
      emailError: "No alert recipients configured.",
    });
  });

  it("sends a configured list of two addresses and overrides the owner fallback", async () => {
    await fakeDb
      .ref("config/adminAlertRecipients")
      .set(["one@example.com", "two@example.com"]);
    await seedAlert("a1");

    await onAdminAlertCreated.run(eventFor("a1"));

    const raw = (fakeDb.store["outboundEmails"] ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    const tos = Object.values(raw)
      .map((mail) => mail.to)
      .sort();
    expect(tos).toEqual(["one@example.com", "two@example.com"]);
  });

  it("labels dev mail and links to the dev origin", async () => {
    const saved = {
      GCLOUD_PROJECT: process.env.GCLOUD_PROJECT,
      APP_BASE_URL: process.env.APP_BASE_URL,
    };
    process.env.GCLOUD_PROJECT = "lecoursville-dev";
    process.env.APP_BASE_URL = "https://lecoursville-dev.web.app";
    try {
      await seedAlert("account-dev", {
        type: "account_created",
        data: { uid: "uid-123", email: "new@example.com", name: "New Person" },
      });

      await onAdminAlertCreated.run(eventFor("account-dev"));

      const args = vi.mocked(sendEmail).mock.calls[0][0];
      expect(args.subject).toBe("[DEV] [LeCoursville] New Account Created");
      expect(args.link).toContain("https://lecoursville-dev.web.app");
      expect(args.html).toContain(
        "Environment: Development. This link opens the dev app."
      );
      expect(args.text).toContain(
        "Environment: Development. This link opens the dev app."
      );
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
