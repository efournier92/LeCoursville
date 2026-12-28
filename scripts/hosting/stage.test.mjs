import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stageHosting } from './stage.mjs';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'lecoursville-hosting-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('prod stage writes indexable landing, prod robots, and sitemap', () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, 'landing.html'), '<stale/>');
    stageHosting('prod', dir);
    assert.ok(!existsSync(join(dir, 'landing.html')));

    const landing = readFileSync(join(dir, 'index.html'), 'utf8');
    assert.match(landing, /<meta name="robots" content="index, noimageindex"/);
    assert.match(landing, /<link rel="canonical" href="https:\/\/lecoursville\.com\/"/);
    assert.match(landing, /"url": "https:\/\/lecoursville\.com\/"/);
    assert.doesNotMatch(landing, /\{\{/);

    const robots = readFileSync(join(dir, 'robots.txt'), 'utf8');
    assert.match(robots, /Googlebot-Image/);
    assert.match(robots, /Disallow: \//);
    assert.match(robots, /Sitemap: https:\/\/lecoursville\.com\/sitemap\.xml/);

    assert.ok(existsSync(join(dir, 'sitemap.xml')));
    const sitemap = readFileSync(join(dir, 'sitemap.xml'), 'utf8');
    assert.match(sitemap, /https:\/\/lecoursville\.com\//);
  });
});

test('dev stage writes noindex landing, dev robots, and removes stale sitemap', () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, 'sitemap.xml'), '<stale/>');
    writeFileSync(join(dir, 'landing.html'), '<stale/>');
    stageHosting('dev', dir);
    assert.ok(!existsSync(join(dir, 'landing.html')));

    const landing = readFileSync(join(dir, 'index.html'), 'utf8');
    assert.match(landing, /<meta name="robots" content="noindex, noimageindex"/);
    assert.match(landing, /<link rel="canonical" href="https:\/\/lecoursville-dev\.web\.app\/"/);
    assert.doesNotMatch(landing, /\{\{/);

    const robots = readFileSync(join(dir, 'robots.txt'), 'utf8');
    assert.match(robots, /User-agent: \*/);
    assert.match(robots, /Disallow: \//);
    assert.doesNotMatch(robots, /Googlebot-Image|Sitemap:/);

    assert.ok(!existsSync(join(dir, 'sitemap.xml')));
  });
});
