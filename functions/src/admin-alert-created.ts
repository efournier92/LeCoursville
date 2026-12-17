import { getDatabase } from "firebase-admin/database";
import { onValueCreated } from "firebase-functions/v2/database";
import { ALERTS_FROM, RESEND_API_KEY, REGION, appBaseUrl, isDevApp } from "./config";
import { isDryRun, escapeHtml, normalizeRecipients, sendEmail } from "./helpers";

const DEV_BANNER_TEXT = "Environment: Development. This link opens the dev app.";

function devBannerHtml(): string {
  return isDevApp()
    ? `<tr><td style="background:#fef3c7;padding:10px 28px;color:#92400e;font-size:13px;font-weight:600;">${DEV_BANNER_TEXT}</td></tr>`
    : "";
}

// Collapse control characters and newlines so attacker-supplied values cannot
// forge extra lines in the plain-text alert mail.
function oneLine(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim();
}

function singleLine(value: unknown, fallback = "Not provided"): string {
  const raw = oneLine(value);
  return escapeHtml(raw || fallback);
}

function multiline(value: unknown, fallback = "Not provided"): string {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return escapeHtml(fallback);
  }
  // Escape first, then turn real line breaks into <br> so a message keeps its
  // paragraphs without letting raw markup through.
  return escapeHtml(raw).replace(/\r\n|\r|\n/g, "<br>");
}

interface RecoveryEmail {
  subject: string;
  text: string;
  html: string;
  link: string;
}

function buildRecoveryEmail(alert: AlertRecord): RecoveryEmail {
  const data = alert.data ?? {};
  const adminUrl = `${appBaseUrl()}/admin/support`;
  const rows: Array<[string, string]> = [
    ["Name", singleLine(data.name)],
    ["Email", singleLine(data.email)],
    ["Alternate Contact", singleLine(data.alternateContact)],
    ["Message", multiline(data.message)],
    [
      "Request ID",
      `<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${singleLine(data.requestId)}</span>`,
    ],
  ];
  const rowHtml = rows
    .map(
      ([label, value]) =>
        `<tr>` +
        `<td style="width:140px;padding:12px 16px 12px 0;border-top:1px solid #e5e9e6;vertical-align:top;color:#5b6672;font-size:13px;line-height:1.5;">${escapeHtml(label)}</td>` +
        `<td style="padding:12px 0;border-top:1px solid #e5e9e6;vertical-align:top;color:#232A32;font-size:14px;line-height:1.5;">${value}</td>` +
        `</tr>`
    )
    .join("");

  const html =
    `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6f4;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f4;padding:24px 12px;"><tr><td align="center">` +
    `<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #e2e7e2;border-radius:10px;overflow:hidden;">` +
    `<tr><td style="background:#27744A;padding:20px 28px;"><span style="color:#ffffff;font-size:16px;font-weight:700;letter-spacing:0.02em;">LeCoursville</span></td></tr>` +
    `${devBannerHtml()}` +
    `<tr><td style="padding:28px 28px 4px;">` +
    `<h1 style="margin:0;font-size:22px;line-height:1.3;color:#232A32;">Account Recovery Request</h1>` +
    `<p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#5b6672;">A visitor asked for help recovering access to their account.</p>` +
    `</td></tr>` +
    `<tr><td style="padding:16px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rowHtml}</table></td></tr>` +
    `<tr><td style="padding:20px 28px 32px;">` +
    `<a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#27744A;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 22px;border-radius:6px;">Open Admin Support</a>` +
    `</td></tr>` +
    `</table></td></tr></table></body></html>`;

  const text = [
    "Account Recovery Request",
    ...(isDevApp() ? [DEV_BANNER_TEXT] : []),
    "",
    `Name: ${oneLine(data.name)}`,
    `Email: ${oneLine(data.email)}`,
    `Alternate Contact: ${oneLine(data.alternateContact) || "Not provided"}`,
    `Message: ${oneLine(data.message) || "Not provided"}`,
    `Request ID: ${oneLine(data.requestId)}`,
    "",
    `Open Admin Support: ${adminUrl}`,
  ].join("\n");

  return {
    subject: "[LeCoursville] New Account Recovery Request",
    text,
    html,
    link: adminUrl,
  };
}

