import { test, expect } from '../helpers/fixture';
import { E2E_USERS } from '../helpers/auth';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';
import { ROLES, del, get, patch, pendingSignIn, put, signIn, uidForEmail } from '../helpers/rules';

const STORAGE_BUCKET = 'lecoursville-dev.appspot.com';
const E2E_API_KEY = 'AIzaSyDBhEg8J_knZVdhEWCIbtcKJak3glu_TKA';

async function signUp(email: string): Promise<{ uid: string; token: string }> {
  const res = await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'E2e-pass-2026', returnSecureToken: true }),
    },
  );
  const body = await res.json();
  if (!body.localId || !body.idToken) {
    throw new Error(`signUp failed: ${JSON.stringify(body)}`);
  }
  return { uid: body.localId, token: body.idToken };
}

async function deleteAuthAccount(token: string): Promise<void> {
  await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:delete?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
    },
  );
}

function storageUrl(path: string): string {
  return `http://localhost:9199/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media`;
}

function messageRecord(id: string, fields: Record<string, unknown>) {
  return {
    id,
    title: 'Rules probe',
    body: 'Rules probe body',
    messageType: 'chat',
    isReply: false,
    replyLevel: 0,
    dateSent: Date.now(),
    isSticky: false,
    isEditable: false,
    isSaved: false,
    isDeleted: false,
    attachmentId: '',
    attachmentType: '',
    attachmentUrl: '',
    ...fields,
  };
}

