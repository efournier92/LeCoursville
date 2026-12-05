#!/usr/bin/env node
/**
 * Add `roles/user` to existing production accounts before the role-gated rules
 * deploy. Dry run by default. Writes only with --confirm and snapshots current
 * roles first. This script only adds roles. It never removes one.
 *
 * Usage:
 *   node scripts/prod/backfill-roles.mjs --project lecoursville
 *     [--missing] [--uids <file>] [--confirm]
 *
 * --missing targets every non-disabled account whose users/<uid>/roles/user is
 * not true. --uids targets an explicit list (JSON array or one uid per line).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  REPO_ROOT,
  banner,
  loadAdmin,
  normalizeProject,
  printHelp,
  usageError,
  utcStamp,
} from './lib.mjs';

const HELP = `
Usage: node scripts/prod/backfill-roles.mjs --project <prod|dev> [options]

Options:
  --project <name>   prod, production, lecoursville, dev, or lecoursville-dev
  --missing          target every non-disabled account missing roles/user
  --uids <file>      target an explicit uid list (JSON array or one per line)
  --confirm          write roles/user=true after snapshotting current roles
  --help             show this help

Without --confirm this is a dry run that prints the target list and exits 0.
This script only adds roles/user. It never removes a role.
`;

const TAG = '[prod-backfill-roles]';

function parseArgs(argv) {
  const opts = { project: null, missing: false, uidsFile: null, confirm: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--project') {
      opts.project = argv[++i];
      if (!opts.project) usageError('--project needs a value', HELP);
    } else if (arg === '--missing') {
      opts.missing = true;
    } else if (arg === '--uids') {
      opts.uidsFile = argv[++i];
      if (!opts.uidsFile) usageError('--uids needs a value', HELP);
    } else if (arg === '--confirm') {
      opts.confirm = true;
    } else {
      usageError(`unknown argument: ${arg}`, HELP);
    }
  }
  if (!opts.project) usageError('--project is required', HELP);
  try {
    opts.project = normalizeProject(opts.project);
  } catch (err) {
    usageError(err.message, HELP);
  }
  if (opts.missing && opts.uidsFile) usageError('use either --missing or --uids, not both', HELP);
  return opts;
}

function parseUidFile(path) {
  const raw = readFileSync(path, 'utf8').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    // fall through to line mode
  }
  return raw
    .split(/\s+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function listAuthUsers(admin, max = 10000) {
  const users = [];
  let pageToken;
  do {
    const page = await admin.auth().listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken && users.length < max);
  return users;
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const project = opts.project;
  const admin = loadAdmin(project);

  banner({
    title: 'Backfill roles/user',
    mode: opts.confirm ? 'WRITE' : 'DRY-RUN',
    project: `${project.key} (${project.id})`,
    extra: ['Only adds roles/user=true. Never removes a role.'],
  });

  try {
    const db = admin.database();
    const [authUsers, rolesSnap] = await Promise.all([
      listAuthUsers(admin),
      db.ref('users').get(),
    ]);
    const users = rolesSnap.val() ?? {};
    const byUid = new Map(authUsers.map((user) => [user.uid, user]));

    const explicit = opts.uidsFile ? parseUidFile(opts.uidsFile) : null;
    const targets = [];

    for (const [uid, user] of byUid) {
      const record = user ?? {};
      const roles = users[uid]?.roles ?? {};
      const hasUser = roles.user === true;
      if (hasUser) continue;
      if (explicit) {
        if (!explicit.includes(uid)) continue;
      } else if (!opts.missing) {
        // Default listing mode mirrors --missing but does not write.
      }
      if (!explicit && record.disabled === true) continue;
      targets.push({
        uid,
        email: record.email ?? '(no email)',
        disabled: record.disabled === true,
        hasRecord: Boolean(users[uid]),
        roles,
      });
    }

    if (explicit) {
      const stale = explicit.filter((uid) => !byUid.has(uid));
      for (const uid of stale) {
        targets.push({ uid, email: '(not in auth)', disabled: false, hasRecord: Boolean(users[uid]), roles: users[uid]?.roles ?? {}, stale: true });
      }
    }

    if (!targets.length) {
      console.log(`${TAG} every auth user already has roles/user=true`);
      return;
    }

    console.log(`${TAG} ${targets.length} account(s) need roles/user=true:`);
    for (const target of targets) {
      const flags = [
        target.disabled ? 'disabled' : null,
        target.hasRecord ? null : 'no users record',
        target.stale ? 'not in auth' : null,
      ].filter(Boolean);
      console.log(`  ${target.email} (${target.uid})${flags.length ? ` [${flags.join(', ')}]` : ''}`);
    }

    if (!opts.confirm) {
      console.log('');
      console.log(`${TAG} dry run: no writes performed.`);
      console.log(`${TAG} pass --confirm (and --missing or --uids <file>) to apply.`);
      return;
    }

    const backupDir = join(REPO_ROOT, 'prod-backups');
    const backupPath = join(backupDir, `roles-before-backfill-${utcStamp()}.json`);
    mkdirSync(backupDir, { recursive: true });
    const snapshot = Object.fromEntries(
      Object.entries(users).map(([uid, value]) => [uid, { roles: value?.roles ?? null }]),
    );
    writeFileSync(backupPath, `${JSON.stringify({ users: snapshot }, null, 2)}\n`);
    console.log(`${TAG} snapshot written to ${backupPath}`);

    let written = 0;
    for (const target of targets) {
      if (target.stale) continue;
      await db.ref(`users/${target.uid}/roles/user`).set(true);
      written += 1;
      console.log(`${TAG} set users/${target.uid}/roles/user = true`);
    }
    console.log(`${TAG} applied ${written} change(s)`);
  } finally {
    await admin.getApp().delete();
  }
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(1);
});
