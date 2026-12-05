#!/usr/bin/env node
/**
 * Seed production feature flags. Dry run by default. Writes only after
 * --confirm and always snapshots the current values first.
 *
 * Usage: node scripts/prod/seed-features.mjs --project lecoursville
 *          [--file scripts/prod/prod-features.json] [--confirm]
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
Usage: node scripts/prod/seed-features.mjs --project <prod|dev> [options]

Options:
  --project <name>   prod, production, lecoursville, dev, or lecoursville-dev
  --file <path>      desired feature JSON (default scripts/prod/prod-features.json)
  --confirm          write the changes after snapshotting current values
  --help             show this help

Without --confirm this is a dry run that prints intended writes and exits 0.
`;

const TAG = '[prod-seed-features]';
const DEFAULT_FILE = join(REPO_ROOT, 'scripts/prod/prod-features.json');

function parseArgs(argv) {
  const opts = { project: null, file: DEFAULT_FILE, confirm: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--project') {
      opts.project = argv[++i];
      if (!opts.project) usageError('--project needs a value', HELP);
    } else if (arg === '--file') {
      opts.file = argv[++i];
      if (!opts.file) usageError('--file needs a value', HELP);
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
  return opts;
}

function loadDesired(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const flags = {};
  const routes = {};

  // A seed file is flat booleans. A features-before-seed snapshot nests the
  // RTDB values under features, so accept both shapes for rollback.
  if (raw.features && typeof raw.features === 'object') {
    for (const [id, value] of Object.entries(raw.features)) {
      if (typeof value?.enabled === 'boolean') flags[id] = value.enabled;
    }
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'features') continue;
    if (typeof value === 'boolean') flags[key] = value;
    else if (key === 'promotedRoute' || key === 'promotedRoutePending') routes[key] = value;
  }
  return { flags, routes };
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const project = opts.project;
  const desired = loadDesired(opts.file);

  banner({
    title: 'Seed production features',
    mode: opts.confirm ? 'WRITE' : 'DRY-RUN',
    project: `${project.key} (${project.id})`,
    extra: [`Desired file: ${opts.file}`],
  });

  const admin = loadAdmin(project);
  try {
    const db = admin.database();
    const [featuresSnap, promotedSnap, pendingSnap] = await Promise.all([
      db.ref('features').get(),
      db.ref('promotedRoute').get(),
      db.ref('promotedRoutePending').get(),
    ]);
    const current = featuresSnap.val() ?? {};
    const currentRoutes = {
      promotedRoute: promotedSnap.val() ?? null,
      promotedRoutePending: pendingSnap.val() ?? null,
    };

    const flagWrites = [];
    for (const [id, enabled] of Object.entries(desired.flags)) {
      const have = current[id]?.enabled === true;
      if (have !== enabled) flagWrites.push({ id, from: have, to: enabled });
    }
    const routeWrites = [];
    for (const [key, value] of Object.entries(desired.routes)) {
      if (currentRoutes[key] !== value) routeWrites.push({ key, from: currentRoutes[key], to: value });
    }

    if (!flagWrites.length && !routeWrites.length) {
      console.log(`${TAG} no changes needed`);
      return;
    }

    console.log(`${TAG} intended writes:`);
    for (const write of flagWrites) {
      console.log(`  features/${write.id}/enabled: ${write.from} -> ${write.to}`);
    }
    for (const write of routeWrites) {
      console.log(`  ${write.key}: ${JSON.stringify(write.from)} -> ${JSON.stringify(write.to)}`);
    }

    if (!opts.confirm) {
      console.log('');
      console.log(`${TAG} dry run: no writes performed. Pass --confirm to apply.`);
      return;
    }

    const backupDir = join(REPO_ROOT, 'prod-backups');
    const backupPath = join(backupDir, `features-before-seed-${utcStamp()}.json`);
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(
      backupPath,
      `${JSON.stringify(
        {
          features: current,
          ...currentRoutes,
        },
        null,
        2,
      )}\n`,
    );
    console.log(`${TAG} snapshot written to ${backupPath}`);

    const now = Date.now();
    for (const write of flagWrites) {
      await db.ref(`features/${write.id}`).update({ enabled: write.to, updatedAt: now });
    }
    for (const write of routeWrites) {
      await db.ref(write.key).set(write.to);
    }

    console.log(`${TAG} applied ${flagWrites.length + routeWrites.length} change(s)`);
  } finally {
    await admin.getApp().delete();
  }
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(1);
});
