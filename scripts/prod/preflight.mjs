#!/usr/bin/env node
/**
 * Read-only production preflight. Prints a Markdown checklist and exits
 * 0 when no check FAILs, 1 when any check FAILs, 2 on usage or runtime error.
 *
 * Usage: node scripts/prod/preflight.mjs --project lecoursville [--json]
 *          [--features-file scripts/prod/prod-features.json]
 */

import { execSync } from 'child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import {
  REPO_ROOT,
  banner,
  fetchLiveDatabaseRules,
  gitSha,
  loadAdmin,
  normalizeProject,
  printHelp,
  usageError,
} from './lib.mjs';

const HELP = `
Usage: node scripts/prod/preflight.mjs --project <prod|dev> [options]

Options:
  --project <name>       prod, production, lecoursville, dev, or lecoursville-dev
  --json                 print machine-readable JSON instead of Markdown
  --features-file <path> desired feature set (default scripts/prod/prod-features.json)
  --help                 show this help

Read-only. This tool never writes to Firebase.
`;

const TAG = '[prod-preflight]';
const DEFAULT_FEATURES = join(REPO_ROOT, 'scripts/prod/prod-features.json');
const FALLBACK_RULES = join(REPO_ROOT, 'database-rules/2026-10-04/before.json');
const GATE_RESULTS = join(REPO_ROOT, '.gate-results');
const HUMAN_CHECKS = [
  'Blaze plan and billing active: https://console.firebase.google.com/project/<project>/usage/details',
  'RTDB automated backups or PITR enabled: https://console.firebase.google.com/project/<project>/database/<project>-default-rtdb/backups',
  'GCS bucket versioning on <project>.appspot.com: https://console.cloud.google.com/storage/browser/<project>.appspot.com',
  'App Check enforcement for web apps: https://console.firebase.google.com/project/<project>/appcheck',
  'Email enumeration protection state: https://console.firebase.google.com/project/<project>/authentication/settings',
  'Custom domain lecoursville.com configured: https://console.firebase.google.com/project/<project>/hosting/sites',
  'Resend sending domain verified: https://resend.com/domains',
];

