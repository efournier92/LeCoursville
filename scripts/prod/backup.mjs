#!/usr/bin/env node
/**
 * Comprehensive, read-only production backup. Captures every persistent surface
 * this app can hold, so nothing important is left unprotected:
 *
 *   - Realtime Database (full tree plus the config/feature nodes).
 *   - Firebase Auth, including password hashes and custom claims, via the
 *     canonical `firebase auth:export` JSON (restorable with `auth:import`),
 *     plus an Admin SDK roster with hashes and claims.
 *   - Firebase Storage object manifest (GCS bucket). Object bytes are copied
 *     only with --include-storage or --include-media.
 *   - AWS S3 media object manifest (the production photo/video pipeline),
 *     written when AWS credentials and the bucket name are available. Object
 *     bytes are copied only with --include-s3 or --include-media.
 *   - Live Realtime Database rules and live Storage rules.
 *   - Repo config: `firebase.json`, `.firebaserc`, both rules files, package.
 *   - Hosting release list and deployed function list.
 *   - Secret Manager metadata, and optionally the secret values themselves.
 *   - A manifest with a sha256 and byte size for every artifact, and a status
 *     file recording OK / SKIPPED / FAILED per section.
 *
 * Usage: node scripts/prod/backup.mjs --project lecoursville [options]
 *
 * Read-only. No confirm flag exists because this tool never writes remotely.
 */

import { execFileSync } from 'child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import {
  REPO_ROOT,
  banner,
  fetchLiveDatabaseRules,
  fetchLiveHostingReleases,
  fetchLiveStorageRules,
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
  --project <name>     prod, production, lecoursville, dev, or lecoursville-dev
  --out <dir>          output dir (default prod-backups/<UTC stamp>-<project>/)
  --include-media      also copy GCS and S3 object bytes (GCS ~3.4 GiB, S3 ~24.4 GB)
  --include-storage    also copy GCS Storage object bytes (~3.4 GiB)
  --include-s3         also copy AWS S3 media object bytes (~24.4 GB)
  --skip-storage       skip the Firebase Storage (GCS) section entirely, manifest included
  --skip-s3            skip the AWS S3 section entirely, manifest included
  --s3-bucket <name>   S3 bucket override (default: MEDIA_S3_BUCKET secret/env)
  --skip-secrets       skip Secret Manager metadata and values
  --include-secrets    also export secret values (written chmod 600)
  --skip-cli           skip CLI-only sections (auth export, hosting, functions)
  --emulator           back up a running local emulator (rehearsal; no cloud)
  --require-all        exit non-zero if any optional section was skipped
  --help               show this help

By default the storage and S3 sections write only object manifests
(storage-manifest.json, s3-manifest.json). Media byte copies are opt-in and
reserved for operations that can delete or overwrite objects (migrations,
bucket cleanups, upload-path changes, lifecycle or rules work). The default
backup never downloads media bytes.

