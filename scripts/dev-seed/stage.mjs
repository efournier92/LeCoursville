#!/usr/bin/env node
/**
 * Stages the curated dev-seed media outside git for human license review and
 * later GUI or scripted upload. Runs entirely offline from Firebase.
 *
 * Usage:
 *   npm run seed:dev:stage             # download into tmp/public-domain-media
 *   npm run seed:dev:stage -- --force  # replace an unmarked non-empty output dir
 */
import {
  existsSync, mkdirSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { downloadAll } from './downloader.mjs';
import { buildManifest, PROJECT } from './manifest.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..');
export const DEFAULT_OUTPUT_DIR = join(REPO_ROOT, 'tmp', 'public-domain-media');
export const STAGE_MARKER = '.dev-seed-staging.json';

function cell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function stripBuffer(asset) {
  const { buffer, ...rest } = asset;
  return rest;
}

function serializeAssets(assets) {
  return {
    videos: (assets.videos ?? []).map(stripBuffer),
    audioAlbums: (assets.audioAlbums ?? []).map((album) => {
      const { tracks, ...meta } = album;
      return { ...meta, tracks: (tracks ?? []).map(stripBuffer) };
    }),
    photoAlbums: (assets.photoAlbums ?? []).map((album) => {
      const { photos, ...meta } = album;
      return { ...meta, photos: (photos ?? []).map(stripBuffer) };
    }),
  };
}

export function countAssets(assets) {
  const audioAlbums = assets.audioAlbums ?? [];
  const photoAlbums = assets.photoAlbums ?? [];
  return {
    videos: (assets.videos ?? []).length,
    audioAlbums: audioAlbums.length,
    audioTracks: audioAlbums.reduce((total, album) => total + (album.tracks?.length ?? 0), 0),
    photoAlbums: photoAlbums.length,
    photos: photoAlbums.reduce((total, album) => total + (album.photos?.length ?? 0), 0),
  };
}

export function renderLedger(assets, generatedAt = new Date().toISOString()) {
  const counts = countAssets(assets);
  const lines = [
    '# Dev Seed Public Domain Media Ledger',
    '',
    `Generated: ${generatedAt}`,
    '',
    'Sign-off status: PENDING HUMAN REVIEW before the first dev seed upload or run.',
    '',
    `Staged assets: ${counts.videos} videos, ${counts.audioAlbums} audio albums with `
      + `${counts.audioTracks} tracks, ${counts.photoAlbums} photo albums with ${counts.photos} photos.`,
    '',
    'Every staged file is public domain or CC0. Internet Archive items are checked '
      + 'against their published md5 and byte length when staged. Cleveland Museum '
      + 'of Art Open Access items are CC0 and record their resolved digest.',
    '',
    '## Videos',
    '',
    '| Title | Date | Creator | Identifier | Source Url | License | Attribution | Bytes | Md5 | Sha 256 |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const video of assets.videos ?? []) {
    lines.push(
      `| ${cell(video.title)} | ${cell(video.date)} | ${cell(video.creator)} `
        + `| ${cell(video.identifier)} | ${cell(video.sourceUrl)} | ${cell(video.license)} `
        + `| ${cell(video.attribution)} | ${video.bytes} | ${cell(video.md5)} | ${cell(video.sha256)} |`,
    );
  }
  lines.push('', '## Audio Albums', '');
  for (const album of assets.audioAlbums ?? []) {
    lines.push(`### ${album.title}`, '');
    lines.push(
      `Album: ${album.artist}, ${album.date}, folder ${album.folderName}.`,
      '',
      '| Title | Artist | Date | Identifier | Source Url | License | Attribution | Bytes | Md5 | Sha 256 |',
      '|---|---|---|---|---|---|---|---|---|---|',
    );
    for (const track of album.tracks ?? []) {
      lines.push(
        `| ${cell(track.title)} | ${cell(track.artist)} | ${cell(track.date)} `
          + `| ${cell(track.identifier)} | ${cell(track.sourceUrl)} | ${cell(track.license)} `
          + `| ${cell(track.attribution)} | ${track.bytes} | ${cell(track.md5)} | ${cell(track.sha256)} |`,
      );
    }
    lines.push('');
  }
  lines.push('## Photo Albums', '');
  for (const album of assets.photoAlbums ?? []) {
    lines.push(`### ${album.title}`, '');
    lines.push(
      `Album folder ${album.folderName}.`,
      '',
      '| Title | Creator | Date | Accession | Location | Source Url | License | Attribution | Bytes | Sha 256 |',
      '|---|---|---|---|---|---|---|---|---|---|',
    );
    for (const photo of album.photos ?? []) {
      lines.push(
        `| ${cell(photo.title)} | ${cell(photo.creator)} | ${cell(photo.creationDate)} `
          + `| ${cell(photo.identifier)} | ${cell(photo.location ?? '')} `
          + `| ${cell(photo.sourceUrl)} | ${cell(photo.license)} | ${cell(photo.attribution)} `
          + `| ${photo.bytes} | ${cell(photo.sha256)} |`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function prepareOutputDir(outDir, { force = false } = {}) {
  if (existsSync(outDir)) {
    const entries = readdirSync(outDir);
    if (entries.length > 0) {
      const marked = entries.includes(STAGE_MARKER);
      if (!marked && !force) {
        throw new Error(
          `refusing to replace unmarked non-empty directory ${outDir}; pass --force`,
        );
      }
      rmSync(outDir, { recursive: true, force: true });
    }
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, STAGE_MARKER),
    `${JSON.stringify({ marker: STAGE_MARKER, createdAt: new Date().toISOString() }, null, 2)}\n`,
  );
}

export async function stage(argv = process.argv.slice(2), deps = {}) {
  const outIndex = argv.indexOf('--out');
  const outDir = outIndex !== -1 && argv[outIndex + 1] ? argv[outIndex + 1] : DEFAULT_OUTPUT_DIR;
  const force = argv.includes('--force');
  const download = deps.downloadAll ?? downloadAll;

  prepareOutputDir(outDir, { force });
  const manifest = buildManifest();
  const assets = await download(manifest.assetSources, outDir);

  const stagedAt = new Date().toISOString();
  const serialized = serializeAssets(assets);
  const manifestDocument = {
    project: PROJECT,
    generatedAt: stagedAt,
    counts: countAssets(assets),
    assets: serialized,
  };
  writeFileSync(join(outDir, 'MANIFEST.json'), `${JSON.stringify(manifestDocument, null, 2)}\n`);
  writeFileSync(join(outDir, 'LICENSE_LEDGER.md'), renderLedger(assets, stagedAt));
  return { outDir, counts: manifestDocument.counts };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  stage().then(({ outDir, counts }) => {
    console.log(`[seed:dev:stage] staged ${JSON.stringify(counts)} into ${outDir}`);
  }).catch((error) => {
    console.error(`[seed:dev:stage] FAILED: ${error.message}`);
    process.exit(1);
  });
}
