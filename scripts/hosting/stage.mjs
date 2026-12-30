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
  },
  dev: {
    robots: 'noindex, noimageindex',
    origin: 'https://lecoursville-dev.web.app/',
  },
};

function configFor(env) {
  const config = ENVS[env];
  if (!config) {
    throw new Error(`unknown hosting env "${env}" (expected prod or dev)`);
  }
  return config;
}

function defaultDistDir() {
  for (const candidate of ['dist/lecoursville/browser', 'dist/lecoursville']) {
    const dir = join(REPO_ROOT, candidate);
    if (existsSync(dir)) return dir;
  }
  return null;
}

function renderLanding(config) {
  const template = readFileSync(join(HOSTING_DIR, 'landing.html'), 'utf8');
  const landing = template
    .replaceAll('{{ROBOTS}}', config.robots)
    .replaceAll('{{ORIGIN}}', config.origin);
  if (landing.includes('{{')) {
    throw new Error('unresolved {{ placeholder remains in landing.html template');
  }
  return landing;
}

function prodRobots() {
  return readFileSync(join(HOSTING_DIR, ENVS.prod.robotsFile), 'utf8');
}

export function stageHosting(env, distDir = defaultDistDir()) {
  const config = configFor(env);
  if (!distDir || !existsSync(distDir)) {
    throw new Error('build output not found (looked in dist/lecoursville/browser and dist/lecoursville)');
  }

  writeFileSync(join(distDir, 'index.html'), renderLanding(config));

  const robotsPath = join(distDir, 'robots.txt');
  if (env === 'prod') {
    writeFileSync(robotsPath, prodRobots());
  } else {
    rmSync(robotsPath, { force: true });
  }

  return { env, distDir };
}

export function validateStaged(env, distDir = defaultDistDir()) {
  const config = configFor(env);
  if (!distDir || !existsSync(distDir)) {
    throw new Error('build output not found (looked in dist/lecoursville/browser and dist/lecoursville)');
  }

  const indexPath = join(distDir, 'index.html');
  if (!existsSync(indexPath)) {
    throw new Error(`staged output missing index.html in ${distDir}`);
  }
  const index = readFileSync(indexPath, 'utf8');
  const expected = renderLanding(config);
  if (index.includes('{{')) {
    throw new Error('staged index.html still contains an unresolved {{ placeholder');
  }
  if (index !== expected) {
    throw new Error(`staged index.html does not match the ${env} landing`);
  }

  const robotsPath = join(distDir, 'robots.txt');
  if (env === 'prod') {
    if (!existsSync(robotsPath)) {
      throw new Error('staged prod output is missing robots.txt');
    }
    if (readFileSync(robotsPath, 'utf8') !== prodRobots()) {
      throw new Error('staged prod robots.txt does not match robots.prod.txt');
    }
  } else if (existsSync(robotsPath)) {
    throw new Error('staged dev output must not contain robots.txt');
  }

  if (existsSync(join(distDir, 'sitemap.xml'))) {
    throw new Error(`staged ${env} output must not contain sitemap.xml`);
  }

  return { env, distDir };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const env = process.argv[2];
  const check = process.argv.includes('--check');
  if (!env || !ENVS[env]) {
    console.error('Usage: node scripts/hosting/stage.mjs <prod|dev> [--check]');
    process.exit(1);
  }
  try {
    const result = check ? validateStaged(env) : stageHosting(env);
    console.log(`Staged hosting OK (${env}) in ${result.distDir}`);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}
