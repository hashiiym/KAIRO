import crypto from 'node:crypto';
import {
  extractBearerToken,
  getServiceSupabase,
  parseMultipartBuffer,
  readRawBodyBuffer,
} from '../echo/_shared.js';
import { getSharedBudgetManager } from './_budget.js';
import { enforceUserRateAndQuota, verifyAuthenticatedRequest } from '../_authGuard.js';
import {
  DEFAULT_MAX_STT_BYTES,
  DEFAULT_MAX_STT_DURATION_SEC,
  callSarvamSpeechToText,
  computeAudioFingerprint,
  normalizeSttResponse,
  resolveSarvamSttParams,
  validateAndInspectAudioBuffer,
} from './_stt.js';
import { generateMockSttResult } from './_sttMock.js';

export const config = {
  api: {
    bodyParser: false,
  },
  maxDuration: 30,
};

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
      error: 'Sarvam Speech-to-Text is paused via global kill switch (SARVAM_ENABLED=false).',
    });
  }

  // 1. Authenticate caller strictly from verified session (never trust browser userId)
  const auth = await verifyAuthenticatedRequest(req, { ...deps, adminClient });
  const caller = auth.ok ? auth.user : null;
  const allowGuestMock =
    isMockMode &&
    String(env.SARVAM_ENABLE_GUEST_MOCK ?? 'false').trim().toLowerCase() === 'true';

  if (!caller?.id && !allowGuestMock) {
    return res.status(401).json({
      error: auth.error || 'Authentication required. Sign in before calling Sarvam Speech-to-Text.',
    });
  }

  const callerId = caller?.id || 'mock-guest-local';
  const quota = enforceUserRateAndQuota({
    userId: callerId,
    bucket: 'sarvam_stt',
    rpmLimit: Number(env.SARVAM_USER_RPM_LIMIT) || 10,
    dailyLimit: Number(env.SARVAM_USER_DAILY_CREDITS) || 40,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }
  const maxBytes = Number(env.SARVAM_STT_MAX_BYTES) || DEFAULT_MAX_STT_BYTES;
  const maxDurationSec = Number(env.SARVAM_STT_MAX_DURATION_SEC) || DEFAULT_MAX_STT_DURATION_SEC;

  let rawBuffer;
  try {
    rawBuffer = await readRawBodyBuffer(req, maxBytes + 131_072);
  } catch (readErr) {
    return res.status(readErr?.status || 413).json({
      error: readErr?.message || 'Audio upload exceeds allowed request size limit.',
    });
  }

  let audioBuffer = rawBuffer;
  let mimeType = String(req.headers?.['content-type'] || '').split(';')[0].trim();
  let languagePref = String(req.headers?.['x-stt-language'] || 'en');
  let subjectHint = String(req.headers?.['x-subject-hint'] || '');
  let requestId = String(req.headers?.['x-request-id'] || '');
  let simulateScenario = String(req.headers?.['x-simulate-scenario'] || '');

  if (String(req.headers?.['content-type'] || '').toLowerCase().includes('multipart/form-data')) {
    const form = parseMultipartBuffer(rawBuffer, req.headers['content-type']);
    if (!form?.files?.file?.buffer) {
      return res.status(400).json({ error: 'Audio upload must include a "file" field.' });
    }
    audioBuffer = form.files.file.buffer;
    const headerSlice = form.files.file.mimeType || '';
    mimeType = headerSlice || form.fields.mime_type || '';
    languagePref = form.fields.language || languagePref;
    subjectHint = form.fields.subject_hint || subjectHint;
    requestId = form.fields.request_id || requestId;
    simulateScenario = form.fields.simulate_scenario || simulateScenario;
  }

  requestId =
    String(requestId || `stt_${crypto.randomUUID()}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 96) || `stt_${crypto.randomUUID()}`;

  // Simulated unsupported audio test scenario
  if (isMockMode && simulateScenario === 'unsupported_audio') {
    return res.status(400).json({
      requestId,
      error: '[MOCK] Unsupported audio format. Expected WebM, OGG, MP4, WAV, MP3, or FLAC.',
    });
  }

  // 2. Server-side audio signature, size, and duration validation (ignores untrusted client duration claims)
  const audioCheck = validateAndInspectAudioBuffer(audioBuffer, mimeType, {
    maxBytes,
    maxDurationSec,
  });
  if (!audioCheck.valid) {
    audioBuffer = null;
    return res.status(audioCheck.status || 400).json({
      requestId,
      error: audioCheck.error,
    });
  }

  const sttParams = resolveSarvamSttParams({
    languagePref,
    model: env.SARVAM_STT_MODEL,
  });

  // 3. Per-user audio fingerprint deduplication scoped cleanly by mock vs live mode
  const modeLabel = isMockMode ? 'mock' : 'live';
  const cacheMap =
    globalThis.__KAIRO_STT_CACHE__ || (globalThis.__KAIRO_STT_CACHE__ = new Map());
  const audioFp = computeAudioFingerprint({
    audioBuffer,
    languageCode: sttParams.languageCode,
    mode: sttParams.mode,
  });
  const cacheKey = `${callerId}::${modeLabel}::${audioFp}`;
  if ((!isMockMode || !simulateScenario) && cacheMap.has(cacheKey)) {
    audioBuffer = null;
    const cached = cacheMap.get(cacheKey);
    return res.status(200).json({
      ...cached,
      duplicate: true,
      budgetSnapshot: budgetManager.getSnapshot(),
    });
  }

  // 4. Reserve budget BEFORE executing transcription
  const reservation = await budgetManager.reserve({
    requestId,
    userId: callerId,
    product: 'stt',
    model: sttParams.model,
    mode: isMockMode ? 'mock' : 'live',
    audioSeconds: audioCheck.serverEstimatedSeconds,
  });

  if (!reservation.allowed) {
    audioBuffer = null;
    return res.status(reservation.status || 402).json({
      requestId,
      error: reservation.message,
      budgetSnapshot: reservation.snapshot,
    });
  }

  // 5. Execute transcription in volatile memory ONLY (zero permanent audio storage)
  try {
    const rawResult = isMockMode
      ? generateMockSttResult({ languagePref, simulateScenario, subjectHint })
      : await (deps.callSttFn || callSarvamSpeechToText)({
          apiKey: env.SARVAM_API_KEY,
          audioBuffer,
          mimeType,
          ext: audioCheck.ext,
          model: sttParams.model,
          languageCode: sttParams.languageCode,
          mode: sttParams.mode,
        });

    audioBuffer = null; // Release temporary audio buffer immediately

    const normalized = normalizeSttResponse({
      requestId,
      model: sttParams.model,
      mode: isMockMode ? 'mock' : 'live',
      sttMode: sttParams.mode,
      rawResult,
      audioSeconds: audioCheck.serverEstimatedSeconds,
    });

    const settled = await budgetManager.finalize({
      requestId,
      status: normalized.transcript ? 'completed' : 'failed',
      audioSeconds: audioCheck.serverEstimatedSeconds,
      errorCode: normalized.transcript ? null : 'empty_speech',
      usedPersistentDb: reservation.usedPersistentDb,
    });

    if (!normalized.transcript) {
      return res.status(422).json({
        ...normalized,
        budgetSnapshot: settled.snapshot,
      });
    }

    const payload = {
      ...normalized,
      duplicate: false,
      usage: {
        audioSeconds: audioCheck.serverEstimatedSeconds,
        confirmedCredits: settled.confirmedCredits,
        confirmedInr: settled.confirmedInr,
      },
      budgetSnapshot: settled.snapshot,
    };

    cacheMap.set(cacheKey, payload);
    if (cacheMap.size > 100) {
      const oldestKey = cacheMap.keys().next().value;
      cacheMap.delete(oldestKey);
    }

    return res.status(200).json(payload);
  } catch (sttErr) {
    audioBuffer = null;
    const status = sttErr?.status || 502;
    await budgetManager.finalize({
      requestId,
      status: 'failed',
      errorCode: String(sttErr?.code || `http_${status}`),
      usedPersistentDb: reservation.usedPersistentDb,
    });

    return res.status(status).json({
      requestId,
      status: 'error',
      provider: 'sarvam',
      model: sttParams.model,
      mode: isMockMode ? 'mock' : 'live',
      error: sttErr?.message || 'Unable to transcribe audio right now.',
      budgetSnapshot: budgetManager.getSnapshot(),
    });
  }
}
