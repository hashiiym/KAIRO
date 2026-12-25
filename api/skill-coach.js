import crypto from 'node:crypto';
import { getServiceSupabase, extractBearerToken } from './echo/_shared.js';
import { getSharedBudgetManager } from './sarvam/_budget.js';
import { generateMockSarvamCompletion } from './sarvam/_mock.js';
import {
  DEFAULT_SARVAM_MODEL,
  buildSarvamChatRequest,
  buildSkillCoachSystemPrompt,
  callSarvamChat,
  normalizeConversationTurns,
  normalizeLearningProfile,
  normalizeSarvamApiResult,
} from './sarvam/_provider.js';

const defaultBudgetManager = getSharedBudgetManager({
  adminClient: getServiceSupabase(),
  env: process.env,
});

function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return {};
}

async function resolveSessionUser(req, authClient) {
  const token = extractBearerToken(req);
  if (!token || !authClient) return null;
  try {
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data?.user?.id) return null;
    return data.user;
  } catch {
    return null;
  }
}

export default async function handler(req, res, deps = {}) {
  const env = deps.env || process.env;
  const adminClient = deps.adminClient !== undefined ? deps.adminClient : getServiceSupabase();
  const budgetManager = deps.budgetManager || defaultBudgetManager;

  // Safe GET status check (returns non-sensitive mock/live mode + budget summary)
  if (req.method === 'GET') {
    const isMockMode = String(env.SARVAM_MOCK_MODE ?? 'true').trim().toLowerCase() !== 'false';
    const enabled = String(env.SARVAM_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
    return res.status(200).json({
      provider: 'sarvam',
      model: env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL,
      mode: isMockMode ? 'mock' : 'live',
      enabled,
      budget: budgetManager.getSnapshot(),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const body = parseJsonBody(req);
  if (!body) {
    return res.status(400).json({ error: 'Invalid JSON request payload.' });
  }

  const requestId =
    String(body.requestId || `req_${crypto.randomUUID()}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 96) || `req_${crypto.randomUUID()}`;

  const isMockMode =
    typeof deps.mockMode === 'boolean'
      ? deps.mockMode
      : String(env.SARVAM_MOCK_MODE ?? 'true').trim().toLowerCase() !== 'false';

  const enabled =
    typeof deps.enabled === 'boolean'
      ? deps.enabled
      : String(env.SARVAM_ENABLED ?? 'true').trim().toLowerCase() !== 'false';

  if (!enabled) {
    return res.status(503).json({
      requestId,
      status: 'disabled',
      provider: 'sarvam',
      model: env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL,
      mode: isMockMode ? 'mock' : 'live',
      error: 'Sarvam Skill Coach is disabled by server configuration (SARVAM_ENABLED=false).',
    });
  }

  // 1. Authenticate caller from verified Supabase session (never trust browser userId)
  const authFn = deps.resolveUserFn || ((r) => resolveSessionUser(r, adminClient));
  const sessionUser = await authFn(req);

  const allowGuestMock =
    isMockMode &&
    String(env.SARVAM_ENABLE_GUEST_MOCK ?? 'true').trim().toLowerCase() !== 'false' &&
    String(body.simulateState || '').toLowerCase() !== 'auth_error';

  if (!sessionUser?.id && !allowGuestMock) {
    return res.status(401).json({
      requestId,
      status: 'unauthorized',
      provider: 'sarvam',
      model: env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL,
      mode: isMockMode ? 'mock' : 'live',
      error: isMockMode
        ? '[MOCK] Authentication required to access Skill Coach.'
        : 'Sign in required before calling live Sarvam AI.',
    });
  }

  const effectiveUserId = sessionUser?.id || 'mock-guest-local';

  // Optional idempotent action recording endpoint (`intent: 'record_action'`)
  if (body.intent === 'record_action') {
    const actionId = String(body.actionId || '').trim().slice(0, 128);
    const actionType = body.actionType === 'schedule_topic' ? 'schedule_topic' : 'create_task';
    const targetId = String(body.targetId || '').trim().slice(0, 128);
    if (!actionId) {
      return res.status(400).json({ error: 'Missing actionId for idempotency check.' });
    }
    if (adminClient && sessionUser?.id) {
      const { error: dupErr } = await adminClient.from('ai_action_executions').insert([
        {
          user_id: sessionUser.id,
          action_id: actionId,
          action_type: actionType,
          target_id: targetId || null,
        },
      ]);
      if (dupErr && dupErr.code === '23505') {
        return res.status(409).json({
          duplicate: true,
          error: 'Action already confirmed and executed.',
        });
      }
    }
    return res.status(200).json({ recorded: true, actionId });
  }

  // 2. Validate conversation messages & size limits
  const turns = normalizeConversationTurns(body.messages || []);
  if (turns.length === 0) {
    return res.status(400).json({
      requestId,
      status: 'invalid_input',
      provider: 'sarvam',
      error: 'Please enter a valid message.',
    });
  }

  const profile = normalizeLearningProfile(body.learningProfile || {});
  const model = env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL;

  const systemPrompt = buildSkillCoachSystemPrompt({
    profile,
    contextData: body.contextData,
    confirmedActions: body.confirmedActions,
  });

  const payload = buildSarvamChatRequest({
    model,
    turns,
    systemPrompt,
    maxTokens: body.maxTokens,
  });

  // 3. Reserve estimated budget BEFORE executing Sarvam API call
  const estInputTokens = Math.ceil((systemPrompt.length + JSON.stringify(turns).length) / 3.5);
  const reservation = await budgetManager.reserve({
    requestId,
    userId: effectiveUserId,
    product: 'chat',
    model: payload.model,
    mode: isMockMode ? 'mock' : 'live',
    estimatedInputTokens: estInputTokens,
    estimatedOutputTokens: payload.max_tokens,
  });

  if (!reservation.allowed) {
    return res.status(reservation.status || 402).json({
      requestId,
      status: reservation.reason || 'budget_blocked',
      provider: 'sarvam',
      model: payload.model,
      mode: isMockMode ? 'mock' : 'live',
      error: reservation.message,
      budgetSnapshot: reservation.snapshot,
    });
  }

  // 4. Execute either Mock Development Pipeline or Genuine Sarvam V2 Pipeline (zero silent Gemini/Groq failover)
  try {
    const completion = isMockMode
      ? generateMockSarvamCompletion({
          turns,
          profile,
          contextData: body.contextData || '',
          simulateState: body.simulateState,
          timezone: profile.timezone,
        })
      : await (deps.callSarvamFn || callSarvamChat)({
          apiKey: env.SARVAM_API_KEY,
          payload,
        });

    const normalized = normalizeSarvamApiResult({
      requestId,
      model: payload.model,
      mode: isMockMode ? 'mock' : 'live',
      rawCompletion: completion,
      preferredLanguage: profile.language,
    });

    const settled = await budgetManager.finalize({
      requestId,
      status: 'completed',
      inputTokens: normalized.usage.inputTokens,
      outputTokens: normalized.usage.outputTokens,
      usedPersistentDb: reservation.usedPersistentDb,
    });

    return res.status(200).json({
      ...normalized,
      usage: {
        ...normalized.usage,
        estimatedCredits: reservation.estimatedCredits,
        confirmedCredits: settled.confirmedCredits,
        confirmedInr: settled.confirmedInr,
      },
      budgetSnapshot: settled.snapshot,
    });
  } catch (err) {
    const errStatus = err?.status || 502;
    await budgetManager.finalize({
      requestId,
      status: 'failed',
      errorCode: String(err?.code || `http_${errStatus}`),
      usedPersistentDb: reservation.usedPersistentDb,
    });

    return res.status(errStatus).json({
      requestId,
      status: 'error',
      provider: 'sarvam',
      model: payload.model,
      mode: isMockMode ? 'mock' : 'live',
      error: err?.message || 'Unable to reach Sarvam AI right now.',
      budgetSnapshot: budgetManager.getSnapshot(),
    });
  }
}
