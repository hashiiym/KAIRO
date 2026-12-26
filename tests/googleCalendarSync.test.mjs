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
  assertDbOk,
  buildGoogleEventFromTask,
  computeStableGoogleEventId,
  ensureValidAccessToken,
  flushPendingOutbox,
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

function makeStatefulSupabase(initialTables = {}, options = {}) {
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

    const matchRow = (r) =>
      filters.every(([op, col, val]) => {
        if (op === 'eq') return r[col] === val;
        if (op === 'in') return Array.isArray(val) && val.includes(r[col]);
        if (op === 'lte') return String(r[col] || '') <= String(val);
        return true;
      });

    const applyFilters = (rows) => rows.filter(matchRow);

    const exec = async () => {
      if (options.failTable === name && (!options.failOp || options.failOp === operation)) {
        return { data: null, error: { message: `Simulated DB error on ${name}.${operation}` } };
      }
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
        const remaining = rows.filter((r) => !matchRow(r));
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
      in(col, vals) {
        filters.push(['in', col, vals]);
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
    tasks: [
      {
        id: 't-retry',
        user_id: 'u-1',
        title: 'Offline Task',
        date: '2026-12-28',
        time: '09:00',
        sync_to_google: true,
        sync_revision: 1,
      },
    ],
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

test('Pre-delete queue preserves Google event IDs across local deletion and only removes link after Google HTTP 204', async () => {
  const db = makeStatefulSupabase({
    tasks: [
      { id: 't-del-1', user_id: 'u-1', title: 'Synced 1', date: '2026-12-28', sync_to_google: true, sync_revision: 2 },
      { id: 't-del-2', user_id: 'u-1', title: 'Synced 2', date: '2026-12-29', sync_to_google: true, sync_revision: 2 },
    ],
    google_calendar_connections: [
      {
        user_id: 'u-1',
        calendar_id: 'primary',
        encrypted_refresh_token: encryptSecretToken('ref-1', TEST_ENV),
        encrypted_access_token: encryptSecretToken('acc-1', TEST_ENV),
        access_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        status: 'connected',
      },
    ],
    google_calendar_sync_links: [
      { id: 'lnk-1', user_id: 'u-1', calendar_id: 'primary', task_id: 't-del-1', google_event_id: 'ge-del-1', is_kairo_managed: true },
      { id: 'lnk-2', user_id: 'u-1', calendar_id: 'primary', task_id: 't-del-2', google_event_id: 'ge-del-2', is_kairo_managed: true },
    ],
    google_calendar_events: [
      { id: 'e-1', user_id: 'u-1', calendar_id: 'primary', google_event_id: 'ge-del-1', title: 'Synced 1' },
      { id: 'e-2', user_id: 'u-1', calendar_id: 'primary', google_event_id: 'ge-del-2', title: 'Synced 2' },
    ],
  });

  // 1. Pre-delete queue runs before local SQL delete
  const resQueue = makeRes();
  await handler(
    { method: 'POST', query: { action: 'queue_delete' }, headers: {}, body: { taskIds: ['t-del-1', 't-del-2'] } },
    resQueue,
    { env: TEST_ENV, adminClient: db, resolveUserFn: async () => ({ id: 'u-1' }) }
  );
  assert.equal(resQueue.statusCode, 200);
  assert.equal(resQueue.body.queued, 2);
  assert.equal(db.tables.google_calendar_sync_links[0].sync_status, 'pending_delete');

  // 2. Simulate Postgres ON DELETE SET NULL setting task_id = null on links and removing local tasks
  db.tables.tasks = [];
  db.tables.google_calendar_sync_links.forEach((l) => {
    l.task_id = null;
  });

  // 3. Google API temporary 503 failure -> MUST NOT delete sync links yet; keeps outbox items!
  const resFailDel = makeRes();
  await handler(
    { method: 'POST', query: { action: 'delete_task' }, headers: {}, body: { taskIds: ['t-del-1', 't-del-2'] } },
    resFailDel,
    {
      env: TEST_ENV,
      adminClient: db,
      resolveUserFn: async () => ({ id: 'u-1' }),
      fetchFn: async () => ({ ok: false, status: 503, json: async () => ({ error: { message: 'Backend down' } }) }),
    }
  );
  assert.equal(resFailDel.statusCode, 202);
  assert.equal(db.tables.google_calendar_sync_links.length, 2);
  assert.equal(db.tables.google_calendar_outbox.length, 2);

  // 4. Outbox flush once Google returns 204 deletes both Google events and cleans up links/events
  db.tables.google_calendar_outbox.forEach((o) => {
    o.next_retry_at = new Date(Date.now() - 1000).toISOString();
  });
  const deletedUrls = [];
  const flushRes = await flushPendingOutbox({
    userId: 'u-1',
    accessToken: 'acc-1',
    adminClient: db,
    fetchFn: async (url, init) => {
      if (init.method === 'DELETE') deletedUrls.push(url);
      return { ok: true, status: 204, json: async () => null };
    },
  });
  assert.equal(flushRes.flushed, 2);
  assert.equal(deletedUrls.length, 2);
  assert.ok(deletedUrls.some((u) => u.includes('ge-del-1')));
  assert.ok(deletedUrls.some((u) => u.includes('ge-del-2')));
  assert.equal(db.tables.google_calendar_sync_links.length, 0);
  assert.equal(db.tables.google_calendar_events.length, 0);
});

test('Deterministic event ID + 409 recovery prevents duplicates, and stale revisions are skipped safely', async () => {
  const db = makeStatefulSupabase({
    tasks: [
      { id: 'task-idem-1', user_id: 'u-1', title: 'Latest Local Edit', date: '2026-12-28', time: '10:00', sync_to_google: true, sync_revision: 5 },
    ],
  });
  const stableId = computeStableGoogleEventId('u-1', 'task-idem-1');
  assert.match(stableId, /^kairo[a-f0-9]{40}$/);

  const calls = [];
  const pushRes = await pushSingleTaskToGoogle({
    userId: 'u-1',
    task: db.tables.tasks[0],
    operation: 'upsert',
    taskRevision: 5,
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async (url, init) => {
      calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : null });
      if (init.method === 'POST') {
        assert.equal(JSON.parse(init.body).id, stableId);
        // Simulate concurrent creation already finished on Google -> HTTP 409
        return { ok: false, status: 409, json: async () => ({ error: { message: 'Requested entity already exists' } }) };
      }
      if (init.method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ id: stableId, etag: '"etag_existing"' }) };
      }
      // PUT succeeds without duplicate
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: stableId,
          etag: '"etag_5"',
          summary: 'Latest Local Edit',
          start: { dateTime: '2026-12-28T10:00:00Z' },
          end: { dateTime: '2026-12-28T11:00:00Z' },
        }),
      };
    },
  });
  assert.equal(pushRes.googleEventId, stableId);
  assert.equal(calls.map((c) => c.method).join(','), 'POST,GET,PUT');
  assert.equal(db.tables.google_calendar_sync_links.length, 1);

  // Stale retry with older revision=2 MUST be ignored cleanly
  const staleRes = await pushSingleTaskToGoogle({
    userId: 'u-1',
    task: { ...db.tables.tasks[0], title: 'Stale Old Title', sync_revision: 2 },
    taskRevision: 2,
    operation: 'upsert',
    accessToken: 'tok-1',
    adminClient: db,
    fetchFn: async () => {
      throw new Error('Stale retry should never hit Google API');
    },
  });
  assert.equal(staleRes.skippedStale, true);
  assert.equal(db.tables.google_calendar_sync_links[0].last_synced_title, 'Latest Local Edit');
});

