#!/usr/bin/env node
/**
 * Read-only post-deploy smoke test against production hosting, callable
 * functions and public RTDB config.
 *
 * Usage: node scripts/prod/smoke.mjs --project lecoursville [--url https://lecoursville.com]
 */

import {
  banner,
  normalizeProject,
  printHelp,
  usageError,
} from './lib.mjs';

const HELP = `
Usage: node scripts/prod/smoke.mjs --project <prod|dev> [options]

Options:
  --project <name>   prod, production, lecoursville, dev, or lecoursville-dev
  --url <origin>     hosting origin (default https://lecoursville.com)
  --help             show this help

Read-only. Performs HTTP GET and POST probes only.
`;

const TAG = '[prod-smoke]';
const DEEP_ROUTES = ['/signin', '/people', '/photos/album-1/slideshow', '/family-trees/archive-1'];

function parseArgs(argv) {
  const opts = { project: null, url: 'https://lecoursville.com' };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') printHelp(HELP);
    if (arg === '--project') {
      opts.project = argv[++i];
      if (!opts.project) usageError('--project needs a value', HELP);
    } else if (arg === '--url') {
      opts.url = argv[++i];
      if (!opts.url) usageError('--url needs a value', HELP);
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

async function get(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  return { res, text };
}

function record(results, ok, name, detail) {
  results.push({ ok, name, detail });
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const project = opts.project;
  const base = opts.url.replace(/\/$/, '');
  const results = [];

  banner({
    title: 'Production smoke test',
    mode: 'READ-ONLY',
    project: `${project.key} (${project.id})`,
    extra: [`Origin: ${base}`],
  });

  try {
    const root = await get(`${base}/`);
    record(
      results,
      root.res.status === 200 && /text\/html/i.test(root.res.headers.get('content-type') ?? ''),
      'GET /',
      `status=${root.res.status} content-type=${root.res.headers.get('content-type') ?? '(none)'}`,
    );

    const index = await get(`${base}/index.html`);
    const cacheControl = index.res.headers.get('cache-control') ?? '';
    record(
      results,
      index.res.status === 200 && /no-cache/i.test(cacheControl),
      'GET /index.html',
      `status=${index.res.status} cache-control=${cacheControl || '(none)'}`,
    );

    const app = await get(`${base}/app.html`);
    const appCacheControl = app.res.headers.get('cache-control') ?? '';
    record(
      results,
      app.res.status === 200 && /no-cache/i.test(appCacheControl),
      'GET /app.html',
      `status=${app.res.status} cache-control=${appCacheControl || '(none)'}`,
    );

    const signin = await get(`${base}/signin`);
    const mainMatch = signin.text.match(/main[^"'\s>]*\.js/);
    if (!mainMatch) {
      record(results, false, 'GET main bundle', 'no main*.js reference found in /signin');
    } else {
      const mainUrl = new URL(mainMatch[0], `${base}/`).href;
      const main = await get(mainUrl);
      record(results, main.res.status === 200, 'GET main bundle', `${mainUrl} status=${main.res.status}`);
    }

    for (const route of DEEP_ROUTES) {
      const probe = await get(`${base}${route}`);
      record(
        results,
        probe.res.status === 200 && /text\/html/i.test(probe.res.headers.get('content-type') ?? ''),
        `GET ${route}`,
        `status=${probe.res.status} content-type=${probe.res.headers.get('content-type') ?? '(none)'}`,
      );
    }

    const callableUrl = `https://us-central1-${project.id}.cloudfunctions.net/getPublicAlbum`;
    try {
      const res = await fetch(callableUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: {} }),
        signal: AbortSignal.timeout(20000),
      });
      const text = await res.text();
      let json = false;
      try {
        JSON.parse(text);
        json = true;
      } catch {
        json = false;
      }
      const ok = res.status !== 404 && (res.status === 400 || res.status === 200) && json;
      record(results, ok, 'Callable getPublicAlbum', `status=${res.status} json=${json}`);
    } catch (err) {
      record(results, false, 'Callable getPublicAlbum', `request failed: ${err.message}`);
    }

    try {
      const res = await fetch(`${project.databaseURL}/features.json`, {
        signal: AbortSignal.timeout(20000),
      });
      const text = await res.text();
      let json = false;
      try {
        JSON.parse(text);
        json = true;
      } catch {
        json = false;
      }
      record(results, res.status === 200 && json, 'Public features.json', `status=${res.status} json=${json}`);
    } catch (err) {
      record(results, false, 'Public features.json', `request failed: ${err.message}`);
    }
  } catch (err) {
    record(results, false, 'Smoke run', err.message);
  }

  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'} — ${result.name}: ${result.detail}`);
  }
  const failed = results.filter((result) => !result.ok).length;
  console.log('');
  console.log(`${TAG} ${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`${TAG} FAILED: ${err.message}`);
  process.exit(1);
});
