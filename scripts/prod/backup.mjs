#!/usr/bin/env node
/**
 * Read-only production backup: RTDB, auth users, storage manifest and live rules.
 *
 * Usage: node scripts/prod/backup.mjs --project lecoursville [--out <dir>]
 *          [--copy-storage] [--skip-storage]
 */

import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import {
  REPO_ROOT,
  banner,
  fetchLiveDatabaseRules,
  fileBytes,
  formatBytes,
  gitSha,
  loadAdmin,
  normalizeProject,
  printHelp,
  sha256File,
  usageError,
  utcStamp,
} from './lib.mjs';

const HELP = `
Usage: node scripts/prod/backup.mjs --project <prod|dev> [options]

Options:
  --project <name>   prod, production, lecoursville, dev, or lecoursville-dev
  --out <dir>        output directory (default prod-backups/<UTC stamp>-<project>/)
  --copy-storage     download storage objects into <out>/storage/
  --skip-storage     skip the storage manifest
  --help             show this help

Read-only. No confirm flag exists because this tool never writes remotely.
`;

const TAG = '[prod-backup]';

function parseArgs(argv) {
  const opts = { project: null, out: null, copyStorage: false, skipStorage: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--project') {
      opts.project = argv[++i];
      if (!opts.project) usageError('--project needs a value', HELP);
    } else if (arg === '--out') {
      opts.out = argv[++i];
      if (!opts.out) usageError('--out needs a value', HELP);
    } else if (arg === '--copy-storage') {
      opts.copyStorage = true;
    } else if (arg === '--skip-storage') {
      opts.skipStorage = true;
    } else {
      usageError(`unknown argument: ${arg}`, HELP);
    }
  }

  if (!opts.project) usageError('--project is required', HELP);
  if (opts.copyStorage && opts.skipStorage) {
    usageError('--copy-storage and --skip-storage are mutually exclusive', HELP);
  }
  try {
    opts.project = normalizeProject(opts.project);
  } catch (err) {
    usageError(err.message, HELP);
  }
  return opts;
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value ?? null, null, 2)}\n`);
}

async function exportAuth(admin) {
  const users = [];
  let pageToken;
  do {
    const page = await admin.auth().listUsers(1000, pageToken);
    for (const user of page.users) {
      users.push({
        uid: user.uid,
        email: user.email ?? null,
        displayName: user.displayName ?? null,
        disabled: user.disabled,
        emailVerified: user.emailVerified,
        metadata: {
          creationTime: user.metadata?.creationTime,
          lastSignInTime: user.metadata?.lastSignInTime,
          lastRefreshTime: user.metadata?.lastRefreshTime,
        },
        providerData: (user.providerData ?? []).map((provider) => ({
          uid: provider.uid,
          displayName: provider.displayName,
          email: provider.email,
          phoneNumber: provider.phoneNumber,
          photoURL: provider.photoURL,
          providerId: provider.providerId,
        })),
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function exportStorage(admin, project, outDir, copyStorage) {
  const bucket = admin.storage().bucket(`${project.id}.appspot.com`);
  const [files] = await bucket.getFiles();
  const manifest = [];
  let copiedBytes = 0;

  for (const file of files) {
    const metadata = file.metadata ?? {};
    manifest.push({
      name: file.name,
      size: Number(metadata.size ?? 0),
      md5Hash: metadata.md5Hash ?? null,
      updated: metadata.updated ?? null,
      contentType: metadata.contentType ?? null,
    });

    if (copyStorage) {
      const destination = join(outDir, 'storage', file.name);
      mkdirSync(dirname(destination), { recursive: true });
      await file.download({ destination });
      copiedBytes += Number(metadata.size ?? fileBytes(destination));
    }
  }

  return { manifest, copiedBytes };
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const project = opts.project;
  const outDir = resolve(REPO_ROOT, opts.out ?? join('prod-backups', `${utcStamp()}-${project.id}`));

  banner({
    title: 'Production backup',
    mode: 'READ-ONLY',
    project: `${project.key} (${project.id})`,
    extra: [`Output: ${outDir}`],
  });

  mkdirSync(outDir, { recursive: true });
  const admin = loadAdmin(project);
  const db = admin.database();

  try {
    const rtdbRoot = (await db.ref('/').get()).val();
    writeJson(join(outDir, 'rtdb.json'), rtdbRoot);

    for (const node of ['features', 'promotedRoute', 'promotedRoutePending', 'config']) {
      writeJson(join(outDir, `${node}.json`), (await db.ref(node).get()).val());
    }

    const users = await exportAuth(admin);
    writeJson(join(outDir, 'auth-users.json'), users);

    let storageCount = 0;
    let copiedBytes = 0;
    if (!opts.skipStorage) {
      const storage = await exportStorage(admin, project, outDir, opts.copyStorage);
      writeJson(join(outDir, 'storage-manifest.json'), storage.manifest);
      storageCount = storage.manifest.length;
      copiedBytes = storage.copiedBytes;
    }

    const liveRules = await fetchLiveDatabaseRules(project);
    if (liveRules.ok) {
      writeJson(join(outDir, 'database-rules-live.json'), liveRules.rules);
    } else {
      writeFileSync(
        join(outDir, 'database-rules-live.SKIPPED'),
        [
          'Could not read live RTDB rules automatically:',
          `Reason: ${liveRules.reason}`,
          '',
          'Manual export:',
          `1. Open https://console.firebase.google.com/project/${project.id}/database/${project.id}-default-rtdb/rules`,
          '2. Copy the current rules into database-rules-live.json in this backup directory.',
          '',
        ].join('\n'),
      );
    }

    writeFileSync(
      join(outDir, 'storage-rules-live.HUMAN-CHECK'),
      [
        'Storage rules cannot be fetched reliably by this tool.',
        '',
        'Manual check:',
        `1. Open https://console.firebase.google.com/project/${project.id}/storage/${project.id}.appspot.com/rules`,
        '2. Compare the live rules with storage-rules-repo.json in this backup directory.',
        '',
      ].join('\n'),
    );

    const storageRulesRepo = join(REPO_ROOT, 'storage.rules.prod');
    try {
      writeFileSync(join(outDir, 'storage-rules-repo.json'), readFileSyncUtf8(storageRulesRepo));
    } catch {
      writeFileSync(join(outDir, 'storage-rules-repo.json'), 'storage.rules.prod was not found in the repo\n');
    }

    const exported = [
      'rtdb.json',
      'features.json',
      'promotedRoute.json',
      'promotedRoutePending.json',
      'config.json',
      'auth-users.json',
      ...(opts.skipStorage ? [] : ['storage-manifest.json']),
      ...(liveRules.ok ? ['database-rules-live.json'] : ['database-rules-live.SKIPPED']),
      'storage-rules-live.HUMAN-CHECK',
      'storage-rules-repo.json',
    ];

    const files = exported.map((name) => {
      const path = join(outDir, name);
      return { name, sha256: sha256File(path), bytes: fileBytes(path) };
    });

    const packageJson = JSON.parse(readFileSyncUtf8(join(REPO_ROOT, 'package.json')));
    const manifest = {
      gitSha: gitSha(),
      packageVersion: packageJson.version,
      project: project.id,
      timestamp: new Date().toISOString(),
      files,
      counts: {
        authUsers: users.length,
        storageObjects: storageCount,
        rtdbTopLevelKeys: rtdbRoot && typeof rtdbRoot === 'object' ? Object.keys(rtdbRoot).length : 0,
      },
    };
    writeJson(join(outDir, 'manifest.json'), manifest);

    console.log(`${TAG} auth users: ${users.length}`);
    console.log(`${TAG} storage objects: ${opts.skipStorage ? 'skipped' : storageCount}`);
    if (opts.copyStorage) console.log(`${TAG} storage copied: ${formatBytes(copiedBytes)}`);
    console.log(`${TAG} RTDB top-level keys: ${manifest.counts.rtdbTopLevelKeys}`);
    console.log(`${TAG} live RTDB rules: ${liveRules.ok ? 'saved' : `skipped (${liveRules.reason})`}`);
    console.log('');
    console.log(`${TAG} backup written to ${outDir}`);
    console.log(`${TAG} NEXT: copy this directory off-machine to durable storage.`);
  } finally {
    await admin.getApp().delete();
  }
}

function readFileSyncUtf8(path) {
  return readFileSync(path, 'utf8');
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(1);
});
