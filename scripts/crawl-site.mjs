#!/usr/bin/env node
/**
 * One-off archival crawler: logs in (or restores a saved session), follows
 * same-origin links breadth-first, and saves each page as a self-contained
 * static HTML file (SingleFile), optionally a full-page PNG.
 *
 * Usage: node scripts/crawl-site.mjs
 * Config via CRAWL_PROFILE, CRAWL_BASE_URL, CRAWL_MAX_PAGES, CRAWL_OUT_DIR,
 * CRAWL_AUTH_STATE, CRAWL_FORMAT, CRAWL_INCLUDE_ADMIN (1 adds /admin),
 * plus LECOURSVILLE_EMAIL / LECOURSVILLE_PASSWORD for unattended login.
 */

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getScriptSource,
  getHookScriptSource,
  getZipScriptSource,
} from 'single-file-cli/lib/single-file-script.js';

const PROFILE = process.env.CRAWL_PROFILE || 'default';
const BASE_URL = process.env.CRAWL_BASE_URL || 'https://lecoursville.com';
const MAX_PAGES = Number(process.env.CRAWL_MAX_PAGES) || 80;
const AUTH_STATE = process.env.CRAWL_AUTH_STATE || `.crawl-auth-${PROFILE}.json`;
const OUT_DIR = process.env.CRAWL_OUT_DIR || `snapshots/${localDate()}/${PROFILE}`;
const FORMAT = process.env.CRAWL_FORMAT || 'html';
const WANT_HTML = FORMAT === 'html' || FORMAT === 'both';
const WANT_PNG = FORMAT === 'png' || FORMAT === 'both';

function localDate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Strip query and hash so SPA routes dedupe to one page each.
function normalize(raw, base) {
  const u = new URL(raw, base);
  u.hash = '';
  u.search = '';
  return u;
}

function slugFor(pathname) {
  if (pathname === '/' || pathname === '') return 'index';
  return pathname.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'index';
}

// Same-origin under the base path, minus the auth action landing page.
function inScope(u, base) {
  return (
    u.origin === base.origin &&
    u.pathname.startsWith(base.pathname) && // '/' for production; kept for path-prefixed deploys
    u.pathname !== '/auth/action'
  );
}

async function settle(page) {
  await page
    .waitForSelector('#lecoursville-navbar-links', { state: 'attached', timeout: 15000 })
    .catch(() => {}); // app shell is absent on bare layouts
  await page.waitForTimeout(1500); // let Firebase data paint
}