test('Backend enforces task ownership, opt-in flag, cross-account cleanup, cleared fields & remote delete conflicts', async () => {
  const db = makeStatefulSupabase({
    tasks: [
      { id: 't-other', user_id: 'u-2', title: 'Secret Task', date: '2026-12-28', sync_to_google: true },
      { id: 't-optout', user_id: 'u-1', title: 'Private Task', date: '2026-12-28', sync_to_google: false },
      {
        id: 't-rem-del',
        user_id: 'u-1',
        title: 'Locally Updated Before Remote Delete',
        date: '2026-12-30',
        time: '15:00',
        notes: 'Keep me',
        sync_to_google: true,
        sync_revision: 3,
      },
      {
        id: 't-clear',
        user_id: 'u-1',
        title: 'Cleared Fields Task',
        date: '2026-12-30',
        time: '09:00',
        notes: 'Old notes',
        sync_to_google: true,
        sync_revision: 2,
      },
    ],
    google_calendar_connections: [
      {
        user_id: 'u-1',
        google_email: 'old.account@gmail.com',
        calendar_id: 'primary',
        encrypted_refresh_token: encryptSecretToken('ref-old', TEST_ENV),
        encrypted_access_token: encryptSecretToken('acc-old', TEST_ENV),
        access_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        sync_token: 'old_tok_secret',
        status: 'connected',
      },
    ],
    google_calendar_sync_links: [
      {
        id: 'lnk-rem-del',
        user_id: 'u-1',
        calendar_id: 'primary',
        task_id: 't-rem-del',
        google_event_id: 'ge-rem-del',
        last_synced_title: 'Original Shared Title',
        last_synced_date: '2026-12-30',
        last_synced_start_time: '15:00',
        last_synced_notes: 'Old note',
      },
      {
        id: 'lnk-clear',
        user_id: 'u-1',
        calendar_id: 'primary',
        task_id: 't-clear',
        google_event_id: 'ge-clear',
        last_synced_title: 'Cleared Fields Task',
        last_synced_date: '2026-12-30',
        last_synced_start_time: '09:00',
        last_synced_notes: 'Old notes',
      },
    ],
    google_calendar_events: [
      { id: 'old-evt', user_id: 'u-1', calendar_id: 'primary', google_event_id: 'ge-rem-del', title: 'Old' },
    ],
  });

  // 1. Cross-user ownership blocked (403)
  const resForbidden = makeRes();
  await handler(
    { method: 'POST', query: { action: 'push_task' }, headers: {}, body: { task: { id: 't-other' } } },
    resForbidden,
    { env: TEST_ENV, adminClient: db, resolveUserFn: async () => ({ id: 'u-1' }) }
  );
  assert.equal(resForbidden.statusCode, 403);

  // 2. Non-opted-in task skipped
  const resSkip = makeRes();
  await handler(
    { method: 'POST', query: { action: 'push_task' }, headers: {}, body: { task: { id: 't-optout' } } },
    resSkip,
    { env: TEST_ENV, adminClient: db, resolveUserFn: async () => ({ id: 'u-1' }) }
  );
  assert.equal(resSkip.statusCode, 200);
  assert.equal(resSkip.body.result.skipped, true);

  // 3. Remote cancellation with unsynced local changes preserves conflict & cleared Google fields clear KAIRO fields
  const pullRes = await runIncrementalGooglePull({
    connection: db.tables.google_calendar_connections[0],
    accessToken: 'acc-old',
    adminClient: db,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        nextSyncToken: 'tok_after_clear',
        items: [
          { id: 'ge-rem-del', status: 'cancelled' },
          {
            id: 'ge-clear',
            status: 'confirmed',
            etag: '"e-cleared"',
            summary: 'Cleared Fields Task',
            description: '',
            start: { date: '2026-12-30' },
            end: { date: '2026-12-31' },
          },
        ],
      }),
    }),
  });
  assert.equal(pullRes.detectedConflicts, 1);
  assert.equal(db.tables.tasks.find((t) => t.id === 't-rem-del').title, 'Locally Updated Before Remote Delete');
  const conflictLnk = db.tables.google_calendar_sync_links.find((l) => l.id === 'lnk-rem-del');
  assert.equal(conflictLnk.sync_status, 'conflict');
  assert.equal(conflictLnk.conflict_payload.deletedRemotely, true);
  // Cleared notes & time applied cleanly
  const clearedTask = db.tables.tasks.find((t) => t.id === 't-clear');
  assert.equal(clearedTask.notes, '');
  assert.equal(clearedTask.time, null);

  // 4. Resolve deletedRemotely via keep_kairo -> re-creates Google event cleanly!
  const resRecreate = makeRes();
  await handler(
    {
      method: 'POST',
      query: { action: 'resolve_conflict' },
      headers: {},
      body: { linkId: 'lnk-rem-del', resolution: 'keep_kairo' },
    },
    resRecreate,
    {
      env: TEST_ENV,
      adminClient: db,
      resolveUserFn: async () => ({ id: 'u-1' }),
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          id: computeStableGoogleEventId('u-1', 't-rem-del'),
          etag: '"recreated-etag"',
          summary: 'Locally Updated Before Remote Delete',
          start: { dateTime: '2026-12-30T15:00:00Z' },
          end: { dateTime: '2026-12-30T16:00:00Z' },
        }),
      }),
    }
  );
  assert.equal(resRecreate.statusCode, 200);
  assert.equal(resRecreate.body.resolution, 'keep_kairo');

  // 5. Reconnecting with a DIFFERENT Google email clears old events, links, outbox & sync_token!
  const state = signOAuthState(
    { userId: 'u-1', codeVerifier: 'pkce', origin: 'https://openkairo.vercel.app', exp: Date.now() + 60_000 },
    TEST_ENV
  );
  const resSwitch = makeRes();
  await handler(
    { method: 'GET', query: { code: 'auth-code-2', state }, headers: {} },
    resSwitch,
    {
      env: TEST_ENV,
      adminClient: db,
      fetchFn: async (url) => {
        if (url.includes('oauth2.googleapis.com/token')) {
          return { ok: true, status: 200, json: async () => ({ access_token: 'acc-new', refresh_token: 'ref-new', expires_in: 3600 }) };
        }
        if (url.includes('/userinfo')) {
          return { ok: true, status: 200, json: async () => ({ email: 'new.account@gmail.com' }) };
        }
        if (url.includes('/events/watch')) {
          return { ok: true, status: 200, json: async () => ({ resourceId: 'res-new', expiration: String(Date.now() + 3600_000) }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            nextSyncToken: 'new_account_tok',
            items: [{ id: 'new-acc-evt', status: 'confirmed', summary: 'New Account Meeting', start: { date: '2026-12-31' }, end: { date: '2027-01-01' } }],
          }),
        };
      },
    }
  );
  assert.equal(resSwitch.statusCode, 302);
  assert.equal(db.tables.google_calendar_connections[0].google_email, 'new.account@gmail.com');
  assert.equal(db.tables.google_calendar_connections[0].sync_token, 'new_account_tok');
  assert.equal(db.tables.google_calendar_events.length, 1);
  assert.equal(db.tables.google_calendar_events[0].google_event_id, 'new-acc-evt');
  assert.equal(db.tables.google_calendar_sync_links.length, 0);
});

test('assertDbOk fails loud on database errors instead of reporting silent success', async () => {
  const failingDb = makeStatefulSupabase(
    { google_calendar_connections: [{ user_id: 'u-1', status: 'connected', access_token_expires_at: new Date(Date.now() - 5000).toISOString(), encrypted_refresh_token: encryptSecretToken('ref', TEST_ENV) }] },
    { failTable: 'google_calendar_events', failOp: 'upsert' }
  );
  assert.throws(() => assertDbOk({ error: { message: 'permission denied' } }, 'Test op'), /permission denied/);

  await assert.rejects(
    () =>
      pushSingleTaskToGoogle({
        userId: 'u-1',
        task: { id: 't-db-err', title: 'DB Err', date: '2026-12-28' },
        accessToken: 'tok',
        adminClient: failingDb,
        fetchFn: async () => ({
          ok: true,
          status: 200,
          json: async () => ({ id: 'ge-x', etag: '"e"', summary: 'DB Err', start: { date: '2026-12-28' }, end: { date: '2026-12-29' } }),
        }),
      }),
    /Simulated DB error on google_calendar_events\.upsert/
  );
});