test.describe('rules', () => {
  test('server-only nodes reject unauthenticated RTDB reads', async () => {
    const memberToken = await signIn('user');
    for (const node of ['recoveryRequests', 'adminAlerts', 'loginAudit', 'userActivity']) {
      expect((await get(node)).status).not.toBe(200);
      expect((await get(node, memberToken)).status).not.toBe(200);
    }
  });

  test('an authenticated user cannot rewrite their own roles/user', async () => {
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);

    expect((await put(`users/${uid}/roles/user`, false, token)).status).not.toBe(200);
    expect(await readDb<boolean>(`users/${uid}/roles/user`)).toBe(ROLES.user.user);
  });

  test('an authenticated user can still update their own profile fields', async () => {
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);
    const original = await readDb<string>(`users/${uid}/name`);

    try {
      const res = await put(`users/${uid}/name`, 'E2E Renamed', token);
      expect(res.ok).toBe(true);
      expect(await readDb<string>(`users/${uid}/name`)).toBe('E2E Renamed');
    } finally {
      await writeDb(`users/${uid}/name`, original);
    }
  });

  test('a self write cannot change email, but a same-email refresh is allowed', async () => {
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);
    const original = await readDb<Record<string, any>>(`users/${uid}`);

    try {
      const hijack = await patch(
        `users/${uid}`,
        { email: `hijack-${Date.now()}@e2e.local` },
        token,
      );
      expect(hijack.status).not.toBe(200);
      expect(await readDb<string>(`users/${uid}/email`)).toBe(E2E_USERS.user.email);

      // The client rewrites the whole profile on sign-in, email included.
      const refresh = await patch(
        `users/${uid}`,
        { ...original, dateLastActive: Date.now() },
        token,
      );
      expect(refresh.ok).toBe(true);
      expect(await readDb<string>(`users/${uid}/email`)).toBe(E2E_USERS.user.email);
    } finally {
      await writeDb(`users/${uid}`, original);
    }
  });

  test('account creation pins the stored id to the uid and email to the token', async () => {
    const email = `rules-pin-${Date.now()}@e2e.local`;
    const { uid, token } = await signUp(email);
    const profile = {
      id: uid,
      email,
      name: 'Rules Pin',
      dateRegistered: Date.now(),
      dateLastActive: Date.now(),
    };

    try {
      expect(
        (await put(`users/${uid}`, { ...profile, id: 'someone-else' }, token)).status,
      ).not.toBe(200);
      expect(await readDb(`users/${uid}`)).toBeNull();

      expect(
        (await put(`users/${uid}`, { ...profile, email: `other-${Date.now()}@e2e.local` }, token))
          .status,
      ).not.toBe(200);
      expect(await readDb(`users/${uid}`)).toBeNull();

      expect((await put(`users/${uid}`, profile, token)).ok).toBe(true);
      expect(await readDb<Record<string, any>>(`users/${uid}`)).toMatchObject({
        id: uid,
        email,
      });
    } finally {
      await deleteDb(`users/${uid}`);
      await deleteAuthAccount(token);
    }
  });

  test('messages reads require an approved user, not just any auth session', async () => {
    const userToken = await signIn('user');
    const pending = await pendingSignIn();

    try {
      expect((await get('messages', pending.token)).status).not.toBe(200);
      expect((await get('messages/msg-1', pending.token)).status).not.toBe(200);

      const approved = await get('messages', userToken);
      expect(approved.ok).toBe(true);
      expect(await approved.json()).toHaveProperty('msg-1');
    } finally {
      await pending.dispose();
    }
  });

  test('creation writes and super deletes are still allowed', async () => {
    const email = `rules-create-${Date.now()}@e2e.local`;
    const { uid, token } = await signUp(email);
    const superToken = await signIn('admin');

    try {
      const created = await put(
        `users/${uid}`,
        {
          id: uid,
          email,
          name: 'Rules Create',
          dateRegistered: Date.now(),
          dateLastActive: Date.now(),
        },
        token,
      );
      expect(created.ok).toBe(true);
      expect(await readDb<string>(`users/${uid}/email`)).toBe(email);

      expect((await del(`users/${uid}`, superToken)).ok).toBe(true);
      expect(await readDb(`users/${uid}`)).toBeNull();
    } finally {
      await deleteDb(`users/${uid}`);
      await deleteAuthAccount(token);
    }
  });

  test('staff admin cannot mutate features or promotedRoute', async () => {
    const token = await signIn('staff');
    const featureBefore = await readDb('features/chat');
    const routeBefore = await readDb('promotedRoute');
    const pendingRouteBefore = await readDb('promotedRoutePending');

    const featureRes = await put(
      'features/chat',
      { enabled: true, updatedAt: Date.now() },
      token,
    );
    expect(featureRes.status).not.toBe(200);
    expect(await readDb('features/chat')).toEqual(featureBefore);

    const routeRes = await put(
      'promotedRoute',
      { route: '/chat', updatedAt: Date.now() },
      token,
    );
    expect(routeRes.status).not.toBe(200);
    expect(await readDb('promotedRoute')).toEqual(routeBefore);

    const pendingRouteRes = await put(
      'promotedRoutePending',
      { route: '/calendar', updatedAt: Date.now() },
      token,
    );
    expect(pendingRouteRes.status).not.toBe(200);
    expect(await readDb('promotedRoutePending')).toEqual(pendingRouteBefore);
  });

  test('promotedRoutePending validates shape and the pending allowlist server-side', async () => {
    const token = await signIn('admin');
    const before = await readDb('promotedRoutePending');
    try {
      for (const body of [
        { route: '/calendar', updatedAt: Date.now() },
        { route: '/expressions', updatedAt: Date.now() },
        { route: '/upload', updatedAt: Date.now() },
        { route: '/photos' },
        { route: 42, updatedAt: Date.now() },
      ]) {
        const res = await put('promotedRoutePending', body, token);
        expect(res.status).not.toBe(200);
      }
      expect(await readDb('promotedRoutePending')).toEqual(before);

      const valid = { route: '/photos', updatedAt: Date.now() };
      expect((await put('promotedRoutePending', valid, token)).ok).toBe(true);
      expect(await readDb('promotedRoutePending')).toEqual(valid);

      // The route value is non-sensitive and stays world-readable.
      expect((await get('promotedRoutePending')).status).toBe(200);
    } finally {
      await writeDb('promotedRoutePending', before);
    }
  });

  test('super-only nodes reject staff reads and allow super reads', async () => {
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    const nodes = [
      'recoveryRequests',
      'adminAlerts',
      'recoveryAudit',
      'loginAudit',
      'userActivity',
      'config/adminAlertRecipients',
      'accountEvents',
    ];

    for (const node of nodes) {
      expect((await get(node, staffToken)).status).not.toBe(200);
      expect((await get(node, superToken)).status).toBe(200);
    }
  });

  test('roleAudit is super-read only and rejects every client write', async () => {
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    const id = `security-probe-${Date.now()}`;
    const record = {
      actorId: 'probe-actor',
      targetId: 'probe-target',
      targetEmail: 'probe@e2e.local',
      before: { user: true, admin: false, super: false },
      after: { user: true, admin: true, super: false },
      at: Date.now(),
    };
    await writeDb(`roleAudit/${id}`, record);

    try {
      for (const token of [staffToken, superToken]) {
        const res = await put(`roleAudit/${id}`, { ...record, actorId: 'overwritten' }, token);
        expect(res.status).not.toBe(200);
      }
      expect(await readDb(`roleAudit/${id}`)).toEqual(record);

      const superRead = await get(`roleAudit/${id}`, superToken);
      expect(superRead.status).toBe(200);
      expect(await superRead.json()).toEqual(record);

      expect((await get(`roleAudit/${id}`, staffToken)).status).not.toBe(200);
    } finally {
      await deleteDb(`roleAudit/${id}`);
    }
  });

  test('userActivity is super-read only and rejects every client write', async () => {
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    const id = `security-user-activity-${Date.now()}`;
    const record = {
      action: 'sign_in',
      createdAt: Date.now(),
      summary: 'Probe sign in',
    };
    await writeDb(`userActivity/${id}`, record);

    try {
      for (const token of [staffToken, superToken]) {
        const res = await put(`userActivity/${id}`, { ...record, summary: 'overwritten' }, token);
        expect(res.status).not.toBe(200);
      }
      expect(await readDb(`userActivity/${id}`)).toEqual(record);

      const superRead = await get(`userActivity/${id}`, superToken);
      expect(superRead.status).toBe(200);
      expect(await superRead.json()).toEqual(record);

      expect((await get(`userActivity/${id}`, staffToken)).status).not.toBe(200);
    } finally {
      await deleteDb(`userActivity/${id}`);
    }
  });

  test('accountEvents is super-read only and rejects every client write', async () => {
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    const id = `security-account-event-${Date.now()}`;
    const record = {
      id,
      email: 'probe@e2e.local',
      name: 'Probe Account',
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await writeDb(`accountEvents/${id}`, record);

    try {
      for (const token of [staffToken, superToken]) {
        const res = await put(`accountEvents/${id}`, { ...record, status: 'approved' }, token);
        expect(res.status).not.toBe(200);
      }
      expect(await readDb(`accountEvents/${id}`)).toEqual(record);

      const superRead = await get(`accountEvents/${id}`, superToken);
      expect(superRead.status).toBe(200);
      expect(await superRead.json()).toEqual(record);

      expect((await get(`accountEvents/${id}`, staffToken)).status).not.toBe(200);
    } finally {
      await deleteDb(`accountEvents/${id}`);
    }
  });

  test('featureFlagAudit is super-create and super-read only', async () => {
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    const id = `security-feature-audit-${Date.now()}`;
    const record = {
      flagId: 'chat',
      enabled: false,
      previous: true,
      actorId: 'probe-actor',
      actorEmail: 'probe@e2e.local',
      at: Date.now(),
    };

    try {
      expect((await put(`featureFlagAudit/${id}`, record, staffToken)).status).not.toBe(200);
      expect(await readDb(`featureFlagAudit/${id}`)).toBeNull();

      expect((await put(`featureFlagAudit/${id}`, record, superToken)).ok).toBe(true);
      expect(await readDb(`featureFlagAudit/${id}`)).toEqual(record);

      const superRead = await get(`featureFlagAudit/${id}`, superToken);
      expect(superRead.status).toBe(200);
      expect(await superRead.json()).toEqual(record);

      expect(
        (await put(`featureFlagAudit/${id}`, { ...record, enabled: true }, superToken)).status,
      ).not.toBe(200);
      expect(await readDb(`featureFlagAudit/${id}`)).toEqual(record);

      expect((await del(`featureFlagAudit/${id}`, superToken)).status).not.toBe(200);
      expect(await readDb(`featureFlagAudit/${id}`)).toEqual(record);
    } finally {
      await deleteDb(`featureFlagAudit/${id}`);
    }
  });

  test('messages deny forged authors, nested rewrites, and cross-author changes', async () => {
    const userToken = await signIn('user');
    const adminToken = await signIn('admin');
    const userUid = await uidForEmail(E2E_USERS.user.email);
    const adminUid = await uidForEmail(E2E_USERS.admin.email);
    const stamp = Date.now();
    const ownKey = `security-own-${stamp}`;
    const forgedKey = `security-forged-${stamp}`;
    const replyKey = `security-reply-${stamp}`;
    const adminReplyKey = `security-admin-reply-${stamp}`;
    const seeded = (await readDb<Record<string, any>>('messages/msg-1')) ?? null;
    expect(seeded).toBeTruthy();
    const message = (id: string, authorId: string, authorName: string, extra = {}) => ({
      id,
      authorId,
      authorName,
      title: 'Security message',
      body: 'Written by its author',
      messageType: 'chat',
      isReply: false,
      replyLevel: 0,
      likes: [],
      replies: [],
      dateSent: Date.now(),
      isSticky: false,
      isEditable: false,
      isSaved: true,
      isDeleted: false,
      attachmentId: '',
      attachmentType: '',
      attachmentUrl: '',
      ...extra,
    });
    const reply = (id: string, authorId: string, authorName: string, extra = {}) =>
      message(id, authorId, authorName, { isReply: true, replyLevel: 1, ...extra });

    try {
      // A member cannot create a message as someone else, and anonymous writes
      // are denied entirely.
      expect(
        (await put(`messages/${forgedKey}`, message(forgedKey, adminUid, 'Admin User'), userToken))
          .status,
      ).not.toBe(200);
      expect(
        (await put(`messages/${forgedKey}`, message(forgedKey, adminUid, 'Admin User'))).status,
      ).not.toBe(200);

      expect(
        (await put(`messages/${ownKey}`, message(ownKey, userUid, 'Regular User'), userToken)).ok,
      ).toBe(true);

      // The create-time storage allowlist must keep holding once the record
      // exists, so a member cannot swap in an arbitrary attachment URL.
      expect(
        (await patch(`messages/${ownKey}`, { attachmentUrl: 'https://evil.example/x.png' }, userToken)).status,
      ).not.toBe(200);
      expect(
        (await readDb<Record<string, any>>(`messages/${ownKey}`))?.attachmentUrl,
      ).toBe('');
      expect(
        (await patch(
          `messages/${ownKey}`,
          { attachmentUrl: storageUrl('photos/album-1/photo-0-0.png') },
          userToken,
        )).ok,
      ).toBe(true);

      // Writable payload fields stay strings and within bounds on update.
      expect((await patch(`messages/${ownKey}`, { body: 42 }, userToken)).status).not.toBe(200);
      expect((await patch(`messages/${ownKey}`, { title: 'x'.repeat(201) }, userToken)).status).not.toBe(200);
      expect(
        (await patch(`messages/${ownKey}`, { attachmentType: 'x'.repeat(101) }, userToken)).status,
      ).not.toBe(200);

      // Another member's body, author, and nested reply tree are all off limits.
      expect(
        (await put('messages/msg-1', { ...seeded, body: 'hijacked' }, userToken)).status,
      ).not.toBe(200);
      expect(
        (await put(
          'messages/msg-1',
          { ...seeded, replies: [{ ...reply('forged-nested', adminUid, 'Admin User') }] },
          userToken,
        )).status,
      ).not.toBe(200);
      expect((await del('messages/msg-1', userToken)).status).not.toBe(200);
      expect((await readDb<Record<string, any>>('messages/msg-1'))?.body).toBe(seeded.body);

      // An author cannot hand their own message to another identity.
      expect((await patch(`messages/${ownKey}`, { authorId: adminUid }, userToken)).status).not.toBe(200);
      expect((await readDb<Record<string, any>>(`messages/${ownKey}`))?.authorId).toBe(userUid);

      // Likes are child writes keyed by the liker, and only the liker.
      await deleteDb(`messages/msg-1/likes/${userUid}`);
      expect(
        (await put(
          `messages/msg-1/likes/${userUid}`,
          { userId: userUid, userName: 'Regular User' },
          userToken,
        )).ok,
      ).toBe(true);
      expect(
        (await put(
          `messages/msg-1/likes/${adminUid}`,
          { userId: adminUid, userName: 'Admin User' },
          userToken,
        )).status,
      ).not.toBe(200);

      // Replies are child writes whose author is pinned to the caller.
      expect(
        (await put(
          `messages/msg-1/replies/${replyKey}`,
          reply(replyKey, userUid, 'Regular User'),
          userToken,
        )).ok,
      ).toBe(true);
      expect(
        (await put(
          'messages/msg-1/replies/forged-reply',
          reply('forged-reply', adminUid, 'Admin User'),
          userToken,
        )).status,
      ).not.toBe(200);

      // Admin-authored replies cannot be edited by a member.
      expect(
        (await put(
          `messages/msg-1/replies/${adminReplyKey}`,
          reply(adminReplyKey, adminUid, 'Admin User'),
          adminToken,
        )).ok,
      ).toBe(true);
      expect(
        (await patch(`messages/msg-1/replies/${adminReplyKey}`, { body: 'hijacked' }, userToken)).status,
      ).not.toBe(200);

      // Create constraints: id, sticky, author name, attachment URL, date.
      expect(
        (await put(
          `messages/security-id-${stamp}`,
          message('different-id', userUid, 'Regular User'),
          userToken,
        )).status,
      ).not.toBe(200);
      expect(
        (await put(
          `messages/security-sticky-${stamp}`,
          message(`security-sticky-${stamp}`, userUid, 'Regular User', { isSticky: true }),
          userToken,
        )).status,
      ).not.toBe(200);
      expect(
        (await put(
          `messages/security-name-${stamp}`,
          message(`security-name-${stamp}`, userUid, 'n'.repeat(101)),
          userToken,
        )).status,
      ).not.toBe(200);
      expect(
        (await put(
          `messages/security-url-${stamp}`,
          message(`security-url-${stamp}`, userUid, 'Regular User', {
            attachmentUrl: 'https://evil.example/x.png',
          }),
          userToken,
        )).status,
      ).not.toBe(200);
      expect(
        (await put(
          `messages/security-date-${stamp}`,
          message(`security-date-${stamp}`, userUid, 'Regular User', {
            dateSent: Date.now() - 25 * 60 * 60 * 1000,
          }),
          userToken,
        )).status,
      ).not.toBe(200);
    } finally {
      await writeDb('messages/msg-1', seeded);
      await deleteDb(`messages/${ownKey}`);
      await deleteDb(`messages/${forgedKey}`);
      await deleteDb(`messages/security-id-${stamp}`);
      await deleteDb(`messages/security-sticky-${stamp}`);
      await deleteDb(`messages/security-name-${stamp}`);
      await deleteDb(`messages/security-url-${stamp}`);
      await deleteDb(`messages/security-date-${stamp}`);
    }
  });

  test('message identity is pinned to the writer profile name', async () => {
    // Chat authorName is identity, so it must equal users/<uid>/name; a missing
    // profile name is rejected rather than falling back to the email local part.
    // Expression authorName stays a content field: blank or the writer's own
    // name is accepted, and admins may set any author for quoted material.
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);
    const profileName = await readDb<string>(`users/${uid}/name`);
    expect(profileName).toBeTruthy();
    const key = `security-identity-${Date.now()}`;
    const record = (authorName: unknown) => ({
      id: key,
      authorId: uid,
      authorName,
      title: 'Identity probe',
      body: 'Pinned author',
      messageType: 'chat',
      isReply: false,
      replyLevel: 0,
      likes: [],
      replies: [],
      dateSent: Date.now(),
      isSticky: false,
      isEditable: false,
      isSaved: true,
      isDeleted: false,
      attachmentId: '',
      attachmentType: '',
      attachmentUrl: '',
    });

    try {
      // Another member's name is rejected outright.
      expect((await put(`messages/${key}`, record('Admin User'), token)).status).not.toBe(200);

      // A member with no profile name is rejected rather than allowed to
      // self-attribute with an email-local-part fallback.
      await writeDb(`users/${uid}/name`, null);
      expect(
        (await put(`messages/${key}`, record(E2E_USERS.user.email.split('@')[0]), token)).status,
      ).not.toBe(200);
      await writeDb(`users/${uid}/name`, profileName);

      // The actual profile name is accepted.
      expect((await put(`messages/${key}`, record(profileName), token)).ok).toBe(true);

      const like = (userName: unknown) =>
        put(`messages/msg-1/likes/${uid}`, { userId: uid, userName }, token);
      await deleteDb(`messages/msg-1/likes/${uid}`);
      expect((await like('Admin User')).status).not.toBe(200);
      expect((await like(profileName)).ok).toBe(true);
    } finally {
      await writeDb(`users/${uid}/name`, profileName);
      await deleteDb(`messages/${key}`);
      await deleteDb(`messages/msg-1/likes/${uid}`);
    }
  });

  test('users is own-record or super, not the authenticated roster', async () => {
    const userToken = await signIn('user');
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    const userUid = await uidForEmail(E2E_USERS.user.email);
    const adminUid = await uidForEmail(E2E_USERS.admin.email);

    expect((await get(`users/${userUid}`, userToken)).ok).toBe(true);
    expect((await get(`users/${adminUid}`, userToken)).status).not.toBe(200);
    expect((await get('users', staffToken)).status).not.toBe(200);
    expect((await get(`users/${userUid}`, staffToken)).status).not.toBe(200);
    expect((await get('users', superToken)).ok).toBe(true);
  });

  test('media reads require an approved user while publicMedia stays world-readable', async () => {
    expect((await get('media')).status).not.toBe(200);
    expect((await get('media/media-audio')).status).not.toBe(200);

    const publicIndex = await get('publicMedia');
    expect(publicIndex.ok).toBe(true);
    expect(await publicIndex.json()).toMatchObject({ 'media-audio': { id: 'media-audio' } });
    expect((await get('publicMedia/media-video')).ok).toBe(true);

    expect((await get('clans/clan-1')).status).not.toBe(200);
    expect((await get('clans')).status).not.toBe(200);

    const token = await signIn('user');
    for (const node of ['media', 'clans']) {
      expect((await get(node, token)).ok).toBe(true);
    }
    expect((await get('publicMedia', token)).ok).toBe(true);

    const pending = await pendingSignIn();
    try {
      expect((await get('media', pending.token)).status).not.toBe(200);
      expect((await get('publicMedia', pending.token)).ok).toBe(true);
    } finally {
      await pending.dispose();
    }
  });

  test('photos and photoAlbums reads require an approved user', async () => {
    expect((await get('photos')).status).not.toBe(200);
    expect((await get('photoAlbums')).status).not.toBe(200);

    const userToken = await signIn('user');
    for (const node of ['photos', 'photoAlbums']) {
      expect((await get(node, userToken)).ok).toBe(true);
    }

    const pending = await pendingSignIn();
    try {
      for (const node of ['photos', 'photoAlbums']) {
        expect((await get(node, pending.token)).status).not.toBe(200);
      }
    } finally {
      await pending.dispose();
    }
  });

  test('songs allow member reads, deny member writes, and pin the record id to its key', async () => {
    const memberToken = await signIn('user');
    const adminToken = await signIn('admin');

    const memberRead = await get('songs/song-a', memberToken);
    expect(memberRead.ok).toBe(true);
    expect(await memberRead.json()).toMatchObject({ id: 'song-a' });
    expect((await get('songs/song-a')).status).not.toBe(200);

    const seeded = (await readDb<Record<string, any>>('songs/song-a'))!;
    const key = `rules-song-${Date.now()}`;
    const record = { ...seeded, id: key, title: 'Rules probe' };

    try {
      expect((await put(`songs/${key}`, record, memberToken)).status).not.toBe(200);
      expect(await readDb(`songs/${key}`)).toBeNull();

      expect(
        (await put(`songs/${key}`, { ...record, id: 'different-id' }, adminToken)).status,
      ).not.toBe(200);
      expect(await readDb(`songs/${key}`)).toBeNull();

      expect((await put(`songs/${key}`, record, adminToken)).ok).toBe(true);
      expect((await readDb<Record<string, any>>(`songs/${key}`))?.id).toBe(key);
    } finally {
      await deleteDb(`songs/${key}`);
    }
  });

  test('songs writes enforce record shape and pending tokens cannot read', async () => {
    const adminToken = await signIn('admin');
    const pending = await pendingSignIn();
    const stamp = Date.now();
    const key = `rules-song-shape-${stamp}`;
    const record = {
      id: key,
      title: 'Shape probe',
      body: 'line one',
      source: null,
      musicalKey: null,
      leaderIds: ['person-a', 'person-b'],
      createdAt: stamp,
      updatedAt: stamp,
    };

    try {
      expect((await put(`songs/${key}`, record)).status).not.toBe(200);
      expect((await get(`songs/${key}`, pending.token)).status).not.toBe(200);
      expect((await get('songs/song-a', pending.token)).status).not.toBe(200);

      expect(
        (await put(`songs/${key}`, { ...record, title: 'x'.repeat(201) }, adminToken)).status,
      ).not.toBe(200);
      expect(
        (await put(`songs/${key}`, { ...record, body: 42 }, adminToken)).status,
      ).not.toBe(200);
      expect(await readDb(`songs/${key}`)).toBeNull();

      expect((await put(`songs/${key}`, record, adminToken)).ok).toBe(true);
      expect((await readDb<Record<string, any>>(`songs/${key}`))?.title).toBe('Shape probe');
    } finally {
      await deleteDb(`songs/${key}`);
      await pending.dispose();
    }
  });

  test('the retired contacts node denies client reads and writes', async () => {
    const userToken = await signIn('user');
    const staffToken = await signIn('staff');

    expect((await get('contacts')).status).not.toBe(200);
    expect((await get('contacts', userToken)).status).not.toBe(200);
    expect((await get('contacts', staffToken)).status).not.toBe(200);
    const denied = await put('contacts/retired-probe', { name: 'x' }, staffToken);
    expect(denied.status).toBe(401);
    expect(await denied.text()).toMatch(/permission denied/i);
    expect(await readDb('contacts/retired-probe')).toBeNull();
  });

  test('a member cannot create an expression message', async () => {
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);
    const key = `rules-expression-denied-${Date.now()}`;

    try {
      expect(
        (await put(
          `messages/${key}`,
          messageRecord(key, { authorId: uid, authorName: '', messageType: 'expression' }),
          token,
        )).status,
      ).not.toBe(200);
      expect(await readDb(`messages/${key}`)).toBeNull();
    } finally {
      await deleteDb(`messages/${key}`);
    }
  });

  test('a member can still create a chat message as themselves', async () => {
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);
    const profileName = await readDb<string>(`users/${uid}/name`);
    const key = `rules-chat-allowed-${Date.now()}`;

    try {
      expect(
        (await put(
          `messages/${key}`,
          messageRecord(key, { authorId: uid, authorName: profileName }),
          token,
        )).ok,
      ).toBe(true);
      expect(await readDb<Record<string, any>>(`messages/${key}`)).toMatchObject({
        authorId: uid,
        authorName: profileName,
        messageType: 'chat',
      });
    } finally {
      await deleteDb(`messages/${key}`);
    }
  });

  test('a member cannot re-type an existing chat message to expression', async () => {
    const token = await signIn('user');
    const uid = await uidForEmail(E2E_USERS.user.email);
    const profileName = await readDb<string>(`users/${uid}/name`);
    const key = `rules-retype-denied-${Date.now()}`;

    try {
      expect(
        (await put(
          `messages/${key}`,
          messageRecord(key, { authorId: uid, authorName: profileName }),
          token,
        )).ok,
      ).toBe(true);
      expect(
        (await patch(`messages/${key}/messageType`, 'expression', token)).status,
      ).not.toBe(200);
      expect((await readDb<Record<string, any>>(`messages/${key}`))?.messageType).toBe('chat');
    } finally {
      await deleteDb(`messages/${key}`);
    }
  });

  test('an admin can create an expression message', async () => {
    const token = await signIn('admin');
    const uid = await uidForEmail(E2E_USERS.admin.email);
    const key = `rules-expression-allowed-${Date.now()}`;

    try {
      expect(
        (await put(
          `messages/${key}`,
          messageRecord(key, { authorId: uid, authorName: '', messageType: 'expression' }),
          token,
        )).ok,
      ).toBe(true);
      expect((await readDb<Record<string, any>>(`messages/${key}`))?.messageType).toBe('expression');
    } finally {
      await deleteDb(`messages/${key}`);
    }
  });

  test('a plain admin can create an expression message', async () => {
    const token = await signIn('staff');
    const uid = await uidForEmail(E2E_USERS.staff.email);
    const key = `rules-expression-plain-admin-${Date.now()}`;

    try {
      expect(
        (await put(
          `messages/${key}`,
          messageRecord(key, { authorId: uid, authorName: '', messageType: 'expression' }),
          token,
        )).ok,
      ).toBe(true);
      expect((await readDb<Record<string, any>>(`messages/${key}`))?.messageType).toBe('expression');
    } finally {
      await deleteDb(`messages/${key}`);
    }
  });
});

