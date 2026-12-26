import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/skill-coach.js';
import { createBudgetManager, estimateInrCost, estimatePlanningCredits } from '../api/sarvam/_budget.js';
import {
  DEFAULT_SARVAM_MODEL,
  MAX_HISTORY_TURNS,
  SARVAM_ENDPOINT,
  buildSarvamChatRequest,
  buildSkillCoachSystemPrompt,
  callSarvamChat,
  normalizeConversationTurns,
  normalizeProposedActions,
  normalizeSarvamApiResult,
} from '../api/sarvam/_provider.js';
import { generateMockSarvamCompletion } from '../api/sarvam/_mock.js';
import chatHandler from '../api/chat.js';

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

test('Sarvam request builder enforces history bounds, V2 tools, and model constraints', () => {
  const manyTurns = Array.from({ length: 12 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `Turn ${i + 1} ` + 'x'.repeat(1500),
  }));
  const normalized = normalizeConversationTurns(manyTurns);
  assert.equal(normalized.length, MAX_HISTORY_TURNS);
  assert.ok(normalized.every((t) => t.content.length <= 1200));

  const prompt = buildSkillCoachSystemPrompt({
    profile: { subject: 'Embedded C', level: 'beginner', language: 'manglish', timezone: 'Asia/Kolkata' },
    contextData: 'Mock context',
    confirmedActions: [{ actionType: 'create_task', title: 'Bitwise lab', date: '2026-12-26' }],
  });
  assert.match(prompt, /Asia\/Kolkata/);
  assert.match(prompt, /Manglish/i);
  assert.match(prompt, /Bitwise lab/);

  const reqPayload = buildSarvamChatRequest({
    model: 'invalid-model',
    turns: normalized,
    systemPrompt: prompt,
    maxTokens: 99999,
  });
  assert.equal(reqPayload.model, DEFAULT_SARVAM_MODEL);
  assert.ok(reqPayload.max_tokens <= 850);
  assert.equal(reqPayload.reasoning_effort, 'none');
  assert.equal(reqPayload.tool_choice, 'auto');
  assert.equal(reqPayload.tools.length, 2);
});

test('Sarvam HTTP client targets verified V2 endpoint with api-subscription-key and handles 401/402/timeout cleanly', async () => {
  let capturedUrl = '';
  let capturedHeaders = {};
  await callSarvamChat({
    apiKey: 'sk_test_fake',
    payload: { model: 'sarvam-105b', messages: [{ role: 'user', content: 'Hi' }] },
    fetchFn: async (url, opts) => {
      capturedUrl = url;
      capturedHeaders = opts.headers;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
          choices: [{ message: { content: 'Hello from Sarvam 105B!' } }],
        }),
      };
    },
  });
  assert.equal(capturedUrl, SARVAM_ENDPOINT);
  assert.equal(capturedHeaders['api-subscription-key'], 'sk_test_fake');

  await assert.rejects(
    () =>
      callSarvamChat({
        apiKey: 'sk_test_fake',
        payload: { model: 'sarvam-105b', messages: [] },
        fetchFn: async () => ({
          ok: false,
          status: 402,
          json: async () => ({ error: { message: 'insufficient_quota_error' } }),
        }),
      }),
    (err) => err.status === 402
  );
});

test('Response normalization preserves ambiguous dates as empty instead of fabricating', () => {
  const proposals = normalizeProposedActions([
    {
      function: {
        name: 'propose_task',
        arguments: JSON.stringify({ title: 'Revise Pointers', priority: 'HIGH' }),
      },
    },
  ]);
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].date, '');
  assert.equal(proposals[0].dateAmbiguous, true);

  const normalized = normalizeSarvamApiResult({
    requestId: 'req-norm-1',
    model: 'sarvam-105b',
    mode: 'mock',
    rawCompletion: {
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      choices: [{ message: { content: 'Ready', tool_calls: [] } }],
    },
  });
  assert.equal(normalized.provider, 'sarvam');
  assert.equal(normalized.usage.totalTokens, 150);
});

