/**
 * Asset downloader for the dev seed (UI-008). Resolves public-domain assets
 * from Internet Archive and the Library of Congress into a gitignored cache,
 * verifying the provider checksum when one is published.
 *
 * This module runs only on an explicit dev seed. The e2e gate never imports
 * it and never downloads anything.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const IA_SEARCH = 'https://archive.org/advancedsearch.php';
const IA_METADATA = 'https://archive.org/metadata/';
const IA_DOWNLOAD = 'https://archive.org/download/';
const LOC_SEARCH = 'https://www.loc.gov/';

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const md5 = (buffer) => createHash('md5').update(buffer).digest('hex');
const sha1 = (buffer) => createHash('sha1').update(buffer).digest('hex');

async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`GET ${url} -> HTTP ${response.status}`);
  }
  return response.json();
}

async function fetchBytes(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`GET ${url} -> HTTP ${response.status}`);
  }
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') ?? '',
  };
}

function extOf(name) {
  return extname(String(name ?? '')).toLowerCase();
}

function expectedContentPrefix(kind) {
  if (kind === 'videos') return 'video/';
  if (kind === 'audio') return 'audio/';
  return 'image/';
}

async function resolveCuratedItem(item, kind, cacheRoot, folderName) {
  if (kind === 'photos' && item.shareLicenseStatus !== 'CC0') {
    throw new Error(`refusing non-CC0 artwork ${item.identifier}: ${item.shareLicenseStatus}`);
  }
  const { buffer, contentType } = await fetchBytes(item.sourceUrl);
  const normalizedType = String(contentType).toLowerCase();
  if (!normalizedType.startsWith(expectedContentPrefix(kind))) {
    throw new Error(
      `unexpected content type for ${item.identifier}: "${contentType}", `
        + `expected ${expectedContentPrefix(kind)}*`,
    );
  }
  if (item.md5) {
    verifyArchiveChecksum({ name: item.fileName ?? item.identifier, md5: item.md5 }, buffer);
  }
  if (item.bytes !== undefined && buffer.length !== item.bytes) {
    throw new Error(
      `byte length mismatch for ${item.identifier}: expected ${item.bytes}, got ${buffer.length}`,
    );
  }
  const dir = folderName ? join(cacheRoot, kind, folderName) : join(cacheRoot, kind);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, item.fileName);
  writeFileSync(path, buffer);
  return {
    ...item,
    path,
    buffer,
    bytes: buffer.length,
    contentType,
    sha256: sha256(buffer),
  };
}

async function resolveCurated(className, source, cacheRoot) {
  if (className === 'videos') {
    const videos = [];
    for (const item of source.items) {
      videos.push(await resolveCuratedItem(item, 'videos', cacheRoot));
    }
    return videos;
  }
  const isAudio = className === 'audioAlbums';
  const kind = isAudio ? 'audio' : 'photos';
  const itemsKey = isAudio ? 'tracks' : 'photos';
  const albums = [];
  for (const album of source.albums) {
    const { items, ...meta } = album;
    const resolved = [];
    for (const item of items) {
      resolved.push(await resolveCuratedItem(item, kind, cacheRoot, album.folderName));
    }
    albums.push({ ...meta, [itemsKey]: resolved });
  }
  return albums;
}

function cacheFile(cacheRoot, className, index, extension) {
  const dir = join(cacheRoot, className);
  mkdirSync(dir, { recursive: true });
  return join(dir, `${String(index + 1).padStart(2, '0')}${extension}`);
}

export function verifyArchiveChecksum(file, buffer) {
  if (file.md5 && md5(buffer) !== String(file.md5).toLowerCase()) {
    throw new Error(`checksum mismatch for ${file.name}: md5`);
  }
  if (file.sha1 && sha1(buffer) !== String(file.sha1).toLowerCase()) {
    throw new Error(`checksum mismatch for ${file.name}: sha1`);
  }
  if (!file.md5 && !file.sha1) {
    throw new Error(`no published checksum for ${file.name}; refusing an unverified download`);
  }
}

async function resolveInternetArchive(source, className, cacheRoot) {
  const extensions = source.extensions ?? [];
  const search = `${IA_SEARCH}?q=${encodeURIComponent(source.query)}`
    + `&fl%5B%5D=identifier&fl%5B%5D=title`
    + `&rows=${Math.max(source.want * 4, 40)}&output=json`;
  const data = await fetchJson(search);
  const docs = data?.response?.docs ?? [];
  const assets = [];
  for (const doc of docs) {
    if (assets.length >= source.want) {
      break;
    }
    const metadata = await fetchJson(`${IA_METADATA}${encodeURIComponent(doc.identifier)}`);
    const files = metadata?.files ?? [];
    const extensionRank = (name) => (extOf(name) === '.mp4' ? 0 : 1);
    const file = files
      .filter((entry) => extensions.includes(extOf(entry.name)))
      .filter((entry) => Number(entry.size) > 0)
      .sort((a, b) => extensionRank(a.name) - extensionRank(b.name)
        || Number(a.size) - Number(b.size))[0];
    if (!file) {
      continue;
    }
    const encodedPath = String(file.name).split('/').map(encodeURIComponent).join('/');
    const { buffer, contentType } = await fetchBytes(
      `${IA_DOWNLOAD}${encodeURIComponent(doc.identifier)}/${encodedPath}`,
    );
    verifyArchiveChecksum(file, buffer);
    const path = cacheFile(cacheRoot, className, assets.length, extOf(file.name));
    writeFileSync(path, buffer);
    assets.push({
      identifier: doc.identifier,
      title: doc.title ?? file.name,
      sourceUrl: `${IA_DOWNLOAD}${encodeURIComponent(doc.identifier)}/${encodedPath}`,
      license: source.license,
      attribution: source.attribution,
      contentType,
      bytes: buffer.length,
      sha256: sha256(buffer),
      path,
      buffer,
    });
  }
  if (assets.length < source.want) {
    throw new Error(
      `source "${source.query}" yielded ${assets.length}/${source.want} verified assets`,
    );
  }
  return assets;
}

async function resolveLibraryOfCongress(source, className, cacheRoot) {
  const search = `${LOC_SEARCH}${source.searchPath}/?q=${encodeURIComponent(source.query)}`
    + `&fo=json&c=${Math.max(source.want * 3, 30)}`;
  const data = await fetchJson(search);
  const results = data?.content?.results ?? [];
  const assets = [];
  for (const result of results) {
    if (assets.length >= source.want) {
      break;
    }
    if (result.access_restricted === true) {
      continue;
    }
    const imageUrl = String(result.image_url?.[0] ?? '').split('#')[0];
    if (!imageUrl) {
      continue;
    }
    const { buffer, contentType } = await fetchBytes(imageUrl);
    if (!contentType.startsWith('image/')) {
      continue;
    }
    // Library of Congress publishes no canonical checksum per derivative, so
    // these assets stay unverified and record their resolved digest only.
    const path = cacheFile(cacheRoot, className, assets.length, extOf(imageUrl) || '.jpg');
    writeFileSync(path, buffer);
    assets.push({
      identifier: String(result.id ?? result.url ?? imageUrl),
      title: result.title ?? 'Library of Congress image',
      sourceUrl: imageUrl,
      license: source.license,
      attribution: source.attribution,
      contentType,
      bytes: buffer.length,
      sha256: sha256(buffer),
      path,
      buffer,
    });
  }
  if (assets.length < source.want) {
    throw new Error(
      `source "${source.query}" yielded ${assets.length}/${source.want} usable assets`,
    );
  }
  return assets;
}

/**
 * Resolves every asset class into the cache. Returns each asset with its
 * downloaded Buffer, so the caller uploads the exact verified bytes.
 */
export async function downloadAll(sources, cacheRoot) {
  const result = {};
  for (const [className, source] of Object.entries(sources)) {
    if (source.provider === 'curated') {
      result[className] = await resolveCurated(className, source, cacheRoot);
      continue;
    }
    result[className] = source.provider === 'library-of-congress'
      ? await resolveLibraryOfCongress(source, className, cacheRoot)
      : await resolveInternetArchive(source, className, cacheRoot);
  }
  return result;
}
