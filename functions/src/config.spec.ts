import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appBaseUrl, isDevApp, isDevProject } from "./config";

const ENV_KEYS = [
  "FUNCTIONS_EMULATOR",
  "APP_BASE_URL",
  "GCLOUD_PROJECT",
  "FIREBASE_CONFIG",
] as const;

const PROD_URL = "https://lecoursville.com";
const DEV_URL = "https://lecoursville-dev.web.app";

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved[key];
    }
  }
});

describe("isDevProject", () => {
  it("detects the dev project from GCLOUD_PROJECT", () => {
    process.env.GCLOUD_PROJECT = "lecoursville-dev";
    expect(isDevProject()).toBe(true);
  });

  it("treats any other project as prod", () => {
    process.env.GCLOUD_PROJECT = "lecoursville";
    expect(isDevProject()).toBe(false);
  });
});

describe("appBaseUrl", () => {
  it("uses localhost in the emulator", () => {
    process.env.FUNCTIONS_EMULATOR = "true";
    process.env.GCLOUD_PROJECT = "lecoursville-dev";
    process.env.APP_BASE_URL = DEV_URL;
    expect(appBaseUrl()).toBe("http://localhost:5000");
    expect(isDevApp()).toBe(false);
  });

  it("accepts the prod override in the prod project", () => {
    process.env.GCLOUD_PROJECT = "lecoursville";
    process.env.APP_BASE_URL = `${PROD_URL}/`;
    expect(appBaseUrl()).toBe(PROD_URL);
    expect(isDevApp()).toBe(false);
  });

  it("accepts the dev override in the dev project", () => {
    process.env.GCLOUD_PROJECT = "lecoursville-dev";
    process.env.APP_BASE_URL = DEV_URL;
    expect(appBaseUrl()).toBe(DEV_URL);
    expect(isDevApp()).toBe(true);
  });

  it("throws when a prod project uses the dev override", () => {
    process.env.GCLOUD_PROJECT = "lecoursville";
    process.env.APP_BASE_URL = DEV_URL;
    expect(() => appBaseUrl()).toThrow(/APP_BASE_URL/);
  });

  it("throws when a dev project uses the prod override", () => {
    process.env.GCLOUD_PROJECT = "lecoursville-dev";
    process.env.APP_BASE_URL = PROD_URL;
    expect(() => appBaseUrl()).toThrow(/APP_BASE_URL/);
  });

  it("infers the prod origin without an override", () => {
    process.env.GCLOUD_PROJECT = "lecoursville";
    expect(appBaseUrl()).toBe(PROD_URL);
  });

  it("infers the dev origin without an override", () => {
    process.env.GCLOUD_PROJECT = "lecoursville-dev";
    expect(appBaseUrl()).toBe(DEV_URL);
  });
});