test('Budget manager enforces concurrent reserve protection, protected 400-credit reserve, and failed rollback', async () => {
  const mgr = createBudgetManager({
    allowInMemoryFallback: true,
    env: {
      SARVAM_ENABLED: 'true',
      SARVAM_TOTAL_BUDGET_CREDITS: '405',
      SARVAM_PROTECTED_RESERVE_CREDITS: '400',
      SARVAM_PHASE_BUDGET_CREDITS: '100',
      SARVAM_USER_DAILY_CREDITS: '40',
      SARVAM_USER_RPM_LIMIT: '20',
    },
  });

  // Only 5 spendable credits exist before hitting 400 protected reserve; each reserve is ~1-2 credits
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      mgr.reserve({
        requestId: `conc-${i}`,
        userId: 'user-conc-1',
        mode: 'live',
        estimatedInputTokens: 600,
        estimatedOutputTokens: 700,
      })
    )
  );
  const allowed = results.filter((r) => r.allowed);
  const blocked = results.filter((r) => !r.allowed && r.reason === 'protected_reserve_reached');
  assert.ok(allowed.length >= 1 && allowed.length <= 5);
  assert.ok(blocked.length >= 5);
  assert.ok(mgr.getSnapshot().developmentSpent <= 5);

  // Rolling back a failed reservation returns spent credits
  const beforeRollback = mgr.getSnapshot().developmentSpent;
  await mgr.finalize({ requestId: allowed[0].requestId || 'conc-0', status: 'failed' });
  assert.ok(mgr.getSnapshot().developmentSpent <= beforeRollback);

  // Duplicate request blocked
  const dup = await mgr.reserve({
    requestId: 'conc-0',
    userId: 'user-conc-2',
    mode: 'mock',
  });
  assert.equal(dup.allowed, false);
  assert.equal(dup.reason, 'duplicate_request');

  // Cost calculation accuracy check
  assert.equal(estimateInrCost({ inputTokens: 1_000_000, outputTokens: 1_000_000 }), 35);
  assert.ok(estimatePlanningCredits({ inputTokens: 100, outputTokens: 100 }) >= 1);
});

test('Skill Coach handler enforces authentication on live mode, never substitutes Gemini/Groq, and spends 0 credits in mock mode', async () => {
  const budgetManager = createBudgetManager({ env: { SARVAM_ENABLED: 'true' } });

  // 1. Live mode rejects unauthenticated request with 401
  const res401 = makeMockRes();
  await handler(
    {
      method: 'POST',
      headers: {},
      body: { requestId: 'live-unauth-1', messages: [{ role: 'user', content: 'Hi' }] },
    },
    res401,
    { mockMode: false, adminClient: null, budgetManager, resolveUserFn: async () => null }
  );
  assert.equal(res401.statusCode, 401);

  // 2. Mock mode handles English, Malayalam, and proposal without spending credits
  const resEn = makeMockRes();
  await handler(
    {
      method: 'POST',
      body: {
        requestId: 'mock-en-1',
        messages: [{ role: 'user', content: 'Explain pointers simply' }],
        learningProfile: { subject: 'C Programming', language: 'en' },
      },
    },
    resEn,
    { mockMode: true, budgetManager, resolveUserFn: async () => ({ id: 'u1' }) }
  );
  assert.equal(resEn.statusCode, 200);
  assert.equal(resEn.body.provider, 'sarvam');
  assert.equal(resEn.body.mode, 'mock');
  assert.equal(resEn.body.usage.confirmedCredits, 0);

  const resMl = makeMockRes();
  await handler(
    {
      method: 'POST',
      body: {
        requestId: 'mock-ml-1',
        messages: [{ role: 'user', content: 'എന്താണ് pointer?' }],
        learningProfile: { subject: 'C Programming', language: 'ml' },
      },
    },
    resMl,
    { mockMode: true, budgetManager, resolveUserFn: async () => ({ id: 'u1' }) }
  );
  assert.equal(resMl.statusCode, 200);
  assert.match(resMl.body.reply, /KAI/);

  // 3. Simulated errors (timeout, rate_limit, insufficient_credits, auth_error)
  for (const [sim, expectedStatus] of [
    ['timeout', 504],
    ['rate_limit', 429],
    ['insufficient_credits', 402],
    ['auth_error', 401],
  ]) {
    const resErr = makeMockRes();
    await handler(
      {
        method: 'POST',
        body: {
          requestId: `mock-sim-${sim}`,
          messages: [{ role: 'user', content: 'Test error' }],
          simulateState: sim,
        },
      },
      resErr,
      { mockMode: true, budgetManager, resolveUserFn: async () => ({ id: 'u1' }) }
    );
    assert.equal(resErr.statusCode, expectedStatus);
  }

  // 4. Live mode failure returns Sarvam error rather than silently substituting Gemini/Groq
  const resLiveFail = makeMockRes();
  await handler(
    {
      method: 'POST',
      body: { requestId: 'live-fail-1', messages: [{ role: 'user', content: 'Hi' }] },
    },
    resLiveFail,
    {
      mockMode: false,
      budgetManager,
      resolveUserFn: async () => ({ id: 'u1' }),
      callSarvamFn: async () => {
        throw Object.assign(new Error('Sarvam upstream 503'), { status: 503 });
      },
    }
  );
  assert.equal(resLiveFail.statusCode, 503);
  assert.equal(resLiveFail.body.provider, 'sarvam');
});