function parseArgs(argv) {
  const opts = {
    project: null,
    json: false,
    featuresFile: DEFAULT_FEATURES,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--project') {
      opts.project = argv[++i];
      if (!opts.project) usageError('--project needs a value', HELP);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--features-file') {
      opts.featuresFile = argv[++i];
      if (!opts.featuresFile) usageError('--features-file needs a value', HELP);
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

function run(command) {
  return execSync(command, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function runQuiet(command) {
  try {
    execSync(command, { cwd: REPO_ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function readJson(path, fallback = null) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function nodeCount(value) {
  return value && typeof value === 'object' ? Object.keys(value).length : 0;
}

function add(results, status, name, detail) {
  results.push({ status, name, detail });
}

function checkGit(results) {
  try {
    const branch = run('git branch --show-current') || '(detached)';
    const dirty = run('git status --porcelain');
    const ahead = run('git rev-list --left-right --count origin/master...HEAD');
    const sha = run('git rev-parse HEAD');
    const tag = (() => {
      try {
        return run('git describe --tags --abbrev=0');
      } catch {
        return '(none)';
      }
    })();

    const ok = branch === 'master' && !dirty && /^0\s+0$/.test(ahead);
    add(
      results,
      ok ? 'PASS' : 'FAIL',
      'Git state',
      `branch=${branch} ahead/behind=${ahead.replace(/\s+/g, '/')} sha=${sha.slice(0, 12)} lastTag=${tag}${dirty ? ' dirty=yes' : ' clean=yes'}`,
    );
  } catch (err) {
    add(results, 'FAIL', 'Git state', err.message);
  }
}

function checkEnvironment(results) {
  const prodPath = join(REPO_ROOT, 'src/environments/environment.prod.ts');
  const buildInfoPath = join(REPO_ROOT, 'src/environments/build-info.ts');
  const text = (() => {
    try {
      return readFileSync(prodPath, 'utf8');
    } catch {
      return '';
    }
  })();

  const problems = [];
  if (!text.includes('lecoursville.firebaseapp.com')) problems.push('missing prod authDomain');
  if (!text.includes('lecoursville.firebaseio.com')) problems.push('missing prod databaseURL');
  if (/-dev/.test(text)) problems.push('contains -dev');
  if (!text.includes('promotedRoutePending')) problems.push('missing promotedRoutePending');
  if (!runQuiet(`git check-ignore ${JSON.stringify(buildInfoPath)}`)) {
    problems.push('src/environments/build-info.ts is not ignored');
  }

  add(
    results,
    problems.length ? 'FAIL' : 'PASS',
    'Env contract',
    problems.length ? problems.join(', ') : 'prod environment points at lecoursville and build-info.ts is ignored',
  );
}

async function checkHosting(results) {
  try {
    const res = await fetch('https://lecoursville.com/', { method: 'HEAD', redirect: 'follow' });
    const lastModified = res.headers.get('last-modified') ?? '(none)';
    const html = await (await fetch('https://lecoursville.com/', { redirect: 'follow' })).text();
    const main = html.match(/main[^"'\s>]*\.js/)?.[0] ?? '(none)';
    add(
      results,
      'WARN',
      'Prod hosting',
      `status=${res.status} last-modified=${lastModified} main=${main} (expected stale before deploy)`,
    );
  } catch (err) {
    add(results, 'WARN', 'Prod hosting', `could not reach https://lecoursville.com/: ${err.message}`);
  }
}

function checkFunctions(results, project) {
  try {
    const output = run(`firebase functions:list --project ${project.id}`);
    const names = [];
    for (const line of output.split('\n')) {
      const match = line.match(/[│|]\s*([A-Za-z][A-Za-z0-9_-]*)\s*[│|]/);
      if (!match) continue;
      const name = match[1];
      if (['Function', 'Trigger', 'Location', 'Codebase'].includes(name)) continue;
      if (!names.includes(name)) names.push(name);
    }
    add(
      results,
      'PASS',
      'Functions',
      `count=${names.length}${names.length ? ` names=${names.join(', ')}` : ' names=(none)'}`,
    );
  } catch (err) {
    add(results, 'FAIL', 'Functions', `firebase functions:list failed: ${err.message}`);
  }
}

function checkFeatures(results, project, featuresFile) {
  const desired = readJson(featuresFile);
  if (!desired) {
    add(results, 'FAIL', 'Features', `cannot read desired feature file: ${featuresFile}`);
    return;
  }
  const flagEntries = Object.entries(desired).filter(([, value]) => typeof value === 'boolean');
  return (async () => {
    const admin = loadAdmin(project);
    try {
      const db = admin.database();
      const [features, promotedRoute, promotedPending] = await Promise.all([
        db.ref('features').get(),
        db.ref('promotedRoute').get(),
        db.ref('promotedRoutePending').get(),
      ]);
      const current = features.val() ?? {};
      const missing = [];
      const wrong = [];
      const drift = [];

      for (const [id, want] of flagEntries) {
        const record = current[id];
        if (!record) {
          if (want) missing.push(id);
          continue;
        }
        const have = record.enabled === true;
        if (have !== want) {
          drift.push(`${id}:${have}->${want}`);
          if (want && !have) wrong.push(id);
        }
      }
      const extra = Object.keys(current).filter((id) => !(id in desired));

      const failures = missing.length + wrong.length;
      const details = [
        `desired=${flagEntries.length}`,
        `current=${nodeCount(current)}`,
        missing.length ? `missing=${missing.join(',')}` : null,
        wrong.length ? `false-but-wanted=${wrong.join(',')}` : null,
        extra.length ? `extra=${extra.join(',')}` : null,
        drift.length ? `drift=${drift.join(',')}` : null,
        `promotedRoute=${promotedRoute.val() ?? '(none)'}`,
        `promotedRoutePending=${promotedPending.val() ?? '(none)'}`,
      ]
        .filter(Boolean)
        .join(' ');
      add(results, failures ? 'FAIL' : 'PASS', 'Features', details);
    } finally {
      await admin.getApp().delete();
    }
  })();
}

async function checkRoles(results, project) {
  const admin = loadAdmin(project);
  try {
    const db = admin.database();
    const users = [];
    let pageToken;
    do {
      const page = await admin.auth().listUsers(1000, pageToken);
      users.push(...page.users);
      pageToken = page.pageToken;
    } while (pageToken);

    const missing = [];
    for (const user of users) {
      if (user.disabled) continue;
      const roles = (await db.ref(`users/${user.uid}/roles`).get()).val();
      if (!roles || roles.user !== true) {
        missing.push(`${user.email ?? '(no email)'} (${user.uid})`);
      }
    }

    add(
      results,
      missing.length ? 'FAIL' : 'PASS',
      'Roles lockout',
      `active=${users.filter((user) => !user.disabled).length} missing-roles/user=${missing.length}${missing.length ? ` ${missing.join('; ')}` : ''}`,
    );
  } finally {
    await admin.getApp().delete();
  }
}

async function checkDataInventory(results, project) {
  const admin = loadAdmin(project);
  try {
    const db = admin.database();
    const nodes = [
      'contacts',
      'clans',
      'families',
      'users',
      'people',
      'photos',
      'photoAlbums',
      'media',
      'messages',
    ];
    const counts = {};
    for (const node of nodes) {
      counts[node] = nodeCount((await db.ref(node).get()).val());
    }
    const detail = nodes.map((node) => `${node}=${counts[node]}`).join(' ');
    add(results, 'PASS', 'Data inventory', detail);
    if (counts.contacts > 0) {
      add(
        results,
        'WARN',
        'Legacy contacts',
        `${counts.contacts} contacts remain. Migrate with: node scripts/migrations/drop-legacy-contacts.mjs --project ${project.id}`,
      );
    }
    if (counts.clans > 0) {
      add(
        results,
        'WARN',
        'Legacy clans',
        `${counts.clans} clans remain. Migrate with: node scripts/migrations/clan-to-family.mjs --project ${project.id}`,
      );
    }
  } finally {
    await admin.getApp().delete();
  }
}

function collectSecretNames(dir) {
  const names = new Set();
  if (!existsSync(dir)) return [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const name of collectSecretNames(path)) names.add(name);
      continue;
    }
    if (!entry.name.endsWith('.ts')) continue;
    const text = readFileSync(path, 'utf8');
    for (const match of text.matchAll(/defineSecret\(\s*["']([^"']+)["']\s*\)/g)) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}

function checkSecrets(results, project) {
  const names = collectSecretNames(join(REPO_ROOT, 'functions/src'));
  if (!names.length) {
    add(results, 'PASS', 'Secrets', 'no defineSecret declarations found');
    return;
  }
  const missing = names.filter(
    (name) => !runQuiet(`firebase functions:secrets:access ${name} --project ${project.id}`),
  );
  add(
    results,
    missing.length ? 'FAIL' : 'PASS',
    'Secrets',
    `declared=${names.length} missing=${missing.length}${missing.length ? ` ${missing.join(',')}` : ''}`,
  );
}

function readEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    out[match[1]] = match[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

function checkDeployEnv(results, project) {
  const path = join(REPO_ROOT, `functions/.env.${project.id}`);
  const env = readEnvFile(path);
  const wantBase =
    project.id === 'lecoursville'
      ? 'https://lecoursville.com'
      : 'https://lecoursville-dev.web.app';
  const base = env.APP_BASE_URL;
  add(
    results,
    base === wantBase ? 'PASS' : 'FAIL',
    'App base URL',
    `APP_BASE_URL=${base || '(missing)'}${base === wantBase ? '' : ` (want ${wantBase} in functions/.env.${project.id})`}`,
  );

  if (project.id === 'lecoursville') {
    const ga = env.GA_PROPERTY_ID ?? '';
    const ok = /^\d+$/.test(ga);
    add(
      results,
      ok ? 'PASS' : 'FAIL',
      'GA4 property',
      ok
        ? `GA_PROPERTY_ID=${ga}`
        : `GA_PROPERTY_ID=${ga || '(missing)'} (set the numeric GA4 property ID in functions/.env.lecoursville)`,
    );
  }
}

async function checkRules(results, project) {
  const repo = readJson(join(REPO_ROOT, 'database.rules.json'));
  if (!repo) {
    add(results, 'FAIL', 'Live rules', 'cannot read database.rules.json');
    return;
  }

  let live = await fetchLiveDatabaseRules(project);
  if (!live.ok) {
    const fallbackReason = live.reason;
    const fallback = readJson(FALLBACK_RULES);
    if (fallback) {
      live = { ok: true, rules: fallback };
      add(results, 'WARN', 'Live rules source', `${fallbackReason}; comparing against ${FALLBACK_RULES}`);
    } else {
      add(results, 'FAIL', 'Live rules', `cannot fetch live rules and no fallback snapshot: ${live.reason}`);
      return;
    }
  }

  const liveNodes = Object.keys(live.rules?.rules ?? live.rules ?? {});
  const repoNodes = Object.keys(repo.rules ?? {});
  const dropped = liveNodes.filter((node) => !repoNodes.includes(node));
  const differs = JSON.stringify(live.rules) !== JSON.stringify(repo);

  if (dropped.length) {
    add(results, 'FAIL', 'Live rules', `live-only nodes dropped by repo rules: ${dropped.join(', ')}`);
  } else if (differs) {
    add(results, 'WARN', 'Live rules', 'live rules differ from repo rules (expected before deploy)');
  } else {
    add(results, 'PASS', 'Live rules', 'live rules match repo rules');
  }
}

function checkGateArtifacts(results) {
  let headDate = null;
  try {
    headDate = new Date(run('git show -s --format=%cI HEAD'));
  } catch {
    headDate = null;
  }

  const missing = [];
  const stale = [];
  const unexpected = [];
  for (const browser of ['chromium', 'webkit', 'firefox']) {
    const path = join(GATE_RESULTS, `${browser}.json`);
    if (!existsSync(path)) {
      missing.push(browser);
      continue;
    }
    const data = readJson(path, {});
    const count = Number(data?.stats?.unexpected ?? 0);
    if (count > 0) unexpected.push(`${browser}=${count}`);
    if (headDate && statSync(path).mtime < headDate) stale.push(browser);
  }

  if (unexpected.length) {
    add(results, 'FAIL', 'Gate artifacts', `unexpected tests: ${unexpected.join(' ')}`);
  } else if (missing.length) {
    add(results, 'WARN', 'Gate artifacts', `missing results: ${missing.join(', ')}`);
  } else if (stale.length) {
    add(results, 'WARN', 'Gate artifacts', `older than HEAD commit: ${stale.join(', ')}`);
  } else {
    add(results, 'PASS', 'Gate artifacts', 'all browser results present, fresh, and unexpected=0');
  }
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const project = opts.project;
  const results = [];

  if (!opts.json) {
    banner({
      title: 'Production preflight',
      mode: 'READ-ONLY',
      project: `${project.key} (${project.id})`,
    });
  }

  checkGit(results);
  checkEnvironment(results);
  await checkHosting(results);
  checkFunctions(results, project);
  await checkFeatures(results, project, opts.featuresFile);
  await checkRoles(results, project);
  await checkDataInventory(results, project);
  checkSecrets(results, project);
  checkDeployEnv(results, project);
  await checkRules(results, project);
  checkGateArtifacts(results);

  const failed = results.filter((result) => result.status === 'FAIL').length;
  const warned = results.filter((result) => result.status === 'WARN').length;

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          project: project.id,
          timestamp: new Date().toISOString(),
          gitSha: gitSha(),
          results,
          humanChecks: HUMAN_CHECKS,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`## Preflight — ${project.id}`);
    console.log('');
    for (const result of results) {
      console.log(`- ${result.status} — ${result.name}: ${result.detail}`);
    }
    console.log('');
    console.log('### Human checks');
    console.log('');
    for (const item of HUMAN_CHECKS) {
      console.log(`- [ ] ${item.replaceAll('<project>', project.id)}`);
    }
    console.log('');
    console.log(`Summary: ${results.length - failed - warned} PASS, ${warned} WARN, ${failed} FAIL`);
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(2);
});
