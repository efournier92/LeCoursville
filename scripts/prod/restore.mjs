#!/usr/bin/env node
/**
 * Backup rehearsal and restore tool. Defaults to the local RTDB emulator.
 * A real target requires --confirm and production additionally requires
 * --allow-prod.
 *
 * Usage: node scripts/prod/restore.mjs --backup <dir>
 *          [--target emulator|lecoursville-dev|lecoursville] [--allow-prod] [--confirm]
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import {
  banner,
  loadAdminModule,
  printHelp,
  usageError,
} from './lib.mjs';

const HELP = `
Usage: node scripts/prod/restore.mjs --backup <dir> [options]

Options:
  --backup <dir>     directory created by backup.mjs (must contain rtdb.json)
  --target <name>    emulator (default), lecoursville-dev, or lecoursville
  --allow-prod       required together with --target lecoursville
  --confirm          perform the restore (without it this is a dry run)
  --help             show this help

Production restore requires BOTH --target lecoursville --allow-prod --confirm.
`;

const TAG = '[prod-restore]';
const TARGETS = {
  emulator: 'emulator',
  dev: 'lecoursville-dev',
  'lecoursville-dev': 'lecoursville-dev',
  prod: 'lecoursville',
  production: 'lecoursville',
  lecoursville: 'lecoursville',
};

function parseArgs(argv) {
  const opts = {
    backup: null,
    target: 'emulator',
    allowProd: false,
    confirm: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--backup') {
      opts.backup = argv[++i];
      if (!opts.backup) usageError('--backup needs a value', HELP);
    } else if (arg === '--target') {
      const raw = argv[++i];
      if (!raw) usageError('--target needs a value', HELP);
      if (!TARGETS[raw]) usageError(`--target ${raw} is not allowed`, HELP);
      opts.target = TARGETS[raw];
    } else if (arg === '--allow-prod') {
      opts.allowProd = true;
    } else if (arg === '--confirm') {
      opts.confirm = true;
    } else {
      usageError(`unknown argument: ${arg}`, HELP);
    }
  }

  if (!opts.backup) usageError('--backup is required', HELP);
  if (opts.target === 'lecoursville' && !(opts.allowProd && opts.confirm)) {
    usageError('restoring lecoursville requires --target lecoursville --allow-prod --confirm', HELP);
  }
  return opts;
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const backupPath = join(opts.backup, 'rtdb.json');
  let data;
  try {
    data = JSON.parse(readFileSync(backupPath, 'utf8'));
  } catch (err) {
    usageError(`cannot read ${backupPath}: ${err.message}`, HELP);
  }

  banner({
    title: 'Restore RTDB backup',
    mode: opts.confirm ? 'WRITE' : 'DRY-RUN',
    project: opts.target,
    extra: [`Backup: ${backupPath}`],
  });

  if (opts.target === 'lecoursville') {
    console.log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
    console.log('!! WARNING: TARGET IS PRODUCTION lecoursville             !!');
    console.log('!! This overwrites live production data. You asked for it. !!');
    console.log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
    console.log('');
  }

  const nodes = data && typeof data === 'object' ? Object.keys(data) : [];
  console.log(`${TAG} top-level nodes: ${nodes.length}${nodes.length ? ` (${nodes.join(', ')})` : ''}`);

  if (!opts.confirm) {
    const target = opts.target === 'emulator' ? 'emulator (namespace demo-restore)' : opts.target;
    console.log(`${TAG} dry run: would restore ${backupPath} to ${target}`);
    console.log(`${TAG} pass --confirm to perform the restore`);
    return;
  }

  const admin = loadAdminModule();
  let databaseURL;
  let projectId;
  if (opts.target === 'emulator') {
    const host = (process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000').replace(/^https?:\/\//, '');
    projectId = 'demo-restore';
    databaseURL = `http://${host}?ns=demo-restore`;
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = host;
  } else {
    projectId = opts.target;
    databaseURL = `https://${opts.target}-default-rtdb.firebaseio.com`;
    if (opts.target === 'lecoursville') databaseURL = 'https://lecoursville.firebaseio.com';
  }

  admin.initializeApp({ projectId, databaseURL }, `prod-tools-${Date.now()}`);
  try {
    const db = admin.database();
    if (opts.target === 'emulator') {
      await db.ref('/').set(data);
      console.log(`${TAG} restored entire backup to emulator namespace demo-restore`);
    } else {
      for (const node of nodes) {
        await db.ref(node).set(data[node] ?? null);
        console.log(`${TAG} restored ${node}`);
      }
    }
    console.log(`${TAG} restore complete`);
  } finally {
    await admin.getApp().delete();
  }
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(1);
});
