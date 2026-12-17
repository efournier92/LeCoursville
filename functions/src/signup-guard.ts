import { beforeUserCreated } from "firebase-functions/v2/identity";
import { HttpsError } from "firebase-functions/v2/https";
import { REGION } from "./config";
import { hashKey, rateLimit } from "./helpers";

export const SIGNUP_IP_MAX = 10;
export const SIGNUP_IP_WINDOW_MS = 60 * 60 * 1000;
export const MIN_RECAPTCHA_SCORE = 0.3;

const EMULATOR_USER_AGENT = "NotYetSupportedInFirebaseAuthEmulator";
const AUTOMATION_USER_AGENTS = [
  "headlesschrome",
  "puppeteer",
  "playwright",
  "cypress",
  "selenium",
  "webdriver",
  "phantomjs",
  "python-requests",
  "python-urllib",
  "curl/",
  "wget/",
  "scrapy",
  "node-fetch",
  "go-http-client",
  "okhttp",
  "java/",
  "httpclient",
  "libwww",
  "mechanize",
];

export const guardSignup = beforeUserCreated({ region: REGION }, async (event) => {
  const userAgent = (event.userAgent ?? "").trim();
  const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const blockedUserAgent = !userAgent
    ? true
    : userAgent === EMULATOR_USER_AGENT
      ? !isEmulator
      : AUTOMATION_USER_AGENTS.some((token) => userAgent.toLowerCase().includes(token));
  if (blockedUserAgent) {
    throw new HttpsError("permission-denied", "Sign-up was blocked.");
  }

  const ipAddress = (event.ipAddress ?? "").trim();
  if (ipAddress) {
    try {
      const allowed = await rateLimit(
        "signupIp",
        hashKey(ipAddress),
        SIGNUP_IP_MAX,
        SIGNUP_IP_WINDOW_MS
      );
      if (!allowed) {
        throw new HttpsError(
          "resource-exhausted",
          "Too many sign-up attempts. Try again later."
        );
      }
    } catch (err) {
      if (err instanceof HttpsError) {
        throw err;
      }
      // minimalist: RTDB outage fails open so legitimate signups are not blocked.
    }
  }

  const score = event.additionalUserInfo?.recaptchaScore;
  if (typeof score === "number" && score < MIN_RECAPTCHA_SCORE) {
    throw new HttpsError("permission-denied", "Sign-up was blocked.");
  }
});
