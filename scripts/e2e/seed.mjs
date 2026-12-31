#!/usr/bin/env node
/**
 * E2E seed: resets and populates the Firebase Emulator Suite with
 * deterministic data. Runs INSIDE `firebase emulators:exec` (all emulators up).
 *
 * RTDB and Auth writes go through the Admin SDK, which bypasses security
 * rules (the emulator now enforces database.rules.json). The Admin SDK reads
 * the emulator hosts from the environment `firebase emulators:exec` sets.
 *
 * Usage: node scripts/e2e/seed.mjs
 */

import { createRequire } from 'module';
// Resolve the Admin SDK from the functions package so no root dependency is added.
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
const { getAuth } = require('firebase-admin/auth');
const { getDatabase } = require('firebase-admin/database');
const { getStorage } = require('firebase-admin/storage');

const STORAGE_PORT = 9199;
const BUCKET = 'lecoursville-dev.appspot.com';

admin.initializeApp({
  projectId: 'lecoursville-dev',
  databaseURL: 'https://lecoursville-dev-default-rtdb.firebaseio.com',
});

const PASSWORD = 'E2e-pass-2026';

const USERS = [
  { email: 'admin@e2e.local', name: 'Admin User', roles: { user: true, admin: true } },
  { email: 'user@e2e.local', name: 'Regular User', roles: { user: true } },
  { email: 'other@e2e.local', name: 'Other User', roles: { user: true } },
  { email: 'staff@e2e.local', name: 'Staff Admin', roles: { user: true, admin: true } },
  // Sparse user for the loading-contract empty-state spec. Contacts and albums
  // are global nodes, so "zero data" is induced and restored by that spec.
  { email: 'sparse@e2e.local', name: 'Sparse User', roles: { user: true } },
];

const FEATURE_IDS = [
  'people', 'contacts', 'calendar', 'dynamicCalendarPrinter', 'songs', 'music', 'videos',
  'photos', 'enablePhotoAlbums', 'expressions', 'chat', 'googleSignIn',
];
// Existing features seed ON; the dynamic printer flag seeds OFF (legacy default).
const FEATURES_OFF_BY_DEFAULT = new Set(['chat', 'dynamicCalendarPrinter']);

async function ensureUser(email, name) {
  try {
    const user = await getAuth().createUser({ email, password: PASSWORD, displayName: name });
    return user.uid;
  } catch (err) {
    if (err.code === 'auth/email-already-exists') {
      const user = await getAuth().getUserByEmail(email);
      // A long-lived emulator keeps users across runs; reset the password so a
      // recovery test that changed it cannot leak into the next browser project.
      await getAuth().updateUser(user.uid, { password: PASSWORD });
      return user.uid;
    }
    throw err;
  }
}

// --- Fixtures --------------------------------------------------------------

import { buildFamilyTreeIndex, EXAMPLE_ARCHIVE, WOLF_ARCHIVE } from './seed-fixtures.mjs';


function pngBytes() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
}

// Distinct 1x1 JPEG thumbnail fixture, so e2e can prove tiles pick the thumb over the full PNG.
function jpegBytes() {
  return Buffer.from(
    '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
    'base64',
  );
}

// Tiny valid H.264 MP4s, embedded so the seed stays offline and deterministic.
const FIXTURE_MP4_B64 = 'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANKbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAnV0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHtbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABmG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVhzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAe/+EAFmdCwB7ZHsBEAAADAAQAAAMAUDxYuSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABaoAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAKAAAEAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAKAAAAAQAAADxzdHN6AAAAAAAAAAAAAAAKAAACgwAAAAkAAAAKAAAACQAAAAkAAAAJAAAACQAAAAkAAAAJAAAACQAAABRzdGNvAAAAAAAAAAEAAAN6AAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2My4xLjEwMgAAAAhmcmVlAAAC3W1kYXQAAAJxBgX//23cRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY1IHIzMjIyIGIzNTYwNWEgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDI1IC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MyBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgxOjB4MTExIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTAgd2VpZ2h0cD0wIGtleWludD0yNTAga2V5aW50X21pbj0xMCBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAAApliIQP8mKAAMPuAAAABUGaOB/qAAAABkGaVAf6gAAAAAVBmmA/1AAAAAVBmoA/1AAAAAVBmqA/1AAAAAVBmsA/1AAAAAVBmuA/1AAAAAVBmwA71AAAAAVBmyA31A==';
const FIXTURE_2_MP4_B64 = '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';

function fixtureMp4Bytes() {
  return Buffer.from(FIXTURE_MP4_B64, 'base64');
}

/** MPEG1 Layer III 128kbps 44.1kHz stereo frames; header only, silent body. */
function silentMp3Frames(count = 3) {
  const frameLength = Math.floor((144 * 128000) / 44100);
  const frame = Buffer.alloc(frameLength);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x00;
  return Buffer.concat(Array.from({ length: count }, () => frame));
}