function buildAccountCreatedEmail(alert: AlertRecord): RecoveryEmail {
  const data = alert.data ?? {};
  const uid = String(data.uid ?? "").trim();
  const supportUrl = `${appBaseUrl()}/admin/support`;
  const link = `${supportUrl}${uid ? `?account=${encodeURIComponent(uid)}` : ""}`;
  const rows: Array<[string, string]> = [
    ["Name", singleLine(data.name)],
    ["Email", singleLine(data.email)],
    ["Status", singleLine("Pending approval — no member access yet", "Pending approval")],
  ];
  const rowHtml = rows
    .map(
      ([label, value]) =>
        `<tr>` +
        `<td style="width:120px;padding:12px 16px 12px 0;border-top:1px solid #e5e9e6;vertical-align:top;color:#5b6672;font-size:13px;line-height:1.5;">${escapeHtml(label)}</td>` +
        `<td style="padding:12px 0;border-top:1px solid #e5e9e6;vertical-align:top;color:#232A32;font-size:14px;line-height:1.5;">${value}</td>` +
        `</tr>`
    )
    .join("");

  const html =
    `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>` +
    `<body style="margin:0;padding:0;background:#f4f6f4;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f4;padding:24px 12px;"><tr><td align="center">` +
    `<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #e2e7e2;border-radius:10px;overflow:hidden;">` +
    `<tr><td style="background:#27744A;padding:20px 28px;"><span style="color:#ffffff;font-size:16px;font-weight:700;letter-spacing:0.02em;">LeCoursville</span></td></tr>` +
    `${devBannerHtml()}` +
    `<tr><td style="padding:28px 28px 4px;">` +
    `<h1 style="margin:0;font-size:22px;line-height:1.3;color:#232A32;">New Account Awaiting Approval</h1>` +
    `<p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#5b6672;">Approve or deny it from your phone — tap the button, then confirm.</p>` +
    `</td></tr>` +
    `<tr><td style="padding:16px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rowHtml}</table></td></tr>` +
    `<tr><td style="padding:20px 28px 8px;">` +
    `<a href="${escapeHtml(link)}" style="display:block;background:#27744A;color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:14px 24px;border-radius:6px;text-align:center;">Review Account</a>` +
    `</td></tr>` +
    `<tr><td style="padding:0 28px 32px;">` +
    `<a href="${escapeHtml(supportUrl)}" style="display:block;color:#27744A;text-decoration:none;font-size:14px;font-weight:600;padding:12px 0;text-align:center;">Open Support Queue</a>` +
    `</td></tr>` +
    `</table></td></tr></table></body></html>`;

  const text = [
    "New Account Awaiting Approval",
    ...(isDevApp() ? [DEV_BANNER_TEXT] : []),
    "",
    `Name: ${oneLine(data.name) || "Not provided"}`,
    `Email: ${oneLine(data.email)}`,
    `Status: Pending approval — no member access yet`,
    "",
    `Approve or deny it from your phone — tap the button, then confirm.`,
    `Review account: ${link}`,
    `Support queue: ${supportUrl}`,
  ].join("\n");

  return {
    subject: "[LeCoursville] New Account Created",
    text,
    html,
    link,
  };
}

interface AlertRecord {
  type?: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  emailStatus?: string;
  // Per-recipient progress, so a retry after a mid-loop failure resumes
  // instead of re-sending to recipients already notified (C-22/C-56).
  sentTo?: string[];
}

export const onAdminAlertCreated = onValueCreated(
  {
    region: REGION,
    ref: "/adminAlerts/{alertId}",
    secrets: [RESEND_API_KEY],
    // A dropped alert is lost forever unless Eventarc retries the delivery.
    retry: true,
  },
  async (event) => {
    const alert = event.data.val() as AlertRecord | null;
    const alertId = event.params.alertId;
    const db = getDatabase();
    const alertRef = db.ref(`adminAlerts/${alertId}`);

    if (!alert) {
      return;
    }
    // Only terminal states are skipped: a retried delivery leaves "failed"
    // behind, so it must be allowed to run again.
    if (
      alert.emailStatus === "sent" ||
      alert.emailStatus === "stubbed" ||
      alert.emailStatus === "skipped"
    ) {
      return;
    }

    try {
      const recipientsSnap = await db.ref("config/adminAlertRecipients").get();
      let emails = normalizeRecipients(recipientsSnap.val());

      if (emails.length === 0) {
        await alertRef.update({
          emailStatus: "skipped",
          recipientCount: 0,
          emailError: "No alert recipients configured.",
        });
        return;
      }

      emails = emails.slice(0, 50);

      const title = alert?.title ?? "LeCoursville alert";
      const body = alert?.body ?? "";
      const data = alert?.data ?? {};
      let subject: string;
      let text: string;
      let html: string;
      let link: string | null = null;
      if (alert.type === "recovery_request") {
        // Recovery mail gets a purpose-built layout whose button lands on the
        // admin support queue; every other type keeps the generic rendering.
        const recovery = buildRecoveryEmail(alert);
        subject = recovery.subject;
        text = recovery.text;
        html = recovery.html;
        link = recovery.link;
      } else if (alert.type === "account_created") {
        // New-account mail deep-links to the pending account's approval modal.
        const account = buildAccountCreatedEmail(alert);
        subject = account.subject;
        text = account.text;
        html = account.html;
        link = account.link;
      } else {
        subject = `[LeCoursville] ${oneLine(title)}`;
        const details = Object.entries(data)
          .map(([key, value]) => `${key}: ${oneLine(value)}`)
          .join("\n");
        text = `${oneLine(title)}\n\n${oneLine(body)}${details ? `\n\n${details}` : ""}`;
        html =
          `<p><strong>${escapeHtml(title)}</strong></p>` +
          `<p>${escapeHtml(body)}</p>` +
          Object.entries(data)
            .map(
              ([key, value]) =>
                `<p>${escapeHtml(key)}: ${escapeHtml(value)}</p>`
            )
            .join("");
      }

      if (isDevApp()) {
        subject = `[DEV] ${subject}`;
      }

      const sentTo = Array.isArray(alert.sentTo) ? [...alert.sentTo] : [];
      for (const to of emails) {
        if (sentTo.includes(to)) {
          continue;
        }
        await sendEmail({
          to,
          from: ALERTS_FROM,
          subject,
          text,
          html,
          link,
          kind: "admin_alert",
        });
        // Persist progress after each send so a redelivery resumes here.
        sentTo.push(to);
        await alertRef.update({ sentTo });
      }

      await alertRef.update({
        emailStatus: isDryRun() ? "stubbed" : "sent",
        recipientCount: emails.length,
        emailError: null,
      });
    } catch (err) {
      // Record the durable dead-letter state, then rethrow so Eventarc retries
      // the delivery instead of treating the failure as success.
      await alertRef.update({
        emailStatus: "failed",
        emailError: (err as Error).message,
      });
      throw err;
    }
  }
);
