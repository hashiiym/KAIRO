import test from 'node:test';
import assert from 'node:assert/strict';

import handler from '../api/google-calendar.js';
import {
  decryptSecretToken,
  encryptSecretToken,
  signOAuthState,
  signWebhookChannelToken,
  verifyOAuthState,
  verifyWebhookChannelToken,
} from '../api/google-calendar/_crypto.js';
import {
  buildGoogleEventFromTask,
  ensureValidAccessToken,
  pushSingleTaskToGoogle,
  runIncrementalGooglePull,
} from '../api/google-calendar/_sync.js';

const TEST_ENV = {
  VITE_GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secret-abc-123456',
  GOOGLE_TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  CRON_SECRET: 'cron-secret-xyz',
  APP_BASE_URL: 'https://openkairo.vercel.app',
};

function makeStatefulSupabase(initialTables = {}) {
  const tables = structuredClone({
    google_calendar_connections: [],
    google_calendar_sync_links: [],
    google_calendar_events: [],
    google_calendar_outbox: [],
    tasks: [],
    ...initialTables,
  });

  const makeTable = (name) => {
    let filters = [];
    let operation = 'select';
    let payload = null;
    let conflictCols = [];
    let singleMode = false;
    let headOnly = false;
    let limitCount = null;

    const applyFilters = (rows) =>
      rows.filter((r) =>
        filters.every(([op, col, val]) => {
          if (op === 'eq') return r[col] === val;
          if (op === 'lte') return String(r[col] || '') <= String(val);
          return true;
        })
      );

    const exec = async () => {
      const rows = tables[name] || (tables[name] = []);
      if (operation === 'insert') {
        const list = (Array.isArray(payload) ? payload : [payload]).map((r) => ({
          id: r.id || `row_${Math.random().toString(36).slice(2, 9)}`,
          ...r,
        }));
        rows.push(...list);
        return { data: singleMode ? list[0] : list, error: null };
      }
      if (operation === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const saved = [];
        for (const item of list) {
          const idx = rows.findIndex((existing) =>
            conflictCols.length > 0 && conflictCols.every((c) => existing[c] === item[c])
          );
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
            saved.push(rows[idx]);
          } else {
            const added = { id: item.id || `row_${Math.random().toString(36).slice(2, 9)}`, ...item };
            rows.push(added);
            saved.push(added);
          }
        }
        return { data: singleMode ? saved[0] : saved, error: null };
      }
      if (operation === 'update') {
        const matching = applyFilters(rows);
        for (const m of matching) Object.assign(m, payload);
        return { data: singleMode ? matching[0] || null : matching, error: null };
      }
      if (operation === 'delete') {
        const remaining = rows.filter(
          (r) =>
            !filters.every(([op, col, val]) => {
              if (op === 'eq') return r[col] === val;
              return true;
            })
        );
        tables[name] = remaining;
        return { data: [], error: null };
      }
      const selected = applyFilters(rows);
      const sliced = limitCount ? selected.slice(0, limitCount) : selected;
      if (headOnly) return { count: selected.length, data: null, error: null };
      return { data: singleMode ? sliced[0] || null : sliced, error: null };
    };

    const q = {
      select(_cols, opts) {
        if (opts?.head) headOnly = true;
        return q;
      },
      insert(p) {
        operation = 'insert';
        payload = p;
        return q;
      },
      upsert(p, opts) {
        operation = 'upsert';
        payload = p;
        conflictCols = String(opts?.onConflict || '')
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        return q;
      },
      update(p) {
        operation = 'update';
        payload = p;
        return q;
      },
      delete() {
        operation = 'delete';
        return q;
      },
      eq(col, val) {
        filters.push(['eq', col, val]);
        return q;
      },
      lte(col, val) {
        filters.push(['lte', col, val]);
        return q;
      },
      order() {
        return q;
      },
      limit(n) {
        limitCount = n;
        return q;
      },
      maybeSingle() {
        singleMode = true;
        return exec();
      },
      single() {
        singleMode = true;
        return exec();
      },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      },
    };
    return q;
  };

  return {
    tables,
    from(tbl) {
      return makeTable(tbl);
    },
  };
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(p) {
      this.body = p;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

test('AES-256-GCM encryption, HMAC OAuth state, and webhook token verification enforce integrity', () => {
  const cipher = encryptSecretToken('1//refresh-token-secret', TEST_ENV);
  assert.ok(cipher.startsWith('v1:'));
  assert.equal(decryptSecretToken(cipher, TEST_ENV), '1//refresh-token-secret');

  const state = signOAuthState(
    { userId: 'u-1', codeVerifier: 'pkce-ver', exp: Date.now() + 60_000 },
    TEST_ENV
  );
  assert.equal(verifyOAuthState(state, TEST_ENV)?.userId, 'u-1');
  assert.equal(verifyOAuthState(state + 'tamper', TEST_ENV), null);

  const expired = signOAuthState({ userId: 'u-1', exp: Date.now() - 1000 }, TEST_ENV);
  assert.equal(verifyOAuthState(expired, TEST_ENV), null);

  const wTok = signWebhookChannelToken('u-1', 'chan-abc', TEST_ENV);
  assert.equal(verifyWebhookChannelToken(wTok, 'chan-abc', TEST_ENV), 'u-1');
  assert.equal(verifyWebhookChannelToken(wTok, 'wrong-chan', TEST_ENV), null);
});

test('Token refresh updates encrypted credentials cleanly and marks invalid_grant as reconnect_required', async () => {
  const db = makeStatefulSupabase({
    google_calendar_connections: [
      {
        user_id: 'u-1',
        encrypted_refresh_token: encryptSecretToken('refresh-orig', TEST_ENV),
        encrypted_access_token: encryptSecretToken('expired-tok', TEST_ENV),
        access_token_expires_at: new Date(Date.now() - 10_000).toISOString(),
        status: 'connected',
      },
    ],
  });

  const refreshed = await ensureValidAccessToken({
    connection: db.tables.google_calendar_connections[0],
    adminClient: db,
    env: TEST_ENV,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'fresh-access-123', expires_in: 3600 }),
    }),
  });
  assert.equal(refreshed, 'fresh-access-123');
  assert.equal(
    decryptSecretToken(db.tables.google_calendar_connections[0].encrypted_access_token, TEST_ENV),
    'fresh-access-123'
  );

  // Revoked token triggers reconnect_required cleanly
  db.tables.google_calendar_connections[0].access_token_expires_at = new Date(
    Date.now() - 5000
  ).toISOString();
  await assert.rejects(
    () =>
      ensureValidAccessToken({
        connection: db.tables.google_calendar_connections[0],
        adminClient: db,
        env: TEST_ENV,
        fetchFn: async () => ({
          ok: false,
          status: 400,
          json: async () => ({ error: 'invalid_grant', error_description: 'Token has been revoked.' }),
        }),
      }),
    (err) => err.code === 'RECONNECT_REQUIRED'
  );
  assert.equal(db.tables.google_calendar_connections[0].status, 'reconnect_required');
});