test.describe('admin tier split', () => {
  test('content admin is denied familyTrees, userUploads, and rateLimits reads', async () => {
    const staffToken = await signIn('staff');
    const adminToken = await signIn('admin');

    for (const node of ['familyTrees', 'userUploads', 'rateLimits']) {
      expect((await get(node, staffToken)).status).not.toBe(200);
      expect((await get(node, adminToken)).status).toBe(200);
    }
  });

  test('familyTrees family reads require an approved member', async () => {
    const pending = await pendingSignIn();
    try {
      const staffToken = await signIn('staff');
      expect((await get('familyTrees/archive-1', staffToken)).status).toBe(200);
      expect([401, 403]).toContain((await get('familyTrees/archive-1', pending.token)).status);
    } finally {
      await pending.dispose();
    }
  });

  test('familyTreeIndex reads require an approved member and writes require super', async () => {
    expect([401, 403]).toContain((await get('familyTreeIndex')).status);

    const pending = await pendingSignIn();
    try {
      expect([401, 403]).toContain((await get('familyTreeIndex', pending.token)).status);
    } finally {
      await pending.dispose();
    }

    const staffToken = await signIn('staff');
    const read = await get('familyTreeIndex', staffToken);
    expect(read.status).toBe(200);
    expect(await read.json()).toHaveProperty('archive-1');

    const before = await readDb('familyTreeIndex/archive-1');
    const write = await put('familyTreeIndex/archive-1', { title: 'Member overwrite' }, staffToken);
    expect([401, 403]).toContain(write.status);
    expect(await readDb('familyTreeIndex/archive-1')).toEqual(before);
  });

  test('content admin is denied userUploads writes', async () => {
    const staffToken = await signIn('staff');
    const adminToken = await signIn('admin');
    const key = `rules-staff-upload-${Date.now()}`;
    const record = { id: key, status: 'pending' };

    try {
      expect((await put(`userUploads/${key}`, record, staffToken)).status).not.toBe(200);
      expect((await put(`userUploads/${key}`, record, adminToken)).status).toBe(200);
    } finally {
      await deleteDb(`userUploads/${key}`);
    }
  });

  test('content admin keeps every content write node', async () => {
    const token = await signIn('staff');
    const key = `rules-staff-content-${Date.now()}`;
    const nodes = [
      'calendars',
      'calendarEvents',
      'photos',
      'videos',
      'media',
      'clans',
      'families',
      'people',
      'addresses',
      'photoAlbums',
    ];

    try {
      for (const node of nodes) {
        expect((await put(`${node}/${key}`, { id: key, probe: true }, token)).status).toBe(200);
      }
    } finally {
      for (const node of nodes) {
        await deleteDb(`${node}/${key}`);
      }
    }
  });

  test('content admin keeps chat moderation', async () => {
    const token = await signIn('staff');
    const staffUid = await uidForEmail(E2E_USERS.staff.email);
    const staffName = await readDb<string>(`users/${staffUid}/name`);
    const seeded = (await readDb<Record<string, any>>('messages/msg-3'))!;
    const key = `rules-staff-message-${Date.now()}`;
    const probe = {
      id: key,
      title: 'Staff probe',
      body: 'Staff probe body',
      messageType: 'chat',
      authorId: staffUid,
      authorName: staffName,
      isReply: false,
      replyLevel: 0,
      dateSent: Date.now(),
      isEditable: false,
      isSaved: false,
      isDeleted: false,
      isSticky: false,
      attachmentId: '',
      attachmentType: '',
      attachmentUrl: '',
    };

    try {
      expect((await patch(`messages/msg-3`, { body: 'moderated by staff' }, token)).status).toBe(200);
      expect((await patch(`messages/msg-3`, { authorName: seeded.authorName }, token)).status).toBe(200);
      expect((await patch(`messages/msg-3`, { isSticky: seeded.isSticky }, token)).status).toBe(200);

      expect((await put(`messages/${key}`, probe, token)).status).toBe(200);
      expect((await del(`messages/${key}`, token)).status).toBe(200);
    } finally {
      await writeDb('messages/msg-3', seeded);
      await deleteDb(`messages/${key}`);
    }
  });

  test('content admin keeps self-only likes', async () => {
    const token = await signIn('staff');
    const staffUid = await uidForEmail(E2E_USERS.staff.email);
    const otherUid = await uidForEmail(E2E_USERS.other.email);
    const staffName = await readDb<string>(`users/${staffUid}/name`);
    const otherName = await readDb<string>(`users/${otherUid}/name`);

    try {
      // minimalist: rules pin userName to the caller, so this other-keyed like is denied by name, not by its key.
      expect(
        (await put(`messages/msg-3/likes/${staffUid}`, { userId: staffUid, userName: staffName }, token))
          .status,
      ).toBe(200);
      expect(
        (await put(`messages/msg-3/likes/${otherUid}`, { userId: otherUid, userName: otherName }, token))
          .status,
      ).not.toBe(200);
    } finally {
      await deleteDb(`messages/msg-3/likes/${staffUid}`);
    }
  });

  test('dataRequests: throttled validated creates, admin status only, legacy tolerated, audit gone', async () => {
    const suffix = String(Date.now()).slice(-9);
    const keyFor = (tag: string) => `rules${tag}${suffix}abc`.slice(0, 20);
    const key = keyFor('Rat');
    const legacyKey = keyFor('Leg');
    const throttleKey = `throttle-${suffix}`;
    const denial = (res: Response) => [401, 403].includes(res.status);
    const createdAt = Date.now();
    const record = (id: string, overrides: Record<string, unknown> = {}) => ({
      id,
      contact: 'rules-requester@e2e.local',
      description: 'Rules probe request.',
      status: 'open',
      createdAt,
      throttleKey,
      ...overrides,
    });

    try {
      // No throttle node means no public create.
      expect(denial(await put(`dataRequests/${key}`, record(key)))).toBe(true);

      expect((await put(`dataRequestThrottle/${throttleKey}`, { count: 1, windowStart: createdAt })).status)
        .toBe(200);
      expect((await put(`dataRequests/${key}`, record(key))).status).toBe(200);

      // Public create does not grant a public read, even for the same record.
      expect((await get(`dataRequests/${key}`)).status).toBe(401);
      expect((await get('dataRequests')).status).toBe(401);

      // Request ids must be push-shaped so PII cannot ride into the key.
      expect(denial(await put('dataRequests/attacker-chosen-id', record('attacker-chosen-id')))).toBe(true);

      // Every malformed field is denied, not merely some non-200.
      const badCreates: Record<string, unknown>[] = [
        { status: 'closed' },
        { kind: 'removal' },
        { dataClass: 'people' },
        { grantedBy: 'forged' },
        { verifiedAt: Date.now() },
        { createdAt: createdAt - 2 * 86400000 },
        { createdAt: createdAt + 3600000 },
        { contact: 'a'.repeat(201) },
        { contact: '' },
        { description: 'b'.repeat(1001) },
        { throttleKey: undefined },
        { extra: 'nope' },
        { id: 'someone-else' },
      ];
      for (const [index, overrides] of badCreates.entries()) {
        const badKey = keyFor(`X${index}`);
        expect(denial(await put(`dataRequests/${badKey}`, record(badKey, overrides)))).toBe(true);
      }

      const userToken = await signIn('user');
      const staffToken = await signIn('staff');
      const superToken = await signIn('admin');
      const staffUid = await uidForEmail(E2E_USERS.staff.email);
      const superUid = await uidForEmail(E2E_USERS.admin.email);

      expect(denial(await get('dataRequests', userToken))).toBe(true);
      expect((await get('dataRequests', staffToken)).status).toBe(200);

      // Client deletes are denied for every admin, including super (C-125).
      expect(denial(await del(`dataRequests/${key}`, staffToken))).toBe(true);
      expect(denial(await del(`dataRequests/${key}`, superToken))).toBe(true);
      expect((await readDb(`dataRequests/${key}`))).toBeTruthy();

      // A normal admin toggles status; the record contract has no grant path.
      expect((await patch(`dataRequests/${key}`, {
        status: 'closed',
        updatedAt: Date.now(),
        updatedBy: staffUid,
      }, staffToken)).status).toBe(200);
      expect((await patch(`dataRequests/${key}`, {
        status: 'open',
        updatedAt: Date.now(),
        updatedBy: staffUid,
      }, staffToken)).status).toBe(200);

      // Legacy rows keep kind/dataClass; an admin status patch still validates
      // but the legacy fields cannot change.
      await writeDb(`dataRequests/${legacyKey}`, {
        id: legacyKey,
        contact: 'legacy@e2e.local',
        description: 'Legacy row.',
        status: 'open',
        createdAt,
        throttleKey,
        kind: 'removal',
        dataClass: 'people',
      });
      expect((await patch(`dataRequests/${legacyKey}`, {
        status: 'closed',
        updatedAt: Date.now(),
        updatedBy: staffUid,
      }, staffToken)).status).toBe(200);
      expect(denial(await patch(`dataRequests/${legacyKey}`, { kind: 'update' }, staffToken))).toBe(true);

      // The audit node no longer exists, so even super gets no write rule.
      const auditKey = keyFor('Aud');
      expect(denial(await put(`dataRequestAudit/${auditKey}`, {
        requestId: key,
        action: 'removal_granted',
        actorUid: superUid,
        createdAt: Date.now(),
        dataClass: 'people',
      }, superToken))).toBe(true);

      // The throttle stops at ten increments and cannot be reset inside the window.
      const limitKey = `limit-${suffix}`;
      const limitWindow = Date.now();
      expect((await put(`dataRequestThrottle/${limitKey}`, { count: 1, windowStart: limitWindow })).status)
        .toBe(200);
      for (let count = 2; count <= 10; count += 1) {
        expect((await put(`dataRequestThrottle/${limitKey}`, { count, windowStart: limitWindow })).status)
          .toBe(200);
      }
      expect(denial(await put(`dataRequestThrottle/${limitKey}`, { count: 11, windowStart: limitWindow })))
        .toBe(true);
      expect(denial(await put(`dataRequestThrottle/${limitKey}`, { count: 1, windowStart: limitWindow })))
        .toBe(true);
      await deleteDb(`dataRequestThrottle/${limitKey}`);
    } finally {
      for (const id of [key, legacyKey,
        ...Array.from({ length: 13 }, (_, index) => keyFor(`X${index}`))]) {
        await deleteDb(`dataRequests/${id}`);
      }
      await deleteDb('dataRequests/attacker-chosen-id');
      await deleteDb(`dataRequestThrottle/${throttleKey}`);
    }
  });
});
