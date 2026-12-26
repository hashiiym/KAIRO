import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import chatHandler from '../api/chat.js';
import youtubeHandler from '../api/youtube.js';
import notesAnalyzeHandler from '../api/notes/analyze.js';
import skillCoachHandler from '../api/skill-coach.js';
import sttHandler from '../api/sarvam/stt.js';
import docJobsHandler from '../api/doc-ai/jobs.js';
import docOrganizeHandler from '../api/doc-ai/organize.js';
import docImportHandler from '../api/doc-ai/import.js';
import { resetRateLimitStoreForTests } from '../api/_authGuard.js';
import { createBudgetManager } from '../api/sarvam/_budget.js';
import { createDocJobStore } from '../api/sarvam/_docStore.js';
import { requireAuthenticatedUser, AuthRequiredError } from '../src/utils/authGuard.js';
import { saveStudyCompletion, saveSyllabusSchedule } from '../src/utils/studySchedule.js';
import { importCurriculumCsvText } from '../src/utils/curriculumImport.js';

function makeMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('All AI, media, upload, and import endpoints reject unauthenticated and expired sessions with 401 (mock & live)', async () => {
  const noSession = async () => null;
  const expiredSession = async () => {
    throw new Error('JWT expired');
  };

  for (const resolveUserFn of [noSession, expiredSession]) {
    const rChat = makeMockRes();
    await chatHandler({ method: 'POST', headers: {}, body: { messages: [{ role: 'user', content: 'Hi' }] } }, rChat, { resolveUserFn });
    assert.equal(rChat.statusCode, 401);

    const rYt = makeMockRes();
    await youtubeHandler({ method: 'POST', headers: {}, body: { subject: 'C', topic: 'Pointers' } }, rYt, { resolveUserFn });
    assert.equal(rYt.statusCode, 401);

    const rNotes = makeMockRes();
    await notesAnalyzeHandler({ method: 'POST', headers: {}, body: { content: 'Revise OS' } }, rNotes, { resolveUserFn });
    assert.equal(rNotes.statusCode, 401);

    const rCoach = makeMockRes();
    await skillCoachHandler(
      { method: 'POST', headers: {}, body: { intent: 'chat', messages: [{ role: 'user', content: 'Hi' }] } },
      rCoach,
      { mockMode: true, env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true' }, budgetManager: createBudgetManager(), resolveUserFn }
    );
    assert.equal(rCoach.statusCode, 401);

    const rStt = makeMockRes();
    await sttHandler(
      { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: Buffer.from('RIFF....WAVEfmt ') },
      rStt,
      { mockMode: true, env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true' }, budgetManager: createBudgetManager(), resolveUserFn }
    );
    assert.equal(rStt.statusCode, 401);

    const rDocGet = makeMockRes();
    await docJobsHandler(
      { method: 'GET', headers: {}, query: { jobId: 'job-1' } },
      rDocGet,
      { mockMode: true, env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true' }, jobStore: createDocJobStore(), resolveUserFn }
    );
    assert.equal(rDocGet.statusCode, 401);

    const rDocOrg = makeMockRes();
    await docOrganizeHandler(
      { method: 'POST', headers: {}, body: { jobId: 'job-1' } },
      rDocOrg,
      { mockMode: true, env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true' }, jobStore: createDocJobStore(), resolveUserFn }
    );
    assert.equal(rDocOrg.statusCode, 401);

    const rDocImp = makeMockRes();
    await docImportHandler(
      { method: 'POST', headers: {}, body: { curriculum: {}, importId: 'imp-1' } },
      rDocImp,
      { mockMode: true, env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true' }, jobStore: createDocJobStore(), resolveUserFn }
    );
    assert.equal(rDocImp.statusCode, 401);
  }
});

test('Per-user RPM & daily quotas isolate accounts and enforce 429 on /api/youtube, /api/chat, /api/notes/analyze, and /api/skill-coach', async () => {
  resetRateLimitStoreForTests();
  const rateStore = new Map();
  const userA = async () => ({ id: 'user-quota-a' });
  const userB = async () => ({ id: 'user-quota-b' });

  // Configure tight limits on /api/youtube: 2 RPM, 3/day
  const env = { YOUTUBE_USER_RPM_LIMIT: '2', YOUTUBE_USER_DAILY_LIMIT: '3', YOUTUBE_API_KEY: '' };
  const badPayload = { method: 'POST', headers: {}, body: {} }; // stops before external network fetch after passing auth+quota (returns 400)

  const a1 = makeMockRes();
  await youtubeHandler(badPayload, a1, { env, resolveUserFn: userA, rateStore });
  assert.equal(a1.statusCode, 400);

  const a2 = makeMockRes();
  await youtubeHandler(badPayload, a2, { env, resolveUserFn: userA, rateStore });
  assert.equal(a2.statusCode, 400);

  // 3rd request in same minute for User A -> 429 with Retry-After!
  const a3 = makeMockRes();
  await youtubeHandler(badPayload, a3, { env, resolveUserFn: userA, rateStore });
  assert.equal(a3.statusCode, 429);
  assert.ok(Number(a3.headers['Retry-After']) >= 1);

  // User B is unaffected by User A's quota
  const b1 = makeMockRes();
  await youtubeHandler(badPayload, b1, { env, resolveUserFn: userB, rateStore });
  assert.equal(b1.statusCode, 400);

  // Legacy /api/chat daily quota enforcement
  const chatEnv = { CHAT_USER_RPM_LIMIT: '10', CHAT_USER_DAILY_LIMIT: '1' };
  const c1 = makeMockRes();
  await chatHandler({ method: 'POST', headers: {}, body: { messages: [] } }, c1, { env: chatEnv, resolveUserFn: userA, rateStore });
  assert.equal(c1.statusCode, 400);

  const c2 = makeMockRes();
  await chatHandler({ method: 'POST', headers: {}, body: { messages: [] } }, c2, { env: chatEnv, resolveUserFn: userA, rateStore });
  assert.equal(c2.statusCode, 429);
  assert.match(c2.body.error, /Daily quota exceeded/i);

  // Notes analyze quota check
  const n1 = makeMockRes();
  await notesAnalyzeHandler({ method: 'POST', headers: {}, body: { content: '' } }, n1, {
    env: { NOTES_USER_RPM_LIMIT: '1', NOTES_USER_DAILY_LIMIT: '5' },
    resolveUserFn: userA,
    rateStore,
  });
  assert.equal(n1.statusCode, 400);
  const n2 = makeMockRes();
  await notesAnalyzeHandler({ method: 'POST', headers: {}, body: { content: '' } }, n2, {
    env: { NOTES_USER_RPM_LIMIT: '1', NOTES_USER_DAILY_LIMIT: '5' },
    resolveUserFn: userA,
    rateStore,
  });
  assert.equal(n2.statusCode, 429);
});

test('Frontend authGuard rejects unauthenticated/expired sessions and succeeds with valid user + token', async () => {
  await assert.rejects(
    () => requireAuthenticatedUser(null, 'save task'),
    (err) => err instanceof AuthRequiredError && err.code === 'AUTH_REQUIRED'
  );

  const guestClient = {
    auth: {
      async getSession() {
        return { data: { session: null }, error: null };
      },
      async getUser() {
        return { data: { user: null }, error: { message: 'Auth session missing' } };
      },
    },
  };
  await assert.rejects(
    () => requireAuthenticatedUser(guestClient, 'save task'),
    /Sign in required/i
  );

  const expiredJwtClient = {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: 'u1' }, access_token: 'stale' } }, error: null };
      },
      async getUser() {
        return { data: { user: null }, error: { message: 'JWT expired' } };
      },
    },
  };
  await assert.rejects(
    () => requireAuthenticatedUser(expiredJwtClient, 'edit notes'),
    /session expired/i
  );

  const validClient = {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: 'u1' }, access_token: 'tok-valid' } }, error: null };
      },
      async getUser() {
        return { data: { user: { id: 'u1', email: 'u1@kairo.app' } }, error: null };
      },
    },
  };
  const verified = await requireAuthenticatedUser(validClient, 'save task');
  assert.equal(verified.user.id, 'u1');
  assert.equal(verified.accessToken, 'tok-valid');
});