// Nav items are <button>s, so follow them by clicking and recording where each lands.
async function discoverNav(page, containerSelector, base) {
  const found = new Set();
  const start = new URL('/signin', base).href;
  await page.goto(start, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page);
  const selector = `${containerSelector} button, ${containerSelector} a[href]`;
  const count = await page.locator(selector).count();
  for (let i = 0; i < count; i += 1) {
    try {
      await page.locator(selector).nth(i).click({ timeout: 5000 });
    } catch {
      continue; // minimalist: DOM re-render/removal mid-loop skips this item
    }
    await page.waitForTimeout(400);
    const u = normalize(page.url(), base);
    if (inScope(u, base)) found.add(u.href);
    await page.goto(start, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await settle(page);
  }
  return found;
}

// Wait until the human has signed in: the app leaves '/signin' and caches the user.
function waitForLogin(page) {
  return page.waitForFunction(
    () => {
      if (location.pathname !== '/signin') return true;
      try {
        return !!JSON.parse(localStorage.getItem('user') || 'null')?.id;
      } catch {
        return false;
      }
    },
    null,
    { timeout: 600000 },
  );
}

// Log in with the testids, waiting for the post-login navigation off '/signin'.
async function login(page) {
  await page.goto(new URL('/signin', BASE_URL).href, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.fill('[data-testid=auth-email]', process.env.LECOURSVILLE_EMAIL);
  await page.fill('[data-testid=auth-password]', process.env.LECOURSVILLE_PASSWORD);
  await page.click('[data-testid=auth-submit]');
  await page.waitForFunction(() => location.pathname !== '/signin', { timeout: 30000 });
}

// Rewrite hrefs pointing at captured pages to the local saved filenames.
function rewriteLinks(file, pageUrl, byUrl) {
  const html = readFileSync(resolve(OUT_DIR, file), 'utf8');
  const rewrite = (href) => {
    const raw = href.trim();
    if (!raw || raw.startsWith('#') || /^(javascript|mailto|tel):/i.test(raw)) return href;
    let u;
    try {
      u = normalize(raw, pageUrl);
    } catch {
      return href;
    }
    if (u.origin !== new URL(pageUrl).origin) return href;
    return byUrl.get(u.href) || href;
  };
  const next = html.replace(/href=(["'])(.*?)\1/gi, (match, quote, href) => {
    const out = rewrite(href);
    return out === href ? match : `href=${quote}${out}${quote}`;
  });
  writeFileSync(resolve(OUT_DIR, file), next);
}

// Clickable table of contents: the live nav is <button>-based, so its links go
// inert once scripts are stripped. start.html is the reliable way to browse.
function writeStartIndex(manifest) {
  const rows = manifest
    .filter((e) => e.html)
    .map((e) => `<li><a href="${e.html}">${e.url}</a></li>`)
    .join('\n');
  writeFileSync(
    resolve(OUT_DIR, 'start.html'),
    `<!doctype html><meta charset="utf-8"><title>LeCoursville ${PROFILE} snapshots</title>` +
      `<h1>LeCoursville — ${PROFILE}</h1><p>${manifest.length} pages</p><ul>\n${rows}\n</ul>`,
  );
}

async function captureHtml(page) {
  const data = await page.evaluate(
    async (options) => await globalThis.singlefile.getPageData(options),
    {
      zipScript: getZipScriptSource(),
      blockScripts: true,
      compressHTML: false,
    },
  );
  if (!data || typeof data.content !== 'string') throw new Error('SingleFile returned no content');
  return data.content;
}

async function crawl(context) {
  mkdirSync(resolve(OUT_DIR), { recursive: true });

  const base = normalize(BASE_URL, BASE_URL);
  const page = await context.newPage();

  const queue = [base.href];
  const queued = new Set(queue);
  const visited = new Set();
  const manifest = [];
  const byUrl = new Map();
  let index = 0;
  let singleFileFailed = false;

  try {
    const seeds = await discoverNav(page, '#lecoursville-navbar-links', base);
    // The admin sidebar renders real <a href> anchors, so BFS finds subroutes from here.
    if (process.env.CRAWL_INCLUDE_ADMIN === '1') seeds.add(`${base.origin}/admin`);
    for (const seed of seeds) {
      if (!inScope(new URL(seed), base) || queued.has(seed)) continue;
      queued.add(seed);
      queue.push(seed);
    }
  } catch (err) {
    console.warn(`[crawl] nav discovery failed: ${err.message}`);
  }

  try {
    while (queue.length && index < MAX_PAGES) {
      const url = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);
      index += 1;

      const entry = { url, file: null, html: null, title: '', status: 'ok', capturedAt: new Date().toISOString() };
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await settle(page);

        const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
        for (const href of hrefs) {
          if (!href) continue;
          const u = normalize(href, page.url());
          if (!inScope(u, base) || visited.has(u.href) || queued.has(u.href)) continue;
          queued.add(u.href);
          queue.push(u.href);
        }

        entry.title = await page.title();
        const slug = `${String(index).padStart(3, '0')}-${slugFor(new URL(url).pathname)}`;

        if (WANT_HTML) {
          const file = `${slug}.html`;
          try {
            writeFileSync(resolve(OUT_DIR, file), await captureHtml(page));
            entry.html = file;
            byUrl.set(normalize(url, BASE_URL).href, file);
          } catch (err) {
            singleFileFailed = true;
            writeFileSync(resolve(OUT_DIR, file), await page.content());
            entry.html = file;
            byUrl.set(normalize(url, BASE_URL).href, file);
            entry.htmlFallback = err.message;
            console.warn(`[crawl] SingleFile failed on ${url}, saved static DOM: ${err.message}`);
          }
        }

        if (WANT_PNG) {
          entry.file = `${slug}.png`;
          await page.screenshot({ path: resolve(OUT_DIR, entry.file), fullPage: true });
        }
      } catch (err) {
        entry.status = 'error';
        entry.error = err.message;
        console.warn(`[crawl] error on ${url}: ${err.message}`);
      }
      manifest.push(entry);

      await page.waitForTimeout(500); // politeness between pages
    }

    if (WANT_HTML) {
      for (const entry of manifest) {
        if (entry.status !== 'ok' || !entry.html) continue;
        rewriteLinks(entry.html, entry.url, byUrl);
      }
    }
  } finally {
    await page.close();
  }

  if (queue.length) {
    console.log(`[crawl] reached CRAWL_MAX_PAGES=${MAX_PAGES}; stopped, ${queue.length} URL(s) skipped.`);
  }

  writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  writeStartIndex(manifest);

  if (singleFileFailed) {
    console.warn('[crawl] WARNING: SingleFile injection failed on at least one page; those pages are static DOM without inlined assets.');
  }

  const ok = manifest.filter((m) => m.status === 'ok').length;
  const errors = manifest.length - ok;
  console.log(`[crawl] pages captured: ${ok}, errors: ${errors}, output: ${resolve(OUT_DIR)}`);
}

async function main() {
  const hasCreds = Boolean(process.env.LECOURSVILLE_EMAIL && process.env.LECOURSVILLE_PASSWORD);
  const hasState = existsSync(AUTH_STATE);
  const headless = hasState || hasCreds;

  const browser = await chromium.launch({
    headless,
    args: ['--disable-web-security'], // lets SingleFile fetch cross-origin assets
  });

  try {
    const context = await browser.newContext(
      hasState ? { storageState: AUTH_STATE } : {},
    );

    try {
      if (!hasState) {
        const page = await context.newPage();
        try {
          if (hasCreds) {
            await login(page);
          } else {
            await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
            process.stderr.write(
              `Log in as the '${PROFILE}' account in the browser window; the crawl starts automatically once you're signed in.\n`,
            );
            await waitForLogin(page);
          }
        } finally {
          await page.close();
        }
        await context.storageState({ path: AUTH_STATE, indexedDB: true });
      }

      // Inject SingleFile into every page navigated in this same context.
      await context.addInitScript({ content: getHookScriptSource() });
      await context.addInitScript({
        content: await getScriptSource({}, 'window.singlefile = singlefile;'),
      });

      await crawl(context);
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(`[crawl] fatal: ${err.message}`);
  process.exit(1);
});