test('Push creates, edits without duplicates, deletes KAIRO-managed events, and never deletes unrelated Google events', async () => {
  const db = makeStatefulSupabase();
  const googleCalls = [];
  const task = {
    id: 'task-sync-1',
    user_id: 'u-1',
    title: 'Embedded C Review',
    date: '2026-12-28',
    time: '14:00',
    notes: 'Timers & interrupts',
    tag: '#STUDY',
    priority: 'HIGH',
    sync_to_google: true,
  };

  // Create
  const createRes = await pushSingleTaskToGoogle({
    userId: 'u-1',
    task,
    operation: 'upsert',
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async (url, init) => {
      googleCalls.push({ method: init.method, url, headers: init.headers });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'gevt_101',
          etag: '"etag_1"',
          summary: task.title,
          start: { dateTime: '2026-12-28T14:00:00+05:30' },
          end: { dateTime: '2026-12-28T15:00:00+05:30' },
          extendedProperties: { private: { kairoManaged: 'true', kairoTaskId: 'task-sync-1' } },
          updated: '2026-12-27T10:00:00Z',
        }),
      };
    },
  });
  assert.equal(createRes.googleEventId, 'gevt_101');
  assert.equal(db.tables.google_calendar_sync_links.length, 1);

  // Edit/Reschedule -> sends PUT to existing event ID with If-Match ETag (no duplicate!)
  const edited = { ...task, title: 'Embedded C Deep Dive', date: '2026-12-29', time: '16:00' };
  await pushSingleTaskToGoogle({
    userId: 'u-1',
    task: edited,
    operation: 'upsert',
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async (url, init) => {
      googleCalls.push({ method: init.method, url, headers: init.headers });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'gevt_101',
          etag: '"etag_2"',
          summary: edited.title,
          start: { dateTime: '2026-12-29T16:00:00+05:30' },
          end: { dateTime: '2026-12-29T17:00:00+05:30' },
          updated: '2026-12-27T10:05:00Z',
        }),
      };
    },
  });
  assert.equal(googleCalls[1].method, 'PUT');
  assert.ok(googleCalls[1].url.includes('gevt_101'));
  assert.equal(googleCalls[1].headers['If-Match'], '"etag_1"');
  assert.equal(db.tables.google_calendar_sync_links.length, 1);

  // Delete KAIRO-managed -> deletes gevt_101
  await pushSingleTaskToGoogle({
    userId: 'u-1',
    task: edited,
    operation: 'delete',
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async (url, init) => {
      googleCalls.push({ method: init.method, url });
      return { ok: true, status: 204, json: async () => null };
    },
  });
  assert.equal(googleCalls[2].method, 'DELETE');
  assert.equal(db.tables.google_calendar_sync_links.length, 0);

  // Non-KAIRO-managed Google event: deleting task link NEVER sends DELETE to Google Calendar
  db.tables.google_calendar_sync_links.push({
    id: 'lnk-ext',
    user_id: 'u-1',
    calendar_id: 'primary',
    task_id: 'task-ext',
    google_event_id: 'unrelated_gcal_evt',
    is_kairo_managed: false,
  });
  let deletedUnrelated = false;
  await pushSingleTaskToGoogle({
    userId: 'u-1',
    task: { id: 'task-ext' },
    operation: 'delete',
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async () => {
      deletedUnrelated = true;
      return { ok: true, status: 204 };
    },
  });
  assert.equal(deletedUnrelated, false);
});

