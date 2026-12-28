#!/usr/bin/env node
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOSTING_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HOSTING_DIR, '../..');

const ENVS = {
  prod: {
    robots: 'index, noimageindex',
    origin: 'https://lecoursville.com/',
    robotsFile: 'robots.prod.txt',
    sitemap: true,
  },
  dev: {
    robots: 'noindex, noimageindex',
    origin: 'https://lecoursville-dev.web.app/',
    robotsFile: 'robots.dev.txt',
    sitemap: false,
  },
};

function defaultDistDir() {
  for (const candidate of ['dist/lecoursville/browser', 'dist/lecoursville']) {
    const dir = join(REPO_ROOT, candidate);
    if (existsSync(dir)) return dir;
  }
  return null;
}

export function stageHosting(env, distDir = defaultDistDir()) {
  const config = ENVS[env];
  if (!config) {
    throw new Error(`unknown hosting env "${env}" (expected prod or dev)`);
  }
  if (!distDir || !existsSync(distDir)) {
    throw new Error('build output not found (looked in dist/lecoursville/browser and dist/lecoursville)');
  }

  const template = readFileSync(join(HOSTING_DIR, 'landing.html'), 'utf8');
  const landing = template
    .replaceAll('{{ROBOTS}}', config.robots)
    .replaceAll('{{ORIGIN}}', config.origin);
  if (landing.includes('{{')) {
    throw new Error('unresolved {{ placeholder remains in landing.html template');
  }
  writeFileSync(join(distDir, 'index.html'), landing);
  rmSync(join(distDir, 'landing.html'), { force: true });
  writeFileSync(
    join(distDir, 'robots.txt'),
    readFileSync(join(HOSTING_DIR, config.robotsFile), 'utf8'),
  );

  const sitemap = join(distDir, 'sitemap.xml');
  if (config.sitemap) {
    writeFileSync(sitemap, readFileSync(join(HOSTING_DIR, 'sitemap.xml'), 'utf8'));
  } else {
    rmSync(sitemap, { force: true });
  }

  return { env, distDir };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const env = process.argv[2];
  if (!env || !ENVS[env]) {
    console.error('Usage: node scripts/hosting/stage.mjs <prod|dev>');
    process.exit(1);
  }
  try {
    const result = stageHosting(env);
    console.log(`Staged hosting (${env}) in ${result.distDir}`);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}