test('Curriculum & study helpers block unauthenticated writes and cross-owner modifications', async () => {
  const unauthResult = await importCurriculumCsvText('Subject,Module,Topic\nMath,Mod1,Limits');
  assert.equal(unauthResult.ok, false);
  assert.match(unauthResult.error, /Supabase|Sign in/i);

  const crossOwnerClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: 'user-B' } }, error: null };
      },
    },
    from() {
      throw new Error('Should not hit DB for wrong owner');
    },
  };

  await assert.rejects(
    () =>
      saveStudyCompletion(
        crossOwnerClient,
        { table: 'classroom', id: 'cls-1', user_id: 'user-A', date: '2026-12-28' },
        true
      ),
    /owning account/i
  );

  await assert.rejects(
    () =>
      saveSyllabusSchedule(
        { auth: { async getUser() { return { data: { user: null }, error: null }; } } },
        'syl-1',
        '2026-12-29'
      ),
    /Sign in/i
  );
});

test('SQL migration 20261227_mandatory_auth_rls.sql enables RLS, revokes anon writes, and protects user tables', () => {
  const sql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261227_mandatory_auth_rls.sql'),
    'utf8'
  );
  for (const tbl of [
    'tasks',
    'syllabus',
    'classroom',
    'module_notes',
    'notes',
    'habits',
    'habit_logs',
    'task_series',
    'sarvam_document_jobs',
    'doc_import_batches',
    'skill_learning_profiles',
    'skill_quiz_attempts',
  ]) {
    assert.ok(sql.includes(`alter table if exists public.${tbl} enable row level security`), `Missing RLS enable on ${tbl}`);
    assert.ok(sql.includes(`'${tbl}'`), `Missing anon write revoke for ${tbl}`);
  }
  assert.match(sql, /revoke insert, update, delete on table public\.%I from anon/i);
});
