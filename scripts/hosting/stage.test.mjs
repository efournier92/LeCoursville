import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stageHosting, validateStaged } from './stage.mjs';

const PROD_ROBOTS = 'User-agent: *\nAllow: /\n\nUser-agent: Googlebot-Image\nDisallow: /\n';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'lecoursville-hosting-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('prod stage writes indexable landing and prod robots', () => {
  withTempDir((dir) => {
    stageHosting('prod', dir);

    const landing = readFileSync(join(dir, 'index.html'), 'utf8');
    assert.match(landing, /<meta name="robots" content="index, noimageindex"/);
    assert.match(landing, /<link rel="canonical" href="https:\/\/lecoursville\.com\/"/);
    assert.match(landing, /"url": "https:\/\/lecoursville\.com\/"/);
    assert.doesNotMatch(landing, /\{\{/);
    assert.match(landing, /location\.replace\('\/signin'\)/);
    assert.match(landing, /localStorage\.getItem\('user'\)/);
    assert.doesNotMatch(landing, /<script[^>]*\bsrc=/);

    assert.equal(readFileSync(join(dir, 'robots.txt'), 'utf8'), PROD_ROBOTS);
    assert.ok(!existsSync(join(dir, 'sitemap.xml')));

    assert.deepEqual(validateStaged('prod', dir), { env: 'prod', distDir: dir });

    writeFileSync(join(dir, 'index.html'), '<tampered/>');
    assert.throws(() => validateStaged('prod', dir));
  });
});

test('dev stage writes noindex landing and removes stale robots.txt', () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, 'robots.txt'), 'Stale: true\n');
    stageHosting('dev', dir);

    const landing = readFileSync(join(dir, 'index.html'), 'utf8');
    assert.match(landing, /<meta name="robots" content="noindex, noimageindex"/);
    assert.match(landing, /<link rel="canonical" href="https:\/\/lecoursville-dev\.web\.app\/"/);
    assert.doesNotMatch(landing, /\{\{/);

    assert.ok(!existsSync(join(dir, 'robots.txt')));
    assert.ok(!existsSync(join(dir, 'sitemap.xml')));

    assert.deepEqual(validateStaged('dev', dir), { env: 'dev', distDir: dir });
  });
});