/** ID3v2.3 tag with one APIC frame holding the PNG fixture, then silent frames. */
function id3CoverMp3Bytes() {
  const content = Buffer.concat([
    Buffer.from([0x00]), // ISO-8859-1 text encoding
    Buffer.from('image/png\0', 'latin1'),
    Buffer.from([0x03]), // front cover
    Buffer.from([0x00]), // empty description terminator
    pngBytes(),
  ]);
  const frameHeader = Buffer.alloc(10);
  frameHeader.write('APIC', 0, 'latin1');
  frameHeader.writeUInt32BE(content.length, 4);
  const frames = Buffer.concat([frameHeader, content]);
  const tagHeader = Buffer.alloc(10);
  tagHeader.write('ID3', 0, 'latin1');
  tagHeader[3] = 3;
  tagHeader[4] = 0;
  tagHeader[5] = 0;
  const size = frames.length;
  tagHeader[6] = (size >> 21) & 0x7f;
  tagHeader[7] = (size >> 14) & 0x7f;
  tagHeader[8] = (size >> 7) & 0x7f;
  tagHeader[9] = size & 0x7f;
  return Buffer.concat([tagHeader, frames, silentMp3Frames()]);
}

/** A valid empty zip: just the end-of-central-directory record. */
function zipBytes() {
  const buf = Buffer.alloc(22);
  buf.writeUInt32LE(0x06054b50, 0);
  return buf;
}

/** ~3.5s of 8kHz 8-bit mono silence, valid WAV. */
function wavBytes() {
  const sampleRate = 8000;
  // Long enough for the custom transport spec to observe elapsed seconds
  // advance before the track ends.
  const seconds = 3.5;
  const dataSize = sampleRate * seconds;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  // 8-bit PCM is unsigned, so 0x80 is the silence midpoint; zero-filling would be full-scale negative DC.
  buf.fill(0x80, 44);
  return buf;
}