Read-only. This tool never writes to Firebase or AWS.
`;

const TAG = '[prod-backup]';

function parseArgs(argv) {
  const opts = {
    project: null,
    out: null,
    includeStorage: false,
    includeS3: false,
    skipStorage: false,
    skipS3: false,
    s3Bucket: null,
    skipSecrets: false,
    includeSecrets: false,
    skipCli: false,
    emulator: false,
    requireAll: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--project') {
      opts.project = argv[++i];
      if (!opts.project) usageError('--project needs a value', HELP);
    } else if (arg === '--out') {
      opts.out = argv[++i];
      if (!opts.out) usageError('--out needs a value', HELP);
    } else if (arg === '--s3-bucket') {
      opts.s3Bucket = argv[++i];
      if (!opts.s3Bucket) usageError('--s3-bucket needs a value', HELP);
    } else if (arg === '--include-media') {
      opts.includeStorage = true;
      opts.includeS3 = true;
    } else if (arg === '--include-storage') {
      opts.includeStorage = true;
    } else if (arg === '--include-s3') {
      opts.includeS3 = true;
    } else if (arg === '--skip-storage') {
      opts.skipStorage = true;
    } else if (arg === '--skip-s3') {
      opts.skipS3 = true;
    } else if (arg === '--skip-secrets') {
      opts.skipSecrets = true;
    } else if (arg === '--include-secrets') {
      opts.includeSecrets = true;
    } else if (arg === '--skip-cli') {
      opts.skipCli = true;
    } else if (arg === '--emulator') {
      opts.emulator = true;
    } else if (arg === '--require-all') {
      opts.requireAll = true;
    } else {
      usageError(`unknown argument: ${arg}`, HELP);
    }
  }

  if (!opts.project) usageError('--project is required', HELP);

  if (opts.emulator) {
    opts.skipCli = true;
    opts.skipSecrets = true;
    if (!opts.includeS3) opts.skipS3 = true;
  }
  if (opts.skipStorage && opts.includeStorage) {
    usageError('--skip-storage conflicts with --include-storage/--include-media', HELP);
  }
  if (opts.skipS3 && opts.includeS3) {
    usageError('--skip-s3 conflicts with --include-s3/--include-media', HELP);
  }

  try {
    opts.project = normalizeProject(opts.project);
  } catch (err) {
    usageError(err.message, HELP);
  }
  return opts;
}

/** Runs a command, returning { ok, out, error }. Never throws unless allowFail is false. */
function run(cmd, args, allowFail = false) {
  try {
    const out = execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 256 * 1024 * 1024,
      env: process.env,
    });
    return { ok: true, out };
  } catch (err) {
    if (!allowFail) {
      const detail = (err.stderr || err.message || '').toString().trim();
      throw new Error(`${cmd} ${args.join(' ')} failed: ${detail}`);
    }
    return {
      ok: false,
      out: (err.stdout || '').toString(),
      error: (err.stderr || err.message || '').toString().trim(),
    };
  }
}

function firebase(args, allowFail = false) {
  return run(process.env.FIREBASE_BIN || 'firebase', args, allowFail);
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value ?? null, null, 2)}\n`);
}

function writeText(path, value) {
  writeFileSync(path, value.endsWith('\n') ? value : `${value}\n`);
}

function firstLine(text) {
  return (text ?? '').toString().split('\n')[0].slice(0, 200);
}

function addSection(sections, name, status, notes = []) {
  sections.push({ name, status, notes });
  const suffix = notes.length ? ` (${notes.join('; ')})` : '';
  console.log(`${TAG} ${name}: ${status}${suffix}`);
}

async function runSection(sections, name, fn) {
  try {
    const result = await fn();
    if (result && result.skipped) {
      addSection(sections, name, 'SKIPPED', [result.skipped, ...(result.notes ?? [])]);
      return;
    }
    addSection(sections, name, 'OK', result ?? []);
  } catch (err) {
    addSection(sections, name, 'FAILED', [err.message]);
  }
}

