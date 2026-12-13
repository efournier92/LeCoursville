#!/usr/bin/env node
/**
 * Publish every existing media record so the trigger can mirror it into the
 * world-readable publishedMedia index.
 *
 * Dry run by default. `--apply` writes `published: true` to every media record
 * whose `published` is null or undefined; records that already have the field
 * are left untouched, so re-running is safe.
 *
 * Usage:
 *   node scripts/migrations/publish-existing-media.mjs --project <id> [--apply]
 */

import { createRequire } from 'module';
import { pathToFileURL } from 'url';

export const TAG = '[publish-existing-media]';
export const MEDIA_NODE = 'media';
export const PROJECT_ENVIRONMENTS = {
  'lecoursville-dev': 'development',
  lecoursville: 'production',
};
// Prod predates the `-default-rtdb` URL scheme and keeps the legacy host.
const PROJECT_DATABASE_URLS = {
  'lecoursville-dev': 'https://lecoursville-dev-default-rtdb.firebaseio.com',
  lecoursville: 'https://lecoursville.firebaseio.com',
};

export function usage(message) {
  throw new Error(
    `${message}\n\nUsage: node scripts/migrations/publish-existing-media.mjs --project <id> [--apply]`,
  );
}

export function parseArgs(argv) {
  const opts = { project: null, apply: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--project') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) usage('--project needs a project id');
      opts.project = value;
      i += 1;
    } else if (arg === '--apply') {
      opts.apply = true;
    } else {
      usage(`unknown argument: ${arg}`);
    }
  }

  if (!opts.project) usage('--project <id> is required');
  if (!PROJECT_ENVIRONMENTS[opts.project]) {
    usage(
      `--project ${opts.project} is not allowed; expected one of ${Object.keys(PROJECT_ENVIRONMENTS).join(', ')}`,
    );
  }
  return opts;
}

/** Ids of media records that still lack a `published` flag. */
export function unpublishedIds(media) {
  if (!media || typeof media !== 'object') return [];
  return Object.entries(media)
    .filter(([, record]) => record && typeof record === 'object'
      && (record.published === null || record.published === undefined))
    .map(([id]) => id);
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const opts = parseArgs(argv);
  const environment = PROJECT_ENVIRONMENTS[opts.project];

  let admin = deps.admin;
  let getDatabase = deps.getDatabase;
  if (!admin || !getDatabase) {
    const functionsRequire = createRequire(new URL('../../functions/package.json', import.meta.url));
    admin = admin ?? functionsRequire('firebase-admin');
    getDatabase = getDatabase ?? functionsRequire('firebase-admin/database').getDatabase;
  }
  admin.initializeApp({
    projectId: opts.project,
    databaseURL: PROJECT_DATABASE_URLS[opts.project],
  });

  console.log(`${TAG} timestamp: ${new Date().toISOString()}`);
  console.log(`${TAG} project: ${opts.project}`);
  console.log(`${TAG} environment: ${environment}`);
  console.log(`${TAG} mode: ${opts.apply ? 'apply' : 'dry-run'}`);

  try {
    const db = getDatabase();
    const media = (await db.ref(MEDIA_NODE).get()).val();
    const records = media && typeof media === 'object' ? Object.keys(media).length : 0;
    const ids = unpublishedIds(media);
    console.log(`${TAG} records=${records} toPublish=${ids.length}`);

    if (!opts.apply) {
      console.log(`${TAG} dry run: no database writes; pass --apply to set published=true on ${ids.length} records`);
      return { records, published: 0, pending: ids.length };
    }

    if (ids.length === 0) {
      console.log(`${TAG} nothing to publish`);
      return { records, published: 0, pending: 0 };
    }

    const updates = {};
    for (const id of ids) {
      updates[`${MEDIA_NODE}/${id}/published`] = true;
    }
    await db.ref().update(updates);

    const remaining = unpublishedIds((await db.ref(MEDIA_NODE).get()).val());
    console.log(`${TAG} published=${ids.length} remaining=${remaining.length}`);
    if (remaining.length !== 0) {
      throw new Error(`${remaining.length} media records still lack published after the update`);
    }
    console.log(`${TAG} done`);
    return { records, published: ids.length, pending: 0 };
  } finally {
    await admin.getApp().delete();
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error(`${TAG} FAILED: ${err.message}`);
    process.exit(1);
  });
}