/** Minimal valid single-page PDF (built with a real xref table). */
function pdfBytes() {
  const objects = [];
  objects[1] = '<</Type/Catalog/Pages 2 0 R>>';
  objects[2] = '<</Type/Pages/Kids[3 0 R]/Count 1>>';
  objects[3] = '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>';
  const stream = 'BT /F1 24 Tf 72 720 Td (E2E fixture PDF) Tj ET';
  objects[4] = `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`;
  objects[5] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>';

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i <= 5; i++) {
    offsets[i] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// --- Main ------------------------------------------------------------------

async function main() {
  const startedAt = Date.now();
  const out = [];

  // 1. Reset RTDB (Admin SDK bypasses rules; clears server-only nodes too).
  await getDatabase().ref().set(null);
  out.push('RTDB reset');

  // 2. Auth users.
  const localIds = {};
  for (const u of USERS) {
    localIds[u.email] = await ensureUser(u.email, u.name);
  }
  // Approval is mirrored into the auth token exactly as changeUserRole does it.
  for (const u of USERS) {
    await getAuth().setCustomUserClaims(localIds[u.email], {
      approved:
        u.roles?.user === true || u.roles?.admin === true || u.roles?.super === true,
      admin: u.roles?.admin === true || u.roles?.super === true,
    });
  }
  out.push(`auth users: ${USERS.length}`);

  // 3. Seed tree.
  const now = Date.now();
  // Non-calendar fixtures still stamp the current year. Calendar dates below are
  // absolute so calendar and print expectations hold in any month or year.
  const year = new Date().getFullYear();
  const T = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi);

  const adminUid = localIds['admin@e2e.local'];
  const userUid = localIds['user@e2e.local'];
  const otherUid = localIds['other@e2e.local'];
  const staffUid = localIds['staff@e2e.local'];
  const sparseUid = localIds['sparse@e2e.local'];

  const person = (id, first, last, birthday, extra = {}) => ({
    id,
    name: { firstGiven: first, firstPreferred: first, maiden: null, last, suffix: null },
    familyId: 'familyId' in extra ? extra.familyId : 'family-1',
    birthday: birthday ?? { year, month: month1, day: clampDay(day) },
    spouseId: extra.spouseId ?? null,
    anniversaryDate: extra.anniversaryDate ?? null,
    deathDate: extra.deathDate ?? null,
    emails: [{ address: `${first.toLowerCase()}@example.com`, label: null }],
    phones: [{ label: 'Home', number: '555-0101' }],
    addresses: [{
      id: null,
      full: `${first} ${last}`,
      street: '1 Main St',
      city: 'Austin',
      state: 'TX',
      zip: '78701',
      label: 'Home',
    }],
    directDescendent: false,
    generationNumber: extra.generationNumber ?? 1,
    parentIds: extra.parentIds ?? [],
    lineage: null,
    isLiving: extra.isLiving ?? true,
    createdAt: now - 60 * 24 * 60 * 60 * 1000,
    updatedAt: now,
  });

  const people = {
    'person-a': person('person-a', 'Alice', 'Anderson', { year: 1996, month: 3, day: 10 }),
    'person-b': person('person-b', 'Ben', 'Brown', { year: 2001, month: 4, day: 12 }, { familyId: 'family-2' }),
    'person-c': person('person-c', 'Carol', 'Clark', { year: 2006, month: 6, day: 5 }, { spouseId: 'person-d' }),
    'person-d': person('person-d', 'Dave', 'Davis', { year: 1998, month: 9, day: 9 }, { familyId: 'family-2' }),
    'person-e': person('person-e', 'Edith', 'Evans', { year: 1935, month: 1, day: 10 }, {
      generationNumber: 2,
      parentIds: ['person-a'],
      isLiving: false,
      deathDate: { year: 2015, month: 6, day: 15 },
    }),
    'person-f': person('person-f', 'Frank', 'Foster', { year: 1940, month: 2, day: 20 }, {
      generationNumber: 2,
      parentIds: ['person-a'],
      isLiving: false,
    }),
    // Unknown birth year: listed in People, intentionally skipped by the
    // calendar and print event builders.
    'person-g': person('person-g', 'Greta', 'Gonzalez', { year: 0, month: 3, day: 3 }),
    // Same-surname couple with an absolute anniversary date, for the shared
    // surname branch of the anniversary line.
    'person-i': person('person-i', 'Grace', 'Grant', { year: 1993, month: 5, day: 1 }, { spouseId: 'person-j' }),
    'person-j': person('person-j', 'Henry', 'Grant', { year: 1991, month: 5, day: 2 }),
    // Long-name couples prove anniversary wrapping never clips.
    'person-k': person('person-k', 'Alexandria', 'Montgomery', { year: 1992, month: 3, day: 15 }, { spouseId: 'person-l' }),
    'person-l': person('person-l', 'Bartholomew', 'Wolfeschlegelsteinhausenbergerdorff', { year: 1990, month: 3, day: 16 }),
    'person-m': person('person-m', 'Maximiliana', 'Wolfeschlegelsteinhausenbergerdorff', { year: 1986, month: 3, day: 18 }),
    'person-n': person('person-n', 'Clementine', 'Featherstonehaugh', { year: 1988, month: 3, day: 20 }, { spouseId: 'person-o' }),
    'person-o': person('person-o', 'Thaddeus', 'Featherstonehaugh', { year: 1987, month: 3, day: 21 }),
    // No family: proves the calendar tag accent falls back to the brand color.
    'person-p': person('person-p', 'Nora', 'Nobody', { year: 1995, month: 3, day: 26 }, { familyId: null }),
  };
  people['person-c'].anniversaryDate = { year: 2016, month: 11, day: 14 };
  people['person-i'].anniversaryDate = { year: 2014, month: 5, day: 1 };
  people['person-k'].anniversaryDate = { year: 2009, month: 3, day: 15 };
  people['person-n'].anniversaryDate = { year: 2007, month: 3, day: 20 };

  // Ten birthdays on one absolute date plus Independence Day make eleven July 4
  // entries. The model's eight-line cap keeps seven (the holiday and six
  // birthdays) and reports `+4 more`.
  for (let i = 1; i <= 10; i++) {
    const id = `person-h${i}`;
    people[id] = person(id, `Dense${i}`, 'Dawson', { year: 1990 + i, month: 7, day: 4 }, { familyId: 'family-2' });
  }

  // Calendar-print same-day stress fixture: seven birthdays plus the fixed Halloween holiday make eight entries on Oct 31.
  // The long names exercise wrapping in a dense cell.
  const stressNames = [
    ['Wilhelmina', 'Wolfeschlegelsteinhausenbergerdorff', 1980],
    ['Yvonne', 'Barrington', 1982],
    ['Zachariah', 'Crane', 1984],
    ['Tabitha', 'Delacroix', 1986],
    ['Ursula', 'Nightingale', 1988],
    ['Victor', 'Pemberton', 1990],
    ['Wanda', 'Quimby', 1992],
  ];
  stressNames.forEach(([first, last, year], index) => {
    const id = `person-stress${index + 1}`;
    people[id] = person(id, first, last, { year, month: 10, day: 31 }, { familyId: 'family-2' });
  });

  const families = {
    'family-1': { id: 'family-1', name: 'Alder', hexColor: '#F44336', sortOrder: 'A', createdAt: now, updatedAt: now },
    'family-2': { id: 'family-2', name: 'Cedar', hexColor: '#2196F3', sortOrder: 'B', createdAt: now, updatedAt: now },
  };

  const photoBase = (albumId, n) =>
    `http://127.0.0.1:${STORAGE_PORT}/v0/b/${BUCKET}/o/photos%2F${albumId}%2Fphoto${n}.png?alt=media`;

  const thumbBase = (id) =>
    `http://127.0.0.1:${STORAGE_PORT}/v0/b/${BUCKET}/o/${encodeURIComponent(`photos/thumbs/${id}.jpg`)}?alt=media`;

  const albums = {
    'album-1': { id: 'album-1', title: 'E2E Album One', coverPhotoId: 'photo-1-1', createdAt: now - 86400000, updatedAt: now - 86400000, sortOrder: 0, isPublic: true },
    'album-2': { id: 'album-2', title: 'E2E Album Two', coverPhotoId: 'photo-2-1', createdAt: now, updatedAt: now, sortOrder: 1, isPublic: true },
    'album-3': { id: 'album-3', title: 'E2E Delete Album', coverPhotoId: 'photo-3-1', createdAt: now, updatedAt: now, sortOrder: 2, isPublic: true },
    'album-4': { id: 'album-4', title: 'E2E Empty Album', coverPhotoId: '', createdAt: now, updatedAt: now, sortOrder: 3, isPublic: false },
    'album-5': { id: 'album-5', title: 'E2E Draft Album', coverPhotoId: 'photo-5-1', createdAt: now, updatedAt: now, sortOrder: 4, isPublic: false },
  };

  const photos = {};
  for (let i = 1; i <= 2; i++) {
    for (let j = 1; j <= 2; j++) {
      const id = `photo-${i}-${j}`;
      photos[id] = {
        id,
        fileName: `e2e-photo-${i}-${j}.png`,
        sortOrder: (i - 1) * 2 + (j - 1),
        // Newer photos get the higher sortOrder: old date-desc code would show
        // the second seeded photo first, so the grid-order e2e proves the sort.
        dateAdded: new Date(now - (i * 10 - j) * 86400000),
        path: `photos/album-${i}/photo${j}.png`,
        thumbPath: `photos/thumbs/${id}.jpg`,
        extension: 'png',
        url: photoBase(`album-${i}`, j),
        thumbUrl: thumbBase(id),
        info: `E2E photo ${i}-${j}`,
        location: 'E2E Studio',
        year: year,
        takenBy: 'E2E Tester',
        uploadedBy: adminUid,
        isYearCirca: false,
        isEditable: false,
        isMessageAttachment: false,
        albumId: `album-${i}`,
      };
    }
  }
  photos['photo-3-1'] = {
    id: 'photo-3-1',
    fileName: 'e2e-photo-3-1.png',
    sortOrder: 4,
    dateAdded: new Date(now - 31 * 86400000),
    path: 'photos/album-3/photo1.png',
    thumbPath: 'photos/thumbs/photo-3-1.jpg',
    extension: 'png',
    url: photoBase('album-3', 1),
    thumbUrl: thumbBase('photo-3-1'),
    info: 'E2E photo 3-1',
    location: 'E2E Studio',
    year: year,
    takenBy: 'E2E Tester',
    uploadedBy: adminUid,
    isYearCirca: false,
    isEditable: false,
    isMessageAttachment: false,
    albumId: 'album-3',
  };
  // Non-public draft: pending and signed-out viewers must never see it, while
  // approved members do, so the public gate is testable both ways.
  photos['photo-5-1'] = {
    id: 'photo-5-1',
    fileName: 'e2e-photo-5-1.png',
    sortOrder: 5,
    dateAdded: new Date(now - 41 * 86400000),
    path: 'photos/album-5/photo1.png',
    thumbPath: 'photos/thumbs/photo-5-1.jpg',
    extension: 'png',
    url: photoBase('album-5', 1),
    thumbUrl: thumbBase('photo-5-1'),
    info: 'E2E photo 5-1',
    location: 'E2E Studio',
    year: year,
    takenBy: 'E2E Tester',
    uploadedBy: adminUid,
    isYearCirca: false,
    isEditable: false,
    isMessageAttachment: false,
    albumId: 'album-5',
  };

  const messages = {
    'msg-1': {
      id: 'msg-1', title: 'Welcome to E2E', body: 'This is the first seeded message.',
      attachmentId: '', attachmentType: '', attachmentUrl: '',
      authorName: 'Admin User', authorId: adminUid,
      isReply: false, replyLevel: 0, likes: [], replies: [],
      dateSent: new Date(now - 86400000), isEditable: false, isSaved: false,
      isDeleted: false, isSticky: false, messageType: 'chat',
    },
    'msg-2': {
      id: 'msg-2', title: 'Second seed', body: 'Another chat message.',
      attachmentId: '', attachmentType: '', attachmentUrl: '',
      authorName: 'Admin User', authorId: adminUid,
      isReply: false, replyLevel: 0, likes: [], replies: [],
      dateSent: new Date(now - 2 * 86400000), isEditable: false, isSaved: false,
      isDeleted: false, isSticky: false, messageType: 'chat',
    },
    'msg-3': {
      id: 'msg-3', title: 'From the user', body: 'A message from the regular user.',
      attachmentId: '', attachmentType: '', attachmentUrl: '',
      authorName: 'Regular User', authorId: userUid,
      isReply: false, replyLevel: 0, likes: [], replies: [],
      dateSent: new Date(now - 3 * 86400000), isEditable: false, isSaved: false,
      isDeleted: false, isSticky: false, messageType: 'chat',
    },
    'msg-4': {
      id: 'msg-4', title: 'Author Editable', body: 'E2E author editable',
      attachmentId: '', attachmentType: '', attachmentUrl: '',
      authorName: 'Regular User', authorId: userUid,
      isReply: false, replyLevel: 0, likes: [], replies: [],
      dateSent: new Date(now - 4 * 86400000), isEditable: false, isSaved: true,
      isDeleted: false, isSticky: false, messageType: 'chat',
    },
    'expr-1': {
      id: 'expr-1', title: 'Live long and prosper', body: 'Seeded expression one.',
      attachmentId: '', attachmentType: '', attachmentUrl: '',
      authorName: 'Admin User', authorId: adminUid, attribution: 'E2E Family', yearWritten: '2000',
      isReply: false, replyLevel: 0, likes: [], replies: [],
      dateSent: new Date(now - 86400000), isEditable: false, isSaved: false,
      isDeleted: false, isSticky: false, messageType: 'expression',
    },
    'expr-2': {
      id: 'expr-2', title: 'Make it so', body: 'Seeded expression two.',
      attachmentId: '', attachmentType: '', attachmentUrl: '',
      authorName: 'Admin User', authorId: adminUid, attribution: 'E2E Family', yearWritten: '2010',
      isReply: false, replyLevel: 0, likes: [], replies: [],
      dateSent: new Date(now - 2 * 86400000), isEditable: false, isSaved: false,
      isDeleted: false, isSticky: false, messageType: 'expression',
    },
  };

  const media = {
    'media-audio': {
      id: 'media-audio', title: 'E2E Audio', artist: 'E2E Artist', date: '2026',
      folderName: 'E2E', fileName: '', isSticky: false, isHidden: false, isPublic: true,
      listing: ['media-track-1', 'media-track-2'],
      // download must be non-empty: media-explorer only selects media with a
      // download URL (shouldSetCurrentMedia); the player itself uses tracks.
      urls: { download: `http://localhost:5000/assets/e2e-fixtures/fixture.wav`, icon: '' },
      type: 'audio-album', format: 'collection/audio', dateUpdated: now,
    },
    'media-track-1': {
      id: 'media-track-1', title: 'E2E Track', artist: 'E2E Artist', date: '2026',
      folderName: '', fileName: '', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: { download: `http://localhost:5000/assets/e2e-fixtures/fixture.wav`, icon: '' },
      type: 'audio-track', format: 'audio/mpeg', dateUpdated: now,
    },
    'media-track-2': {
      id: 'media-track-2', title: 'E2E Track Two', artist: 'E2E Artist', date: '2026',
      folderName: '', fileName: '', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: { download: `http://localhost:5000/assets/e2e-fixtures/fixture-2.wav`, icon: '' },
      type: 'audio-track', format: 'audio/mpeg', dateUpdated: now,
    },
    'media-doc': {
      id: 'media-doc', title: 'E2E Doc', artist: '', date: '2026',
      folderName: 'E2E', fileName: 'fixture.pdf', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: { download: `http://localhost:5000/assets/e2e-fixtures/fixture.pdf`, icon: '' },
      type: 'document', format: 'document/pdf', dateUpdated: now,
    },
    'media-video': {
      id: 'media-video', title: 'E2E Video', artist: '', date: '2026',
      folderName: 'E2E', fileName: 'fixture.mp4', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: { download: 'https://drive.google.com/file/d/e2efixture/preview', icon: '' },
      type: 'video', format: 'video/mp4', dateUpdated: now, duration: '00:30',
    },
    // Legacy Google Docs video link: must route to the Drive iframe player.
    'media-video-docs': {
      id: 'media-video-docs', title: 'Legacy Drive Video', artist: '', date: '2026',
      folderName: 'E2E', fileName: 'fixture.mp4', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: { download: 'https://docs.google.com/file/d/e2edocs/view', icon: '' },
      type: 'video', format: 'video/mp4', dateUpdated: now, duration: '00:30',
    },
    // Legacy non-Drive record with no storage block: exercises the native player
    // and the database-only delete path.
    'media-photo-album': {
      id: 'media-photo-album', title: 'E2E Photo Album', artist: '', date: '2026',
      folderName: 'E2E', fileName: '', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: { download: 'http://localhost:5000/assets/e2e-fixtures/fixture.zip', icon: '' },
      type: 'photo-album', format: 'collection/photo', dateUpdated: now,
    },
    'media-video-s3': {
      id: 'media-video-s3', title: 'E2E S3 Video', artist: '', date: '2026',
      folderName: 'E2E', fileName: 'fixture.mp4', isSticky: false, isHidden: false, isPublic: true, listing: [],
      urls: {
        download: 'http://localhost:5000/assets/e2e-fixtures/fixture.mp4',
        icon: 'http://localhost:5000/assets/e2e-fixtures/fixture.png',
      },
      type: 'video', format: 'video/mp4', dateUpdated: now, duration: '00:05',
    },
    // Kept out of the public index by `isPublic: false` alone.
    'media-not-public': {
      id: 'media-not-public', title: 'E2E Not Public Video', artist: '', date: '2026',
      folderName: 'E2E', fileName: 'fixture.mp4', isSticky: false, isHidden: false, isPublic: false, listing: [],
      urls: { download: 'http://localhost:5000/assets/e2e-fixtures/fixture.mp4', icon: '' },
      type: 'video', format: 'video/mp4', dateUpdated: now, duration: '00:05',
    },
    // Public but hidden: still excluded from the public index.
    'media-hidden': {
      id: 'media-hidden', title: 'E2E Hidden Video', artist: '', date: '2026',
      folderName: 'E2E', fileName: 'fixture.mp4', isSticky: false, isHidden: true, isPublic: true, listing: [],
      urls: { download: 'http://localhost:5000/assets/e2e-fixtures/fixture.mp4', icon: '' },
      type: 'video', format: 'video/mp4', dateUpdated: now, duration: '00:05',
    },
  };

  // Seeded directly so public/pending views do not depend on trigger timing.
  const publicMedia = Object.fromEntries(
    Object.entries(media).filter(
      ([, record]) => record.isPublic === true && record.isHidden !== true,
    ),
  );

  // Synthetic family-trees fixtures; names are invented, no real genealogy.
  const familyTrees = {
    'archive-1': EXAMPLE_ARCHIVE(now, adminUid),
    wolf: WOLF_ARCHIVE(adminUid),
  };
  const familyTreeIndex = buildFamilyTreeIndex(familyTrees);

  const songs = {
    'song-a': {
      id: 'song-a', title: 'Amazing Grace',
      body: '[G]Amazing grace how sweet the sound\nThat saved a wretch like me\n[Bb]I once was lost but now am found\nWas blind but now I see',
      source: 'John Newton', musicalKey: 'G', leaderIds: ['person-a', 'person-b'],
      createdAt: now, updatedAt: now,
    },
    'song-b': {
      id: 'song-b', title: 'Blessed Be the Name',
      body: 'A          D\nBlessed be the name of the Lord\nA          E\nBlessed be the name of the Lord',
      source: 'Hymn', musicalKey: 'A', leaderIds: ['person-c'],
      createdAt: now, updatedAt: now,
    },
    'song-c': {
      id: 'song-c', title: 'Come Thou Fount',
      body: 'Come thou fount of every blessing\nTune my heart to sing thy grace',
      source: null, musicalKey: null, leaderIds: [],
      createdAt: now, updatedAt: now,
    },
    'song-d': {
      id: 'song-d', title: 'Noël',
      body: 'Noel, noel, born is the King of Israel',
      source: null, musicalKey: null, leaderIds: [],
      createdAt: now, updatedAt: now,
    },
  };

  const tree = {
    users: {
      [adminUid]: { id: adminUid, name: 'Admin User', email: 'admin@e2e.local', roles: { user: true, admin: true, super: true }, dateRegistered: now - 60 * 86400000, dateLastActive: now },
      [userUid]: { id: userUid, name: 'Regular User', email: 'user@e2e.local', roles: { user: true }, dateRegistered: now - 60 * 86400000, dateLastActive: now },
      [otherUid]: { id: otherUid, name: 'Other User', email: 'other@e2e.local', roles: { user: true }, dateRegistered: now - 60 * 86400000, dateLastActive: now },
      [staffUid]: { id: staffUid, name: 'Staff Admin', email: 'staff@e2e.local', roles: { user: true, admin: true, super: false }, dateRegistered: now - 60 * 86400000, dateLastActive: now },
      [sparseUid]: { id: sparseUid, name: 'Sparse User', email: 'sparse@e2e.local', roles: { user: true }, dateRegistered: now - 60 * 86400000, dateLastActive: now },
    },
    features: Object.fromEntries(FEATURE_IDS.map(id => [id, { enabled: !FEATURES_OFF_BY_DEFAULT.has(id), updatedAt: now }])),
    promotedRoute: { route: '/calendar', updatedAt: now },
    promotedRoutePending: { route: '/photos', updatedAt: now },
    // One outstanding and one closed request: the shell badge counts the
    // former and the recovery list exercises the latter.
    recoveryRequests: {
      'recovery-open': {
        id: 'recovery-open',
        email: 'recovery-open@e2e.local',
        name: 'Open Recovery E2E',
        status: 'open',
        createdAt: now - 2 * 86400000,
      },
      'recovery-closed': {
        id: 'recovery-closed',
        email: 'recovery-closed@e2e.local',
        name: 'Closed Recovery E2E',
        status: 'closed',
        createdAt: now - 30 * 86400000,
      },
    },
    // Data-rights queue fixtures: one open message and one closed one, so the
    // admin surface exercises both the Close and Reopen actions.
    dataRequests: {
      'data-request-open': {
        id: 'data-request-open',
        contact: 'data-open@e2e.local',
        description: 'Please tell me what you store about my family.',
        status: 'open',
        createdAt: now - 3 * 86400000,
        throttleKey: 'seed-open',
      },
      'data-request-closed': {
        id: 'data-request-closed',
        contact: 'data-closed@e2e.local',
        description: 'Checking in about my listing.',
        status: 'closed',
        createdAt: now - 10 * 86400000,
        throttleKey: 'seed-closed',
      },
    },
    config: {
      // RTDB keys cannot contain ".", so recipients are array values, not keys.
      adminAlertRecipients: ['admin@e2e.local'],
    },
    // Fixed UTC ms for the activity drilldown; 2026-12-22 is intentionally left empty.
    userActivity: {
      [adminUid]: {
        '2026-12-20': {
          'signin-la-1': { action: 'sign_in', createdAt: T(2026, 12, 20, 10, 0), summary: 'Signed in', sourceKey: 'la-1', loginAuditKey: 'la-1' },
        },
        '2026-12-21': {
          'role-r1-actor': { action: 'role_change', createdAt: T(2026, 12, 21, 11, 0), summary: 'Changed role of Regular User: user to admin', sourceKey: 'role-r1-actor', targetUid: userUid, targetEmail: 'user@e2e.local' },
        },
      },
      [userUid]: {
        '2026-12-20': {
          'upload-u1': { action: 'upload_approved', createdAt: T(2026, 12, 20, 15, 0), summary: 'Approved upload: sunset.jpg', sourceKey: 'upload-u1' },
        },
        '2026-12-21': {
          'data-request-d1': { action: 'data_request_created', createdAt: T(2026, 12, 21, 16, 0), summary: 'Created a data request', sourceKey: 'data-request-d1' },
          'tz-edge-1': { action: 'media_upload', createdAt: T(2026, 12, 21, 2, 30), summary: 'Uploaded media: clip.mp4', sourceKey: 'tz-edge-1' },
        },
      },
    },
    loginAudit: {
      'la-1': { id: 'la-1', action: 'sign_in', uid: adminUid, email: 'admin@e2e.local', provider: 'password', ip: '203.0.113.10', userAgent: 'E2E Agent/1.0', createdAt: T(2026, 12, 20, 10, 0) },
    },
    people,
    families,
    familyTrees,
    familyTreeIndex,
    photoAlbums: albums,
    photos,
    messages,
    media,
    publicMedia,
    songs,
    addresses: {
      'addr-1': { id: 'addr-1', full: '1 Main St', street: '1 Main St', city: 'Austin', state: 'TX', zip: '78701', label: 'Home' },
      'addr-2': { id: 'addr-2', full: '2 Oak Ave', street: '2 Oak Ave', city: 'Dallas', state: 'TX', zip: '75201', label: 'Cabin' },
    },
    calendars: {
      [`cal-${year}`]: { id: `cal-${year}`, path: 'calendars/e2e.pdf', url: 'http://localhost:5000/assets/e2e-fixtures/fixture.pdf', year: String(year) },
    },
    userUploads: {
      'upload-1': {
        id: 'upload-1',
        url: 'http://localhost:5000/assets/e2e-fixtures/fixture.png',
        path: 'userUploads/e2e/fixture.png',
        dateAdded: new Date(now - 86400000),
        eventName: 'E2E Reunion',
        status: 'approved',
        uploader: { name: 'Regular User', email: 'user@e2e.local' },
        fileName: 'fixture.png',
        fileType: 'image/png',
        fileSize: 68,
      },
      'upload-pending': {
        id: 'upload-pending',
        url: 'http://localhost:5000/assets/e2e-fixtures/fixture.png',
        path: 'userUploads/e2e/pending.png',
        dateAdded: new Date(now - 3600000),
        eventName: 'E2E Reunion',
        status: 'pending',
        uploader: { name: 'Regular User', email: 'user@e2e.local' },
        fileName: 'pending.png',
        fileType: 'image/png',
        fileSize: 68,
      },
      'upload-rejected': {
        id: 'upload-rejected',
        url: 'http://localhost:5000/assets/e2e-fixtures/fixture.png',
        path: 'userUploads/e2e/rejected.png',
        dateAdded: new Date(now - 7200000),
        eventName: 'E2E Reunion',
        status: 'rejected',
        uploader: { name: 'Regular User', email: 'user@e2e.local' },
        fileName: 'rejected.png',
        fileType: 'image/png',
        fileSize: 68,
      },
    },
  };

  // JSON round-trip keeps Date values as the ISO strings the old REST PUT wrote.
  await getDatabase().ref().set(JSON.parse(JSON.stringify(tree)));
  out.push('seed tree PUT');

  // 4. Hosting fixtures (the hosting emulator serves dist/lecoursville/browser).
  const fixtureDir = 'dist/lecoursville/browser/assets/e2e-fixtures';
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(fixtureDir, { recursive: true });
  fs.writeFileSync(path.join(fixtureDir, 'fixture.png'), pngBytes());
  fs.writeFileSync(path.join(fixtureDir, 'fixture.wav'), wavBytes());
  fs.writeFileSync(path.join(fixtureDir, 'fixture-2.wav'), wavBytes());
  fs.writeFileSync(path.join(fixtureDir, 'fixture.pdf'), pdfBytes());
  fs.writeFileSync(path.join(fixtureDir, 'fixture.mp4'), fixtureMp4Bytes());
  fs.writeFileSync(path.join(fixtureDir, 'fixture-2.mp4'), Buffer.from(FIXTURE_2_MP4_B64, 'base64'));
  fs.writeFileSync(path.join(fixtureDir, '01-fixture.mp3'), id3CoverMp3Bytes());
  fs.writeFileSync(path.join(fixtureDir, '02-fixture.mp3'), id3CoverMp3Bytes());
  fs.writeFileSync(path.join(fixtureDir, 'fixture-noart.mp3'), silentMp3Frames());
  fs.writeFileSync(path.join(fixtureDir, 'fixture.zip'), zipBytes());
  out.push(
    'hosting fixtures: fixture.png, fixture.wav, fixture-2.wav, fixture.pdf, fixture.mp4, fixture-2.mp4, '
      + '01-fixture.mp3, 02-fixture.mp3, fixture-noart.mp3, fixture.zip',
  );

  // 5. Storage uploads (photo fixtures). The storage emulator is only present
  // when the caller's `--only` list includes it; skip otherwise so an
  // RTDB-only seed run does not fail on an unreachable port.
  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    // Admin SDK writes bypass Storage rules, so this seed works under both the
    // open emulator rules and storage.rules.prod (which now forbids client create).
    process.env.STORAGE_EMULATOR_HOST ||= `http://127.0.0.1:${STORAGE_PORT}`;
    const bucket = getStorage().bucket(BUCKET);
    const objects = [
      'photos/album-1/photo1.png',
      'photos/album-1/photo2.png',
      'photos/album-2/photo1.png',
      'photos/album-2/photo2.png',
      'photos/album-3/photo1.png',
      'userUploads/e2e/recent.png',
      'userUploads/e2e/delete-target.png',
    ];
    for (const name of objects) {
      await bucket.file(name).save(pngBytes(), { contentType: 'image/png', resumable: false });
    }
    // Thumbnails use distinct JPEG bytes so e2e can prove tiles pick the thumb, not the full PNG.
    const thumbs = ['photo-1-1', 'photo-1-2', 'photo-2-1', 'photo-2-2', 'photo-3-1'].map(
      (id) => `photos/thumbs/${id}.jpg`,
    );
    for (const name of thumbs) {
      await bucket.file(name).save(jpegBytes(), { contentType: 'image/jpeg', resumable: false });
    }
    out.push(`storage uploads: ${objects.length + thumbs.length} photos`);
  } else {
    out.push('storage uploads: skipped (storage emulator not running)');
  }

  const elapsed = Date.now() - startedAt;
  console.log(`[seed] OK in ${elapsed}ms`);
  console.log(`[seed] users: ${USERS.map(u => u.email).join(', ')}`);
  console.log(`[seed] nodes: ${Object.keys(tree).join(', ')}`);
  out.forEach(l => console.log(`[seed] ${l}`));

  // Close the Admin SDK's RTDB connection so this process can exit; otherwise
  // the open socket keeps the event loop alive and `emulators:exec` hangs.
  await admin.getApp().delete();
}

// Only auto-run when invoked directly; specs import the fixture builders.
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[seed] FAILED:', err.message);
    process.exit(1);
  });
}
