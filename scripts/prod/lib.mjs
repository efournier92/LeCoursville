#!/usr/bin/env node
/** Shared helpers for the production deploy safety tools. */

import { createRequire } from 'module';
import { execSync } from 'child_process';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { homedir } from 'os';
import { fileURLToPath } from 'url';
import { join } from 'path';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export const PROJECTS = {
  prod: {
    id: 'lecoursville',
    databaseURL: 'https://lecoursville.firebaseio.com',
  },
  dev: {
    id: 'lecoursville-dev',
    databaseURL: 'https://lecoursville-dev-default-rtdb.firebaseio.com',
  },
};

const PROJECT_ALIASES = {
  prod: 'prod',
  production: 'prod',
  lecoursville: 'prod',
  dev: 'dev',
  'lecoursville-dev': 'dev',
};

export class UsageError extends Error {}

export function normalizeProject(raw) {
  const key = PROJECT_ALIASES[raw];
  if (!key) {
    throw new UsageError(
      `--project ${raw} is not allowed; expected prod|production|lecoursville|dev|lecoursville-dev`,
    );
  }
  return { key, ...PROJECTS[key] };
}

export function printHelp(text) {
  console.log(text.trim());
  process.exit(0);
}

export function usageError(message, usageText) {
  console.error(`ERROR: ${message}`);
  if (usageText) console.error(usageText.trim());
  process.exit(2);
}

export function gitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export function utcStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

export function banner({ title, mode, project, extra = [] }) {
  console.log(`=== ${title} ===`);
  console.log(`Mode: ${mode}`);
  console.log(`Project: ${project}`);
  console.log(`Git SHA: ${gitSha()}`);
  console.log(`Timestamp: ${new Date().toISOString()}`);
  for (const line of extra) console.log(line);
  console.log('');
}

export function loadAdminModule() {
  const functionsRequire = createRequire(new URL('../../functions/package.json', import.meta.url));
  return functionsRequire('firebase-admin');
}

/**
 * Initializes the default Admin app and returns a namespaced-style facade over
 * the modular firebase-admin v14 API. The prod scripts were written against the
 * old namespaced API (`admin.database()`, `admin.auth()`, `admin.storage()`),
 * which v14 removed from the root export.
 */
export function loadAdmin(project) {
  const functionsRequire = createRequire(new URL('../../functions/package.json', import.meta.url));
  const app = functionsRequire('firebase-admin/app');
  // Default app: the scripts call default-app accessors and then `getApp().delete()`.
  app.initializeApp({
    projectId: project.id,
    databaseURL: project.databaseURL,
  });
  return {
    database: () => functionsRequire('firebase-admin/database').getDatabase(),
    auth: () => functionsRequire('firebase-admin/auth').getAuth(),
    storage: () => functionsRequire('firebase-admin/storage').getStorage(),
    getApp: () => app.getApp(),
  };
}

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function fileBytes(path) {
  return readFileSync(path).length;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/** Reads the same configstore file the Firebase CLI writes, without printing it. */
export function readFirebaseToken() {
  const path = join(homedir(), '.config', 'configstore', 'firebase-tools.json');
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { ok: false, reason: `cannot read ${path}` };
  }
  const token = parsed?.tokens?.access_token;
  if (!token) return { ok: false, reason: 'missing tokens.access_token' };
  const expiresAt = parsed?.tokens?.expires_at;
  if (typeof expiresAt === 'number' && expiresAt <= Date.now()) {
    return { ok: false, reason: 'tokens.access_token is expired' };
  }
  return { ok: true, token };
}

export async function fetchLiveDatabaseRules(project) {
  const auth = readFirebaseToken();
  if (!auth.ok) return { ok: false, reason: auth.reason };

  const url = `${project.databaseURL}/.settings/rules.json?access_token=${encodeURIComponent(auth.token)}`;
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const text = await res.text();
    return { ok: true, rules: JSON.parse(text) };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/**
 * Reads the ruleset currently released for Firebase Storage via the Firebase
 * Rules API. Unlike database rules, storage rules have no RTDB REST shortcut,
 * so this walks the project releases to find the `firebase.storage/<bucket>`
 * release, then fetches its ruleset source.
 */
export async function fetchLiveStorageRules(project) {
  const auth = readFirebaseToken();
  if (!auth.ok) return { ok: false, reason: auth.reason };

  const headers = { authorization: `Bearer ${auth.token}`, accept: 'application/json' };
  const base = `https://firebaserules.googleapis.com/v1/projects/${project.id}`;
  try {
    let release = null;
    let pageToken = '';
    do {
      const url = `${base}/releases?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const res = await fetch(url, { headers });
      if (!res.ok) return { ok: false, reason: `releases HTTP ${res.status}` };
      const body = await res.json();
      release = (body.releases ?? []).find((entry) => /\/firebase\.storage\//.test(entry.name));
      pageToken = body.nextPageToken ?? '';
    } while (!release && pageToken);

    if (!release) return { ok: false, reason: 'no firebase.storage release found' };

    const res = await fetch(`https://firebaserules.googleapis.com/v1/${release.rulesetName}`, { headers });
    if (!res.ok) return { ok: false, reason: `ruleset HTTP ${res.status}` };
    const ruleset = await res.json();
    const files = (ruleset.source?.files ?? []).map((file) => ({
      name: file.name,
      content: file.content,
    }));
    return { ok: true, release: release.name, ruleset: release.rulesetName, files };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/**
 * Lists Firebase Hosting sites and their releases via the Hosting REST API.
 * The firebase-tools version in use no longer ships `hosting:releases:list`, so
 * this reads the API directly with the CLI token.
 */
export async function fetchLiveHostingReleases(project) {
  const auth = readFirebaseToken();
  if (!auth.ok) return { ok: false, reason: auth.reason };

  const headers = { authorization: `Bearer ${auth.token}`, accept: 'application/json' };
  try {
    const sitesRes = await fetch(
      `https://firebasehosting.googleapis.com/v1beta1/projects/${project.id}/sites?pageSize=100`,
      { headers },
    );
    if (!sitesRes.ok) return { ok: false, reason: `sites HTTP ${sitesRes.status}` };
    const sitesBody = await sitesRes.json();
    const sites = [];
    for (const site of sitesBody.sites ?? []) {
      const siteId = site.name.split('/').pop();
      const relRes = await fetch(
        `https://firebasehosting.googleapis.com/v1beta1/sites/${siteId}/releases?pageSize=100`,
        { headers },
      );
      if (!relRes.ok) {
        sites.push({ site: siteId, name: site.name, defaultUrl: site.defaultUrl ?? null, error: `releases HTTP ${relRes.status}` });
        continue;
      }
      const relBody = await relRes.json();
      sites.push({
        site: siteId,
        name: site.name,
        defaultUrl: site.defaultUrl ?? null,
        releases: relBody.releases ?? [],
      });
    }
    return { ok: true, sites };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}
