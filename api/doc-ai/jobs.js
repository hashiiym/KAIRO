import crypto from 'node:crypto';
import {
  extractBearerToken,
  getServiceSupabase,
  parseMultipartBuffer,
  readRawBodyBuffer,
} from '../echo/_shared.js';
import { getSharedBudgetManager } from '../sarvam/_budget.js';
import { enforceUserRateAndQuota, verifyAuthenticatedRequest } from '../_authGuard.js';
import {
  DEFAULT_MAX_PDF_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  computeDocumentFingerprint,
  fetchSarvamDocJobResults,
  normalizeSarvamDocResults,
  pollSarvamDocJobStatus,
  submitSarvamDocParseJob,
  validateAndInspectPdfBuffer,
} from '../sarvam/_docAi.js';
import { generateMockDocParsePages } from '../sarvam/_docMock.js';
import { getSharedDocJobStore } from '../sarvam/_docStore.js';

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

function sanitizeJobForClient(job) {
  if (!job) return null;
  return {
    id: job.id,
    sarvamJobId: job.sarvamJobId,
    filename: job.filename,
    fileSize: job.fileSize,
    originalPageCount: job.originalPageCount,
    selectedPagesLabel: job.selectedPagesLabel,
    processedPageCount: job.processedPageCount,
    language: job.language,
    outputFormat: job.outputFormat,
    mode: job.mode,
    status: job.status,
    warnings: job.warnings || [],
    pageTexts: job.pageTexts || [],
    organizedCurriculum: job.organizedCurriculum || null,
    importStatus: job.importStatus || 'pending',
    errorMessage: job.errorMessage || null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export default async function handler(req, res, deps = {}) {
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
      error: 'Sarvam Document AI is paused via global kill switch (SARVAM_ENABLED=false).',
    });
  }

  // Authenticate caller strictly from verified session (never trust browser userId)
  const auth = await verifyAuthenticatedRequest(req, { ...deps, adminClient });
  const caller = auth.ok ? auth.user : null;
  const allowGuestMock =
    isMockMode &&
    String(env.SARVAM_ENABLE_GUEST_MOCK ?? 'false').trim().toLowerCase() === 'true';

  if (!caller?.id && !allowGuestMock) {
    return res.status(401).json({
      error: auth.error || 'Authentication required. Sign in before accessing Sarvam Document AI extraction.',
    });
  }

  const callerId = caller?.id || 'mock-guest-local';
  const quota = enforceUserRateAndQuota({
    userId: callerId,
    bucket: req.method === 'POST' ? 'doc_ai_upload' : 'doc_ai_jobs_rw',
    rpmLimit: req.method === 'POST' ? 10 : 30,
    dailyLimit: req.method === 'POST' ? Number(env.DOC_AI_DAILY_UPLOAD_LIMIT) || 20 : 200,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }

  // ── GET: Poll status or fetch normalized extraction results (0 extra credits) ─
  if (req.method === 'GET') {
    const jobId = String(req.query?.jobId || '').trim();
    if (!jobId) {
      return res.status(400).json({ error: 'Missing jobId parameter.' });
    }

    const job = await jobStore.getJobById(jobId);
    if (!job) {
      return res.status(404).json({ error: 'Document extraction job not found.' });
    }
    if (job.userId !== callerId) {
      return res.status(403).json({ error: 'Forbidden: you do not own this document job.' });
    }

    // Already finished: return cached stored result immediately (0 API calls)
    if (['completed', 'partially_completed', 'failed', 'rejected'].includes(job.status)) {
      return res.status(200).json({
        job: sanitizeJobForClient(job),
        cacheHit: true,
        budgetSnapshot: budgetManager.getSnapshot(),
      });
    }

    if (job.mode === 'mock') {
      const nextCount = (job.pollCount || 0) + 1;
      // Transition cleanly on poll: pending -> running -> completed/partially_completed
      if (job.simulateScenario === 'processing' && nextCount < 2) {
        const updated = await jobStore.updateJob(job.id, callerId, {
          status: 'running',
          pollCount: nextCount,
        });
        return res.status(200).json({
          job: sanitizeJobForClient(updated),
          cacheHit: false,
          budgetSnapshot: budgetManager.getSnapshot(),
        });
      }

      try {
        const parsedMock = generateMockDocParsePages({
          filename: job.filename,
          processedPages: job.processedPageCount || 1,
          simulateScenario: job.simulateScenario,
        });

        const updated = await jobStore.updateJob(job.id, callerId, {
          status: parsedMock.status,
          warnings: parsedMock.warnings,
          pageTexts: parsedMock.pageTexts,
          processedPageCount: parsedMock.pageTexts.length,
          pollCount: nextCount,
        });
        return res.status(200).json({
          job: sanitizeJobForClient(updated),
          cacheHit: false,
          budgetSnapshot: budgetManager.getSnapshot(),
        });
      } catch (mockErr) {
        const failed = await jobStore.updateJob(job.id, callerId, {
          status: 'failed',
          errorMessage: mockErr.message,
        });
        return res.status(mockErr.status || 500).json({
          error: mockErr.message,
          job: sanitizeJobForClient(failed),
        });
      }
    }

    // Live polling via GET /doc-ai/v1/job/{sarvamJobId}/status (never resubmits new jobs)
    try {
      const statusPayload = await (deps.pollStatusFn || pollSarvamDocJobStatus)({
        apiKey: env.SARVAM_API_KEY,
        sarvamJobId: job.sarvamJobId,
      });

      const remoteState = String(
        statusPayload?.job_state || statusPayload?.status || 'running'
      ).toLowerCase();

      if (remoteState === 'completed' || remoteState === 'partially_completed') {
        const rawResults = await (deps.fetchResultsFn || fetchSarvamDocJobResults)({
          apiKey: env.SARVAM_API_KEY,
          sarvamJobId: job.sarvamJobId,
        });
        const norm = normalizeSarvamDocResults(rawResults, job.processedPageCount || 1);
        const warnings = [...norm.warnings];
        if (remoteState === 'partially_completed' && warnings.length === 0) {
          warnings.push('Sarvam marked this extraction as partially completed; review all pages carefully.');
        }

        const completedJob = await jobStore.updateJob(job.id, callerId, {
          status: remoteState,
          warnings,
          pageTexts: norm.pageTexts,
          processedPageCount: norm.processedPageCount,
        });

        await budgetManager.finalize({
          requestId: job.requestId,
          status: 'completed',
          documentPages: norm.processedPageCount,
          usedPersistentDb: Boolean(job.usedPersistentDb),
        });

        return res.status(200).json({
          job: sanitizeJobForClient(completedJob),
          cacheHit: false,
          budgetSnapshot: budgetManager.getSnapshot(),
        });
      }

      if (remoteState === 'failed' || remoteState === 'rejected') {
        const errMsg = statusPayload?.error_message || statusPayload?.message || `Document AI job ${remoteState}.`;
        const failedJob = await jobStore.updateJob(job.id, callerId, {
          status: remoteState,
          errorMessage: errMsg,
        });
        await budgetManager.finalize({
          requestId: job.requestId,
          status: 'failed',
          errorCode: remoteState,
          usedPersistentDb: Boolean(job.usedPersistentDb),
        });
        return res.status(422).json({
          error: errMsg,
          job: sanitizeJobForClient(failedJob),
          budgetSnapshot: budgetManager.getSnapshot(),
        });
      }

      const runningJob = await jobStore.updateJob(job.id, callerId, { status: remoteState });
      return res.status(200).json({
        job: sanitizeJobForClient(runningJob),
        cacheHit: false,
        budgetSnapshot: budgetManager.getSnapshot(),
      });
    } catch (pollErr) {
      return res.status(pollErr?.status || 502).json({
        error: pollErr?.message || 'Unable to poll Document AI status cleanly.',
      });
    }
  }

  // ── DELETE: Remove user's stored extraction data & metadata ─────────────────
  if (req.method === 'DELETE') {
    const jobId = String(req.query?.jobId || '').trim();
    if (!jobId) return res.status(400).json({ error: 'Missing jobId parameter.' });
    try {
      const result = await jobStore.deleteJob(jobId, callerId);
      if (!result.deleted) return res.status(404).json({ error: 'Document job not found.' });
      return res.status(200).json(result);
    } catch (delErr) {
      return res.status(delErr?.status || 403).json({ error: delErr.message });
    }
  }

  // ── POST: Validate PDF slice, check fingerprint cache, reserve credits, submit async job ─
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const maxBytes = Number(env.SARVAM_DOC_MAX_BYTES) || DEFAULT_MAX_PDF_BYTES;
  const maxPages = Number(env.SARVAM_DOC_MAX_PAGES) || DEFAULT_MAX_PDF_PAGES;

  // Enforce max 1 active extraction job per user
  const activeJob = await jobStore.findActiveJob(callerId);
  if (activeJob) {
    return res.status(409).json({
      error: 'An extraction job is already in progress. Wait for completion or cancel it first.',
      activeJobId: activeJob.id,
    });
  }

  let rawBuffer;
  try {
    rawBuffer = await readRawBodyBuffer(req, maxBytes + 262_144); // slight multipart boundary overhead
  } catch (readErr) {
    return res.status(readErr?.status || 413).json({
      error: readErr?.message || 'Uploaded PDF exceeds allowed request limit.',
    });
  }

  let pdfBuffer = rawBuffer;
  let filename = 'syllabus.pdf';
  let language = 'en-IN';
  let selectedPagesLabel = '1';
  let originalPageCount = 1;
  let simulateScenario = 'success';

  const ct = String(req.headers?.['content-type'] || '').toLowerCase();
  if (ct.includes('multipart/form-data')) {
    const form = parseMultipartBuffer(rawBuffer, req.headers['content-type']);
    if (!form?.files?.file?.buffer) {
      return res.status(400).json({ error: 'Upload must include a PDF "file" field.' });
    }
    pdfBuffer = form.files.file.buffer;
    filename = form.files.file.filename || form.fields.filename || 'syllabus.pdf';
    language = form.fields.language || 'en-IN';
    selectedPagesLabel = form.fields.selected_pages || '1';
    originalPageCount = Number(form.fields.original_page_count) || 1;
    simulateScenario = form.fields.simulate_scenario || 'success';
  } else {
    filename = String(req.headers?.['x-pdf-filename'] || 'syllabus.pdf');
    language = String(req.headers?.['x-doc-language'] || 'en-IN');
    selectedPagesLabel = String(req.headers?.['x-selected-pages'] || '1');
    originalPageCount = Number(req.headers?.['x-original-pages']) || 1;
    simulateScenario = String(req.headers?.['x-simulate-scenario'] || 'success');
  }

  // Simulated pre-submit failures (mock mode testing)
  if (isMockMode && simulateScenario === 'oversized_pdf') {
    return res.status(413).json({
      error: `[MOCK] PDF exceeds maximum upload size (${(maxBytes / (1024 * 1024)).toFixed(1)} MB).`,
    });
  }
  if (isMockMode && simulateScenario === 'invalid_pdf') {
    return res.status(400).json({
      error: '[MOCK] Invalid PDF signature: please upload an unencrypted PDF file.',
    });
  }

  // 1. Strict server-side PDF signature, size & page count validation (max 5 pages)
  const pdfCheck = await validateAndInspectPdfBuffer(pdfBuffer, { maxBytes, maxPages });
  if (!pdfCheck.valid) {
    return res.status(pdfCheck.status || 400).json({ error: pdfCheck.error });
  }

  // 2. Document fingerprint cache check (identical bytes + pages + language -> 0 credits)
  const fingerprint = computeDocumentFingerprint({
    pdfBuffer,
    selectedPagesLabel,
    language,
    outputFormat: 'json',
  });

  if (simulateScenario === 'success' || !isMockMode) {
    const cachedJob = await jobStore.findCachedByFingerprint(
      callerId,
      fingerprint,
      isMockMode ? 'mock' : 'live'
    );
    if (cachedJob) {
      pdfBuffer = null; // discard bytes immediately
      return res.status(200).json({
        job: sanitizeJobForClient(cachedJob),
        cacheHit: true,
        budgetSnapshot: budgetManager.getSnapshot(),
      });
    }
  }

  // 3. Reserve Doc AI page budget BEFORE submitting upstream job
  const requestId = `doc_${crypto.randomUUID()}`;
  const reservation = await budgetManager.reserve({
    requestId,
    userId: callerId,
    product: 'document_ai',
    model: 'sarvam-doc-ai-parse',
    mode: isMockMode ? 'mock' : 'live',
    documentPages: pdfCheck.pageCount,
  });

  if (!reservation.allowed) {
    pdfBuffer = null;
    return res.status(reservation.status || 402).json({
      error: reservation.message,
      budgetSnapshot: reservation.snapshot,
    });
  }

  // 4. Submit async job (never retain raw PDF bytes after submission)
  if (isMockMode) {
    pdfBuffer = null;
    try {
      // Fail early for simulated insufficient_credits / timeout if requested at submit time
      if (simulateScenario === 'insufficient_credits' || simulateScenario === 'timeout') {
        generateMockDocParsePages({ simulateScenario });
      }
      const created = await jobStore.createJob({
        userId: callerId,
        sarvamJobId: `mock_docjob_${Date.now()}`,
        requestId,
        fingerprint,
        filename,
        fileSize: pdfCheck.sizeBytes,
        originalPageCount: Math.max(originalPageCount, pdfCheck.pageCount),
        selectedPagesLabel,
        processedPageCount: pdfCheck.pageCount,
        language,
        outputFormat: 'json',
        mode: 'mock',
        status: 'pending',
        simulateScenario,
      });
      return res.status(202).json({
        job: sanitizeJobForClient(created),
        cacheHit: false,
        budgetSnapshot: reservation.snapshot,
      });
    } catch (mockErr) {
      return res.status(mockErr.status || 500).json({
        error: mockErr.message,
        budgetSnapshot: budgetManager.getSnapshot(),
      });
    }
  }

  try {
    const upstream = await (deps.submitJobFn || submitSarvamDocParseJob)({
      apiKey: env.SARVAM_API_KEY,
      pdfBuffer,
      filename,
      language,
      outputFormat: 'json',
    });
    pdfBuffer = null; // discard raw PDF binary immediately

    const created = await jobStore.createJob({
      userId: callerId,
      sarvamJobId: upstream.job_id,
      requestId,
      fingerprint,
      filename,
      fileSize: pdfCheck.sizeBytes,
      originalPageCount: Math.max(originalPageCount, pdfCheck.pageCount),
      selectedPagesLabel,
      processedPageCount: pdfCheck.pageCount,
      language,
      outputFormat: 'json',
      mode: 'live',
      status: String(upstream.job_state || 'pending').toLowerCase(),
      usedPersistentDb: reservation.usedPersistentDb,
    });

    return res.status(202).json({
      job: sanitizeJobForClient(created),
      cacheHit: false,
      budgetSnapshot: reservation.snapshot,
    });
  } catch (submitErr) {
    pdfBuffer = null;
    await budgetManager.finalize({
      requestId,
      status: 'failed',
      errorCode: String(submitErr?.status || 'submit_failed'),
      usedPersistentDb: reservation.usedPersistentDb,
    });
    return res.status(submitErr?.status || 502).json({
      error: submitErr?.message || 'Unable to submit PDF to Sarvam Document AI.',
      budgetSnapshot: budgetManager.getSnapshot(),
    });
  }
}
