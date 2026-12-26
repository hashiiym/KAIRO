import { getServiceSupabase } from '../echo/_shared.js';
import { enforceUserRateAndQuota, verifyAuthenticatedRequest } from '../_authGuard.js';
import { buildClassroomRowsFromCurriculum } from '../sarvam/_docAi.js';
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
  const jobStore = deps.jobStore || getSharedDocJobStore({ adminClient });

  const isMockMode =
    typeof deps.mockMode === 'boolean'
      ? deps.mockMode
      : String(env.SARVAM_MOCK_MODE ?? 'true').trim().toLowerCase() !== 'false';

  const auth = await verifyAuthenticatedRequest(req, { ...deps, adminClient });
  const caller = auth.ok ? auth.user : null;
  const allowGuestMock =
    isMockMode &&
    String(env.SARVAM_ENABLE_GUEST_MOCK ?? 'false').trim().toLowerCase() === 'true';

  if (!caller?.id && !allowGuestMock) {
    return res.status(401).json({ error: auth.error || 'Authentication required. Sign in before importing into Classroom.' });
  }

  const callerId = caller?.id || 'mock-guest-local';
  const quota = enforceUserRateAndQuota({
    userId: callerId,
    bucket: 'doc_ai_import',
    rpmLimit: 15,
    dailyLimit: 60,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }
  const body = parseJsonBody(req);
  if (!body || !body.curriculum || !body.importId) {
    return res.status(400).json({ error: 'Missing curriculum or importId.' });
  }

  if (isMockMode && body.simulateScenario === 'failed_import') {
    return res.status(500).json({
      error: '[MOCK] Simulated database error during Classroom import. Zero topics were inserted.',
    });
  }

  const jobId = body.jobId ? String(body.jobId) : null;
  if (jobId) {
    const job = await jobStore.getJobById(jobId);
    if (job && job.userId !== callerId) {
      return res.status(403).json({ error: 'Forbidden: job belongs to another account.' });
    }
  }

  const rowsToInsert = buildClassroomRowsFromCurriculum(body.curriculum, {
    startingOrder: Number(body.startingOrder) || 1,
    userId: caller?.id || null,
  });

  if (rowsToInsert.length === 0) {
    return res.status(400).json({ error: 'No selected topics to import.' });
  }

  // Idempotent batch check prevents duplicate imports from retries / double clicks
  const importId = String(body.importId).trim().slice(0, 128);
  const batchCheck = await jobStore.recordImportBatch({
    userId: callerId,
    jobId,
    importId,
    insertedCount: rowsToInsert.length,
    skippedDuplicates: Number(body.skippedDuplicates) || 0,
  });

  if (batchCheck.duplicate) {
    return res.status(409).json({
      duplicate: true,
      error: 'This import batch has already been confirmed.',
    });
  }

  // When authenticated Supabase session + adminClient are active, insert server-verified rows directly;
  // otherwise return validated canonical rows for authenticated browser Supabase client write.
  if (adminClient && caller?.id) {
    const { data: insertedRows, error: insErr } = await adminClient
      .from('classroom')
      .insert(rowsToInsert)
      .select();

    if (insErr) {
      return res.status(500).json({
        error: `Classroom database insert failed: ${insErr.message}`,
      });
    }

    if (jobId) {
      await jobStore.updateJob(jobId, callerId, { importStatus: 'imported' });
    }

    return res.status(201).json({
      imported: true,
      cloudWritten: true,
      insertedCount: insertedRows?.length || rowsToInsert.length,
      rows: insertedRows || rowsToInsert,
    });
  }

  if (jobId) {
    await jobStore.updateJob(jobId, callerId, { importStatus: 'imported' });
  }

  return res.status(200).json({
    imported: true,
    cloudWritten: false,
    insertedCount: rowsToInsert.length,
    rows: rowsToInsert,
  });
}