async function exportAuthRoster(admin) {
  const users = [];
  let pageToken;
  do {
    const page = await admin.auth().listUsers(1000, pageToken);
    for (const user of page.users) {
      users.push({
        uid: user.uid,
        email: user.email ?? null,
        emailVerified: user.emailVerified,
        displayName: user.displayName ?? null,
        photoURL: user.photoURL ?? null,
        phoneNumber: user.phoneNumber ?? null,
        disabled: user.disabled,
        tenantId: user.tenantId ?? null,
        customClaims: user.customClaims ?? null,
        tokensValidAfterTime: user.tokensValidAfterTime ?? null,
        // Password material for email/password accounts. Present in the Admin
        // SDK UserRecord and needed by an offline import fallback.
        passwordHash: user.passwordHash ?? null,
        passwordSalt: user.passwordSalt ?? null,
        metadata: {
          creationTime: user.metadata?.creationTime ?? null,
          lastSignInTime: user.metadata?.lastSignInTime ?? null,
          lastRefreshTime: user.metadata?.lastRefreshTime ?? null,
        },
        providerData: (user.providerData ?? []).map((provider) => ({
          uid: provider.uid,
          displayName: provider.displayName,
          email: provider.email,
          phoneNumber: provider.phoneNumber,
          photoURL: provider.photoURL,
          providerId: provider.providerId,
        })),
        multiFactor: user.multiFactor
          ? {
              enrolledFactors: (user.multiFactor.enrolledFactors ?? []).map((factor) => ({
                uid: factor.uid,
                displayName: factor.displayName ?? null,
                factorId: factor.factorId,
              })),
            }
          : null,
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function exportStorage(admin, project, outDir, copyStorage) {
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET || `${project.id}.appspot.com`;
  const bucket = admin.storage().bucket(bucketName);
  const [files] = await bucket.getFiles();
  const manifest = [];
  const placeholders = [];
  let copiedBytes = 0;

  for (const file of files) {
    // GCS folder placeholders are zero-byte objects whose name ends in "/".
    // They carry no data and cannot be written as a file path.
    if (file.name.endsWith('/')) {
      placeholders.push(file.name);
      continue;
    }
    const metadata = file.metadata ?? {};
    manifest.push({
      name: file.name,
      size: Number(metadata.size ?? 0),
      md5Hash: metadata.md5Hash ?? null,
      crc32c: metadata.crc32c ?? null,
      updated: metadata.updated ?? null,
      contentType: metadata.contentType ?? null,
      generation: metadata.generation ?? null,
    });

    if (copyStorage) {
      const destination = join(outDir, 'storage', file.name);
      mkdirSync(dirname(destination), { recursive: true });
      await file.download({ destination });
      copiedBytes += Number(metadata.size ?? fileBytes(destination));
    }
  }

  return { bucketName, manifest, placeholders, copiedBytes };
}

/** Reads a Secret Manager value via gcloud, returning null when unavailable. */
function tryGcloudSecret(name, projectId) {
  const result = run(
    'gcloud',
    ['secrets', 'versions', 'access', 'latest', '--secret', name, '--project', projectId],
    true,
  );
  return result.ok ? result.out.trim() : null;
}

function walkFiles(dir, base = dir) {
  const entries = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      entries.push(...walkFiles(full, base));
    } else if (entry.isFile()) {
      entries.push({ path: full, rel: full.slice(base.length + 1) });
    }
  }
  return entries;
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);

  if (opts.emulator) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
    process.env.FIREBASE_DATABASE_EMULATOR_HOST ||= '127.0.0.1:9000';
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';
    process.env.STORAGE_EMULATOR_HOST ||= 'http://127.0.0.1:9199';
  }

  const project = opts.project;
  const outDir = resolve(REPO_ROOT, opts.out ?? join('prod-backups', `${utcStamp()}-${project.id}`));
  const sections = [];

  banner({
    title: opts.emulator ? 'Production backup (emulator rehearsal)' : 'Production backup',
    mode: 'READ-ONLY',
    project: `${project.key} (${project.id})`,
    extra: [`Output: ${outDir}`],
  });

  if (opts.includeStorage || opts.includeS3) {
    const volumes = [];
    if (opts.includeStorage) volumes.push('GCS ~3.4 GiB');
    if (opts.includeS3) volumes.push('S3 ~24.4 GB');
    console.log(
      `${TAG} MEDIA COPY ENABLED: downloading object bytes (${volumes.join(', ')} as of 2026-12-24). ` +
        'Expect a long run and large disk use; use only for operations that can delete or overwrite objects.',
    );
  }

  mkdirSync(outDir, { recursive: true });
  // The backup holds auth password hashes and may hold secret values, so keep
  // the whole tree owner-only.
  try {
    chmodSync(outDir, 0o700);
  } catch {
    // Best effort (for example on a filesystem without POSIX modes).
  }

  const counts = {};
  const admin = loadAdmin(project);

  try {
    await runSection(sections, 'rtdb', async () => {
      const db = admin.database();
      const rtdbRoot = (await db.ref('/').get()).val();
      writeJson(join(outDir, 'rtdb.json'), rtdbRoot);
      const topLevel = rtdbRoot && typeof rtdbRoot === 'object' ? Object.keys(rtdbRoot) : [];
      counts.rtdbTopLevelKeys = topLevel.length;
      counts.rtdbNodes = topLevel.join(',');
      for (const node of ['features', 'promotedRoute', 'promotedRoutePending', 'config']) {
        writeJson(join(outDir, `${node}.json`), (await db.ref(node).get()).val());
      }
      return [`keys=${topLevel.length}`];
    });

    await runSection(sections, 'auth', async () => {
      const notes = [];
      if (!opts.skipCli && !opts.emulator) {
        const target = join(outDir, 'auth-users-full.json');
        const result = firebase(
          ['auth:export', target, '--format=json', '--project', project.id],
          true,
        );
        if (!result.ok || !existsSync(target)) {
          throw new Error(`firebase auth:export failed: ${result.error || 'no output file'}`);
        }
        const parsed = JSON.parse(readFileSync(target, 'utf8'));
        const users = Array.isArray(parsed.users) ? parsed.users : [];
        const withHashes = users.filter((user) => user.passwordHash || user.salt).length;
        notes.push(`auth:export users=${users.length} password-hashes=${withHashes}`);
        counts.authUsersCanonical = users.length;
      } else {
        notes.push('canonical auth:export skipped (emulator/skip-cli)');
      }
      const roster = await exportAuthRoster(admin);
      writeJson(join(outDir, 'auth-users-roster.json'), roster);
      counts.authUsersRoster = roster.length;
      notes.push(`roster users=${roster.length}`);
      return notes;
    });

    await runSection(sections, 'storage', async () => {
      if (opts.skipStorage) return { skipped: '--skip-storage' };
      const { bucketName, manifest, placeholders, copiedBytes } = await exportStorage(
        admin,
        project,
        outDir,
        opts.includeStorage,
      );
      writeJson(join(outDir, 'storage-manifest.json'), manifest);
      counts.storageObjects = manifest.length;
      counts.storageBytes = copiedBytes;
      const notes = [
        `bucket=${bucketName}`,
        `objects=${manifest.length}`,
        opts.includeStorage ? `copied=${formatBytes(copiedBytes)}` : 'manifest-only',
      ];
      if (placeholders.length) notes.push(`placeholders-skipped=${placeholders.length}`);
      return notes;
    });

    await runSection(sections, 's3-media', async () => {
      if (opts.skipS3) return { skipped: '--skip-s3' };
      if (!run('aws', ['--version'], true).ok) return { skipped: 'aws CLI not found' };
      let bucket = opts.s3Bucket || process.env.MEDIA_S3_BUCKET || null;
      if (!bucket) bucket = tryGcloudSecret('MEDIA_S3_BUCKET', project.id);
      if (!bucket) {
        return { skipped: 'S3 bucket unknown; pass --s3-bucket or authenticate gcloud' };
      }
      const identity = run('aws', ['sts', 'get-caller-identity'], true);
      if (!identity.ok) return { skipped: 'AWS credentials not available' };

      const listing = run(
        'aws',
        ['s3api', 'list-objects-v2', '--bucket', bucket, '--output', 'json'],
        true,
      );
      if (!listing.ok) {
        writeText(
          join(outDir, 's3.SKIPPED'),
          `Could not list s3://${bucket}.\nReason: ${listing.error}\n` +
            'The runtime media IAM user may lack s3:ListBucket. Grant it, or run with AWS_PROFILE set to a backup role with s3:ListBucket + s3:GetObject.\n',
        );
        return { skipped: `S3 list denied (${firstLine(listing.error)})` };
      }
      writeText(join(outDir, 's3-manifest.json'), listing.out);
      try {
        counts.s3Objects = (JSON.parse(listing.out).Contents ?? []).length;
      } catch {
        counts.s3Objects = null;
      }
      const notes = [`bucket=${bucket}`, `objects=${counts.s3Objects ?? 'unknown'}`];
      if (!opts.includeS3) {
        notes.push('manifest-only');
        return notes;
      }
      const sync = run(
        'aws',
        ['s3', 'sync', `s3://${bucket}`, join(outDir, 's3'), '--only-show-errors'],
        true,
      );
      if (!sync.ok) throw new Error(`aws s3 sync failed: ${firstLine(sync.error)}`);
      notes.push('bytes-copied');
      return notes;
    });

    await runSection(sections, 'database-rules', async () => {
      if (opts.emulator) return { skipped: 'emulator' };
      const live = await fetchLiveDatabaseRules(project);
      if (!live.ok) {
        writeText(
          join(outDir, 'database-rules-live.SKIPPED'),
          `Could not read live RTDB rules automatically.\nReason: ${live.reason}\n` +
            `Manual export: https://console.firebase.google.com/project/${project.id}/database/${project.id}-default-rtdb/rules\n`,
        );
        throw new Error(`live database rules unavailable: ${live.reason}`);
      }
      writeJson(join(outDir, 'database-rules-live.json'), live.rules);
      return ['saved'];
    });

    await runSection(sections, 'storage-rules', async () => {
      if (opts.emulator) return { skipped: 'emulator' };
      const live = await fetchLiveStorageRules(project);
      if (!live.ok || !live.files?.length) {
        writeText(
          join(outDir, 'storage-rules-live.SKIPPED'),
          `Could not read live Storage rules automatically.\nReason: ${live.reason ?? 'empty ruleset'}\n` +
            `Manual export: https://console.firebase.google.com/project/${project.id}/storage/${project.id}.appspot.com/rules\n`,
        );
        throw new Error(`live storage rules unavailable: ${live.reason ?? 'empty ruleset'}`);
      }
      writeJson(join(outDir, 'storage-rules-live.json'), live);
      writeText(
        join(outDir, 'storage-rules-live.rules'),
        live.files.map((file) => file.content).join('\n'),
      );
      return [`files=${live.files.length}`, `release=${live.release}`];
    });

    await runSection(sections, 'repo-config', async () => {
      const configDir = join(outDir, 'config');
      mkdirSync(configDir, { recursive: true });
      const files = [
        'firebase.json',
        '.firebaserc',
        'database.rules.json',
        'storage.rules',
        'storage.rules.prod',
        'package.json',
        'package-lock.json',
      ];
      const copied = [];
      for (const file of files) {
        const source = join(REPO_ROOT, file);
        if (!existsSync(source)) continue;
        writeFileSync(join(configDir, file), readFileSync(source));
        copied.push(file);
      }
      return [`files=${copied.length}`];
    });

    await runSection(sections, 'hosting', async () => {
      if (opts.emulator) return { skipped: 'emulator' };
      const live = await fetchLiveHostingReleases(project);
      if (!live.ok) throw new Error(`hosting releases unavailable: ${live.reason}`);
      writeJson(join(outDir, 'hosting-releases.json'), live);
      const lines = [];
      let totalReleases = 0;
      for (const site of live.sites) {
        lines.push(`# site ${site.name ?? site.site} (${site.defaultUrl ?? ''})`);
        for (const release of site.releases ?? []) {
          totalReleases += 1;
          lines.push(`${release.name}  ${release.version?.status ?? ''}  ${release.version?.createTime ?? ''}  ${release.version?.name ?? ''}`);
        }
      }
      writeText(join(outDir, 'hosting-releases.txt'), lines.join('\n') || '(no releases)');
      counts.hostingReleases = totalReleases;
      return [`sites=${live.sites.length}`, `releases=${totalReleases}`];
    });

    await runSection(sections, 'functions', async () => {
      if (opts.skipCli || opts.emulator) return { skipped: 'emulator/skip-cli' };
      const result = firebase(['functions:list', '--project', project.id], true);
      if (!result.ok) throw new Error(result.error || 'functions:list failed');
      writeText(join(outDir, 'functions-list.txt'), result.out);
      const fnDir = join(outDir, 'functions');
      mkdirSync(fnDir, { recursive: true });
      for (const file of ['package.json', 'package-lock.json']) {
        const source = join(REPO_ROOT, 'functions', file);
        if (existsSync(source)) writeFileSync(join(fnDir, file), readFileSync(source));
      }
      return ['saved list + package'];
    });

    await runSection(sections, 'secrets', async () => {
      if (opts.skipSecrets || opts.emulator) return { skipped: 'emulator/skip-secrets' };
      const listing = run('gcloud', ['secrets', 'list', '--project', project.id, '--format=json'], true);
      if (!listing.ok) {
        writeText(
          join(outDir, 'secrets.SKIPPED'),
          `Could not list Secret Manager secrets.\nReason: ${listing.error}\n` +
            'Authenticate gcloud (gcloud auth login) or run with --skip-secrets.\n',
        );
        return { skipped: 'gcloud auth unavailable' };
      }
      const parsed = JSON.parse(listing.out || '[]');
      const metadata = parsed.map((secret) => ({
        name: secret.name,
        createTime: secret.createTime ?? null,
        labels: secret.labels ?? null,
        replication: secret.replication?.automatic
          ? 'automatic'
          : secret.replication?.userManaged
            ? 'userManaged'
            : null,
      }));
      writeJson(join(outDir, 'secrets-manifest.json'), metadata);
      counts.secrets = metadata.length;

      if (opts.includeSecrets) {
        const secretDir = join(outDir, 'secrets');
        mkdirSync(secretDir, { recursive: true, mode: 0o700 });
        for (const secret of metadata) {
          const short = secret.name.split('/').pop();
          const value = tryGcloudSecret(short, project.id);
          if (value === null) continue;
          const file = join(secretDir, short);
          writeText(file, value);
          chmodSync(file, 0o600);
        }
      }
      return [`secrets=${metadata.length}`, opts.includeSecrets ? 'values exported' : 'metadata only'];
    });
  } finally {
    if (admin) {
      try {
        await admin.getApp().delete();
      } catch {
        // Already deleted or never initialized; ignore.
      }
    }
  }

  // Manifest: hash every artifact we produced.
  const artifacts = walkFiles(outDir).filter(
    (file) => file.rel !== 'manifest.json' && file.rel !== 'status.json',
  );
  const files = artifacts.map((file) => ({
    path: file.rel,
    sha256: sha256File(file.path),
    bytes: fileBytes(file.path),
  }));

  const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
  const manifest = {
    gitSha: gitSha(),
    packageVersion: packageJson.version,
    project: project.id,
    emulator: opts.emulator,
    timestamp: new Date().toISOString(),
    counts,
    sections,
    files,
  };
  writeJson(join(outDir, 'manifest.json'), manifest);

  const status = {
    timestamp: new Date().toISOString(),
    project: project.id,
    failed: sections.filter((s) => s.status === 'FAILED').map((s) => s.name),
    skipped: sections.filter((s) => s.status === 'SKIPPED').map((s) => s.name),
    sections,
  };
  writeJson(join(outDir, 'status.json'), status);

  const failed = status.failed;
  const skipped = status.skipped;
  console.log('');
  console.log(`${TAG} backup written to ${outDir}`);
  if (failed.length) console.log(`${TAG} FAILED sections: ${failed.join(', ')}`);
  if (skipped.length) console.log(`${TAG} SKIPPED sections: ${skipped.join(', ')}`);
  console.log(`${TAG} NEXT: copy this directory off-machine to durable storage.`);

  if (failed.length || (opts.requireAll && skipped.length)) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(1);
});
