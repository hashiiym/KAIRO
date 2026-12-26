import crypto from 'node:crypto';
import { extractBearerToken, getServiceSupabase } from '../echo/_shared.js';
import { getSharedBudgetManager } from '../sarvam/_budget.js';
import { enforceUserRateAndQuota, verifyAuthenticatedRequest } from '../_authGuard.js';
import { DEFAULT_SARVAM_MODEL } from '../sarvam/_provider.js';
import {
  buildCurriculumOrgRequest,
  callSarvamOrganizeCurriculum,
  classifyCurriculumDuplicates,
  normalizeOrganizedCurriculum,
} from '../sarvam/_docAi.js';
import { generateMockOrganizedCurriculum } from '../sarvam/_docMock.js';
import { getSharedDocJobStore } from '../sarvam/_docStore.js';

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

async function resolveCallerUser(req, adminClient) {
  const token = extractBearerToken(req);
  if (!token || !adminClient) return null;
  try {
    const { data, error } = await adminClient.auth.getUser(token);
    if (error || !data?.user?.id) return null;
    return data.user;
  } catch {
    return null;
  }
}

export default async function handler(req, res, deps = {}) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const env = deps.env || process.env;
  const adminClient = deps.adminClient !== undefined ? deps.adminClient : getServiceSupabase();
  const budgetManager = deps.budgetManager || getSharedBudgetManager({ adminClient, env });
  const jobStore = deps.jobStore || getSharedDocJobStore({ adminClient });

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
      error: 'Sarvam AI organization is paused via global kill switch (SARVAM_ENABLED=false).',
    });
  }

  const auth = await verifyAuthenticatedRequest(req, { ...deps, adminClient });
  const caller = auth.ok ? auth.user : null;
  const allowGuestMock =
    isMockMode &&
    String(env.SARVAM_ENABLE_GUEST_MOCK ?? 'false').trim().toLowerCase() === 'true';

  if (!caller?.id && !allowGuestMock) {
    return res.status(401).json({
      error: auth.error || 'Authentication required. Sign in before organizing extracted curriculum.',
    });
  }
  const callerId = caller?.id || 'mock-guest-local';
  const quota = enforceUserRateAndQuota({
    userId: callerId,
    bucket: 'doc_ai_organize',
    rpmLimit: 15,
    dailyLimit: 60,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }

  const body = parseJsonBody(req);
  if (!body || !body.jobId) {
    return res.status(400).json({ error: 'Missing jobId for curriculum organization.' });
  }

  const job = await jobStore.getJobById(String(body.jobId));
  if (!job) {
    return res.status(404).json({ error: 'Document extraction job not found.' });
  }
  if (job.userId !== callerId) {
    return res.status(403).json({ error: 'Forbidden: cannot access another user extraction job.' });
  }

  if (!Array.isArray(job.pageTexts) || job.pageTexts.length === 0) {
    return res.status(400).json({
      error: 'Document extraction is not complete yet. Poll job status first.',
    });
  }

  // Fetch existing Classroom rows for duplicate classification (prefer DB for signed-in user, fallback client snapshot)
  let existingRows = Array.isArray(body.existingClassroomRows) ? body.existingClassroomRows : [];
  if (adminClient && caller?.id && existingRows.length === 0) {
    try {
      const { data } = await adminClient
        .from('classroom')
        .select('id, subject, module_name, topic')
        .eq('user_id', caller.id);
      if (Array.isArray(data)) existingRows = data;
    } catch {}
  }

  // Return cached organized curriculum without consuming extra Sarvam 105B credits
  if (job.organizedCurriculum && !body.forceReorganize) {
    const annotated = classifyCurriculumDuplicates(job.organizedCurriculum, existingRows);
    return res.status(200).json({
      jobId: job.id,
      curriculum: annotated,
      cacheHit: true,
      mode: job.mode,
      model: env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL,
      budgetSnapshot: budgetManager.getSnapshot(),
    });
  }

  const requestId = `org_${crypto.randomUUID()}`;
  const model = env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL;
  const orgRequest = buildCurriculumOrgRequest({
    pageTexts: job.pageTexts,
    filename: job.filename,
    subjectHint: String(body.subjectHint || '').slice(0, 80),
    model,
  });

  const estInputTokens = Math.ceil(JSON.stringify(orgRequest.messages).length / 3.5);
  const reservation = await budgetManager.reserve({
    requestId,
    userId: callerId,
    product: 'chat',
    model,
    mode: isMockMode ? 'mock' : 'live',
    estimatedInputTokens: estInputTokens,
    estimatedOutputTokens: orgRequest.max_tokens,
  });

  if (!reservation.allowed) {
    return res.status(reservation.status || 402).json({
      error: reservation.message,
      budgetSnapshot: reservation.snapshot,
    });
  }

  try {
    const rawCompletion = isMockMode
      ? generateMockOrganizedCurriculum({
          pageTexts: job.pageTexts,
          simulateScenario: body.simulateScenario || job.simulateScenario || 'success',
        })
      : await (deps.callSarvamOrgFn || callSarvamOrganizeCurriculum)({
          apiKey: env.SARVAM_API_KEY,
          requestPayload: orgRequest,
        });

    const structured = normalizeOrganizedCurriculum(rawCompletion, {
      docWarnings: job.warnings || [],
    });

    const settled = await budgetManager.finalize({
      requestId,
      status: 'completed',
      inputTokens: structured.usage.inputTokens,
      outputTokens: structured.usage.outputTokens,
      usedPersistentDb: reservation.usedPersistentDb,
    });

    await jobStore.updateJob(job.id, callerId, {
      organizedCurriculum: structured,
      organizationRequestId: requestId,
    });

    const annotated = classifyCurriculumDuplicates(structured, existingRows);

    return res.status(200).json({
      jobId: job.id,
      curriculum: annotated,
      cacheHit: false,
      mode: isMockMode ? 'mock' : 'live',
      model,
      usage: {
        ...structured.usage,
        confirmedCredits: settled.confirmedCredits,
        confirmedInr: settled.confirmedInr,
      },
      budgetSnapshot: settled.snapshot,
    });
  } catch (err) {
    await budgetManager.finalize({
      requestId,
      status: 'failed',
      errorCode: String(err?.status || 'org_failed'),
      usedPersistentDb: reservation.usedPersistentDb,
    });
    return res.status(err?.status || 502).json({
      error: err?.message || 'Unable to organize extracted curriculum cleanly.',
      budgetSnapshot: budgetManager.getSnapshot(),
    });
  }
}