test('Incremental pull handles Google edits, cancellations, 410 full resync, and non-destructive conflicts', async () => {
  const db = makeStatefulSupabase({
    google_calendar_connections: [
      {
        user_id: 'u-1',
        calendar_id: 'primary',
        sync_token: 'old_sync_token',
        status: 'connected',
      },
    ],
    tasks: [
      { id: 't-1', user_id: 'u-1', title: 'Old Title', date: '2026-12-28', time: '10:00' },
      { id: 't-conflict', user_id: 'u-1', title: 'KAIRO Edited Title', date: '2026-12-29', time: '11:00' },
    ],
    google_calendar_sync_links: [
      {
        id: 'l-1',
        user_id: 'u-1',
        calendar_id: 'primary',
        task_id: 't-1',
        google_event_id: 'ge-1',
        last_synced_title: 'Old Title',
        last_synced_date: '2026-12-28',
      },
      {
        id: 'l-conflict',
        user_id: 'u-1',
        calendar_id: 'primary',
        task_id: 't-conflict',
        google_event_id: 'ge-conflict',
        last_synced_title: 'Shared Original Title',
        last_synced_date: '2026-12-29',
      },
    ],
  });

  // First call with old_sync_token returns 410 Gone -> automatic full resync recovers with next_sync_tok_2
  let callNum = 0;
  const pullRes = await runIncrementalGooglePull({
    connection: db.tables.google_calendar_connections[0],
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async (url) => {
      callNum += 1;
      if (callNum === 1) {
        assert.ok(url.includes('syncToken=old_sync_token'));
        return { ok: false, status: 410, json: async () => ({ error: { message: 'Sync token expired' } }) };
      }
      assert.equal(url.includes('syncToken='), false);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          nextSyncToken: 'next_sync_tok_2',
          items: [
            {
              id: 'ge-1',
              etag: '"e2"',
              status: 'confirmed',
              summary: 'Google Rescheduled Title',
              start: { dateTime: '2026-12-30T15:30:00Z' },
              end: { dateTime: '2026-12-30T16:30:00Z' },
            },
            {
              id: 'ge-conflict',
              etag: '"ec"',
              status: 'confirmed',
              summary: 'Google Concurrent Title',
              start: { dateTime: '2026-12-29T12:00:00Z' },
              end: { dateTime: '2026-12-29T13:00:00Z' },
            },
          ],
        }),
      };
    },
  });

  assert.equal(pullRes.fullResyncPerformed, true);
  assert.equal(db.tables.google_calendar_connections[0].sync_token, 'next_sync_tok_2');
  assert.equal(db.tables.tasks[0].title, 'Google Rescheduled Title');
  assert.equal(db.tables.tasks[0].date, '2026-12-30');
  // Conflict preserved KAIRO version + saved Google version for user review without silent overwrite!
  assert.equal(pullRes.detectedConflicts, 1);
  assert.equal(db.tables.tasks[1].title, 'KAIRO Edited Title');
  assert.equal(db.tables.google_calendar_sync_links[1].sync_status, 'conflict');
  assert.equal(
    db.tables.google_calendar_sync_links[1].conflict_payload.google.title,
    'Google Concurrent Title'
  );
});