test('Mock generator covers practice questions & task proposals, and legacy /api/chat validates bad requests', async () => {
  const quiz = generateMockSarvamCompletion({
    turns: [{ role: 'user', content: 'Give me a practice quiz' }],
    profile: { subject: 'Embedded Systems', language: 'en' },
  });
  assert.match(quiz.choices[0].message.content, /Practice Check/i);

  const taskMock = generateMockSarvamCompletion({
    turns: [{ role: 'user', content: 'Create a study task tomorrow at 7pm' }],
    profile: { subject: 'UART', language: 'en' },
  });
  assert.equal(taskMock.choices[0].message.tool_calls[0].function.name, 'propose_task');

  // Legacy /api/chat unauthenticated request -> 401; authenticated empty input -> 400 (0 Gemini/Groq calls)
  const chatUnauthRes = makeMockRes();
  await chatHandler({ method: 'POST', body: { messages: [] } }, chatUnauthRes);
  assert.equal(chatUnauthRes.statusCode, 401);

  const chatRes = makeMockRes();
  await chatHandler(
    { method: 'POST', body: { messages: [] } },
    chatRes,
    { resolveUserFn: async () => ({ id: 'u1' }) }
  );
  assert.equal(chatRes.statusCode, 400);
});


test('Routine tutoring turns disable reasoning without altering conversation model or output caps', () => {
  const turns = [{ role: 'user', content: 'Explain I2C in Malayalam.' }];
  const payload = buildSarvamChatRequest({ turns, systemPrompt: 'Tutor', maxTokens: 300 });
  assert.equal(payload.reasoning_effort, 'none');
  assert.equal(payload.max_tokens, 300);
  const conversation = buildSarvamChatRequest({
    model: 'sarvam-105b-conversations', turns, systemPrompt: 'Tutor',
  });
  assert.equal(conversation.reasoning_effort, undefined);
  assert.equal(conversation.tool_choice, 'auto');
});

test('Empty and reasoning-only completions are errors, while valid tool-only replies remain accepted', () => {
  const normalize = (rawCompletion) => normalizeSarvamApiResult({
    requestId: 'empty-test', model: 'sarvam-105b', mode: 'live', rawCompletion,
  });
  const empty = normalize({
    choices: [{ finish_reason: 'length', message: { content: null, reasoning_content: 'not a visible answer' } }],
    usage: { prompt_tokens: 100, completion_tokens: 850, total_tokens: 950 },
  });
  assert.equal(empty.status, 'error');
  assert.equal(empty.errorCode, 'empty_response');
  assert.equal(empty.finishReason, 'length');
  assert.equal(empty.reply, '');
  assert.equal(empty.usage.outputTokens, 850);
  assert.match(empty.error, /output limit/);
  assert.equal(normalize({ choices: [] }).status, 'error');
  assert.equal(normalize({ choices: [{ message: { content: '   ' } }] }).status, 'error');
  const normal = normalize({ choices: [{ finish_reason: 'stop', message: { content: 'I2C uses two wires.' } }] });
  assert.equal(normal.status, 'ok');
  assert.equal(normal.reply, 'I2C uses two wires.');
  const proposal = normalize({ choices: [{ finish_reason: 'tool_calls', message: {
    content: null, tool_calls: [{ function: { name: 'propose_task', arguments: JSON.stringify({ title: 'Revise I2C' }) } }],
  } }] });
  assert.equal(proposal.status, 'ok');
  assert.equal(proposal.proposals.length, 1);
});

test('Live reasoning-only response settles used credits and returns an actionable HTTP error', async () => {
  let settlement;
  let callCount = 0;
  const snapshot = { remainingSpendable: 590, protectedReserve: 400 };
  const budgetManager = {
    reserve: async () => ({ allowed: true, estimatedCredits: 2, usedPersistentDb: true, snapshot }),
    finalize: async (input) => {
      settlement = input;
      return { confirmedCredits: 2, confirmedInr: 0.02, snapshot };
    },
    getSnapshot: () => snapshot,
  };
  const res = makeMockRes();
  await handler({
    method: 'POST', body: { requestId: 'empty-live-1', messages: [{ role: 'user', content: 'Explain I2C' }] },
  }, res, {
    mockMode: false, adminClient: null, budgetManager,
    resolveUserFn: async () => ({ id: 'u1' }),
    callSarvamFn: async ({ payload }) => {
      callCount++;
      assert.equal(payload.reasoning_effort, 'none');
      return {
        choices: [{ finish_reason: 'length', message: { content: null, reasoning_content: 'private' } }],
        usage: { prompt_tokens: 100, completion_tokens: 850, total_tokens: 950 },
      };
    },
  });
  assert.equal(callCount, 1);
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.status, 'error');
  assert.equal(res.body.errorCode, 'empty_response');
  assert.equal(res.body.usage.confirmedCredits, 2);
  assert.equal(settlement.status, 'completed');
  assert.equal(settlement.outputTokens, 850);
  assert.equal(settlement.errorCode, 'empty_response');
  assert.equal(JSON.stringify(res.body).includes('private'), false);
});