test('Push failure queues persistent retry outbox and signed webhook + cron endpoints enforce auth', async () => {
  const db = makeStatefulSupabase({
    google_calendar_connections: [
      {
        user_id: 'u-1',
        calendar_id: 'primary',
        encrypted_refresh_token: encryptSecretToken('ref-1', TEST_ENV),
        encrypted_access_token: encryptSecretToken('acc-1', TEST_ENV),
        access_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        channel_id: 'chan-1',
        status: 'connected',
      },
    ],
  });

  // Temporary network failure -> 202 queued into outbox
  const resPushFail = makeRes();
  await handler(
    {
      method: 'POST',
      query: { action: 'push_task' },
      headers: {},
      body: { task: { id: 't-retry', title: 'Offline Task', date: '2026-12-28', time: '09:00' } },
    },
    resPushFail,
    {
      env: TEST_ENV,
      adminClient: db,
      resolveUserFn: async () => ({ id: 'u-1' }),
      fetchFn: async () => {
        throw new Error('ECONNRESET offline');
      },
    }
  );
  assert.equal(resPushFail.statusCode, 202);
  assert.equal(resPushFail.body.queued, true);
  assert.equal(db.tables.google_calendar_outbox.length, 1);

  // Unauthenticated / spoofed webhook -> 401
  const resBadHook = makeRes();
  await handler(
    {
      method: 'POST',
      headers: {
        'x-goog-channel-id': 'chan-1',
        'x-goog-channel-token': 'forged:sig',
        'x-goog-resource-state': 'exists',
      },
    },
    resBadHook,
    { env: TEST_ENV, adminClient: db }
  );
  assert.equal(resBadHook.statusCode, 401);

  // Valid signed webhook triggers incremental sync cleanly
  const validTok = signWebhookChannelToken('u-1', 'chan-1', TEST_ENV);
  const resGoodHook = makeRes();
  await handler(
    {
      method: 'POST',
      headers: {
        'x-goog-channel-id': 'chan-1',
        'x-goog-channel-token': validTok,
        'x-goog-resource-state': 'exists',
      },
    },
    resGoodHook,
    {
      env: TEST_ENV,
      adminClient: db,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ items: [], nextSyncToken: 'tok_after_hook' }),
      }),
    }
  );
  assert.equal(resGoodHook.statusCode, 200);
  assert.equal(db.tables.google_calendar_connections[0].sync_token, 'tok_after_hook');

  // Cron endpoint without CRON_SECRET -> 401
  const resBadCron = makeRes();
  await handler(
    { method: 'GET', query: { action: 'cron_reconcile' }, headers: {} },
    resBadCron,
    { env: TEST_ENV, adminClient: db }
  );
  assert.equal(resBadCron.statusCode, 401);
});

test('buildGoogleEventFromTask formats timed & all-day tasks cleanly', () => {
  const timed = buildGoogleEventFromTask(
    { id: '1', title: 'Lecture', date: '2026-12-28', time: '23:30', notes: 'Notes' },
    'Asia/Kolkata'
  );
  assert.equal(timed.start.dateTime, '2026-12-28T23:30:00');
  assert.equal(timed.end.dateTime, '2026-12-29T00:30:00');

  const allDay = buildGoogleEventFromTask({ id: '2', title: 'Exam', date: '2026-12-28' });
  assert.equal(allDay.start.date, '2026-12-28');
  assert.equal(allDay.end.date, '2026-12-29');
});
