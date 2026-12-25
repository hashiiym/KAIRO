import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import jobsHandler from '../api/doc-ai/jobs.js';
import organizeHandler from '../api/doc-ai/organize.js';
import importHandler from '../api/doc-ai/import.js';
import { createBudgetManager } from '../api/sarvam/_budget.js';
import {
  buildClassroomRowsFromCurriculum,
  classifyCurriculumDuplicates,
  curriculumToUtf8Csv,
  normalizeOrganizedCurriculum,
  normalizeSarvamDocResults,
  validateAndInspectPdfBuffer,
} from '../api/sarvam/_docAi.js';
import { createDocJobStore } from '../api/sarvam/_docStore.js';
import { extractPdfPageRange } from '../src/utils/pdfClient.js';
import { parseSyllabusCsvRecords } from '../src/utils/csv.js';

async function makeValidPdfBuffer(numPages = 2) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < numPages; i++) {
    const page = doc.addPage([400, 400]);
    page.drawText(`Page ${i + 1} Syllabus`);
  }
  return Buffer.from(await doc.save());
}

function makeMockRes() {
  return {
    statusCode: 200,
    body: null,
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

test('PDF validation rejects bogus files, oversize payloads, and >5 page PDFs, and pdfClient physically extracts selected range', async () => {
  const bogus = await validateAndInspectPdfBuffer(Buffer.from('NOT A PDF FILE'));
  assert.equal(bogus.valid, false);
  assert.equal(bogus.status, 400);

  const oversized = await validateAndInspectPdfBuffer(Buffer.alloc(4_000_000, 0x25), {
    maxBytes: 3_500_000,
  });
  assert.equal(oversized.valid, false);
  assert.equal(oversized.status, 413);

  const pdf7 = await makeValidPdfBuffer(7);
  const tooMany = await validateAndInspectPdfBuffer(pdf7, { maxPages: 5 });
  assert.equal(tooMany.valid, false);
  assert.match(tooMany.error, /maximum 5 pages/i);

  // Physical slice of pages 2-3 out of 7
  const sliced = await extractPdfPageRange({ arrayBuffer: async () => pdf7 }, 2, 3);
  assert.equal(sliced.processedPages, 2);
  assert.equal(sliced.originalPageCount, 7);
  assert.equal(sliced.selectedPagesLabel, '2-3');

  const slicedBuf = Buffer.from(await sliced.blob.arrayBuffer());
  const validSlice = await validateAndInspectPdfBuffer(slicedBuf, { maxPages: 5 });
  assert.equal(validSlice.valid, true);
  assert.equal(validSlice.pageCount, 2);
});

test('Doc AI jobs enforce auth, ownership isolation, 1-active-job guard, polling, cache hits, and deletion', async () => {
  const budgetManager = createBudgetManager({ env: { SARVAM_ENABLED: 'true' } });
  const jobStore = createDocJobStore();
  const pdf2 = await makeValidPdfBuffer(2);

  // 1. Live mode rejects unauthenticated request
  const unauth = makeMockRes();
  await jobsHandler(
    { method: 'POST', headers: { 'content-type': 'application/pdf' }, _rawBuffer: pdf2 },
    unauth,
    { mockMode: false, budgetManager, jobStore, resolveUserFn: async () => null }
  );
  assert.equal(unauth.statusCode, 401);

  // 2. User A submits async job in processing mock mode
  const userA = async () => ({ id: 'user-doc-a' });
  const userB = async () => ({ id: 'user-doc-b' });

  const subRes = makeMockRes();
  await jobsHandler(
    {
      method: 'POST',
      headers: {
        'content-type': 'application/pdf',
        'x-pdf-filename': 'arch.pdf',
        'x-selected-pages': '1-2',
        'x-simulate-scenario': 'processing',
      },
      _rawBuffer: pdf2,
    },
    subRes,
    { mockMode: true, budgetManager, jobStore, resolveUserFn: userA }
  );
  assert.equal(subRes.statusCode, 202);
  assert.equal(subRes.body.job.status, 'pending');
  const jobId = subRes.body.job.id;

  // 3. Concurrent second job by same User A rejected with 409
  const concurrentRes = makeMockRes();
  await jobsHandler(
    { method: 'POST', headers: { 'content-type': 'application/pdf' }, _rawBuffer: pdf2 },
    concurrentRes,
    { mockMode: true, budgetManager, jobStore, resolveUserFn: userA }
  );
  assert.equal(concurrentRes.statusCode, 409);

  // 4. User B cannot access User A's job
  const forbiddenRes = makeMockRes();
  await jobsHandler(
    { method: 'GET', query: { jobId } },
    forbiddenRes,
    { mockMode: true, budgetManager, jobStore, resolveUserFn: userB }
  );
  assert.equal(forbiddenRes.statusCode, 403);

  // 5. Polling User A transitions pending -> running -> completed
  const poll1 = makeMockRes();
  await jobsHandler({ method: 'GET', query: { jobId } }, poll1, {
    mockMode: true,
    budgetManager,
    jobStore,
    resolveUserFn: userA,
  });
  assert.equal(poll1.body.job.status, 'running');

  const poll2 = makeMockRes();
  await jobsHandler({ method: 'GET', query: { jobId } }, poll2, {
    mockMode: true,
    budgetManager,
    jobStore,
    resolveUserFn: userA,
  });
  assert.equal(poll2.body.job.status, 'completed');
  assert.equal(poll2.body.job.pageTexts.length, 2);

  // 6. Fingerprint cache hit returns completed job immediately without new submission
  const cacheRes = makeMockRes();
  await jobsHandler(
    {
      method: 'POST',
      headers: {
        'content-type': 'application/pdf',
        'x-pdf-filename': 'arch.pdf',
        'x-selected-pages': '1-2',
      },
      _rawBuffer: pdf2,
    },
    cacheRes,
    { mockMode: true, budgetManager, jobStore, resolveUserFn: userA }
  );
  assert.equal(cacheRes.statusCode, 200);
  assert.equal(cacheRes.body.cacheHit, true);

  // 7. User B cannot delete User A's job, User A can delete it
  const delForbidden = makeMockRes();
  await jobsHandler({ method: 'DELETE', query: { jobId } }, delForbidden, {
    mockMode: true,
    budgetManager,
    jobStore,
    resolveUserFn: userB,
  });
  assert.equal(delForbidden.statusCode, 403);

  const delOk = makeMockRes();
  await jobsHandler({ method: 'DELETE', query: { jobId } }, delOk, {
    mockMode: true,
    budgetManager,
    jobStore,
    resolveUserFn: userA,
  });
  assert.equal(delOk.statusCode, 200);
  assert.equal(delOk.body.deleted, true);
});

test('Document normalization flags partial/missing pages and curriculum organizer handles duplicates + UTF-8 CSV compatibility', async () => {
  const norm = normalizeSarvamDocResults(
    {
      documents: [
        {
          pages: [
            {
              page_num: 1,
              blocks: [
                { reading_order: 2, text: 'Topic B' },
                { reading_order: 1, text: 'Topic A' },
              ],
            },
          ],
        },
      ],
    },
    2 // Expected 2 pages -> Page 2 missing should be explicitly flagged!
  );
  assert.equal(norm.pageTexts[0].text, 'Topic A\nTopic B');
  assert.equal(norm.pageTexts[1].partial, true);
  assert.ok(norm.warnings.some((w) => /Page 2/i.test(w)));

  const parsedOrg = normalizeOrganizedCurriculum({
    usage: { prompt_tokens: 300, completion_tokens: 200, total_tokens: 500 },
    choices: [
      {
        message: {
          content: JSON.stringify({
            warnings: ['Review noisy scan'],
            subjects: [
              {
                subject: 'COMPUTER ARCHITECTURE',
                modules: [
                  {
                    moduleName: 'Module 1: Processor Datapath',
                    topics: [
                      { topic: 'Single-Cycle vs Multi-Cycle Datapath Design', sourcePage: 1 },
                      { topic: 'RISC-V Hazard Detection Unit', sourcePage: 2, needsReview: true },
                    ],
                  },
                ],
              },
            ],
          }),
        },
      },
    ],
  });

  const existingClassroom = [
    {
      subject: 'COMPUTER ARCHITECTURE',
      module_name: 'Module 1: Processor Datapath',
      topic: 'Single-Cycle vs Multi-Cycle Datapath Design',
    },
  ];
  const classified = classifyCurriculumDuplicates(parsedOrg, existingClassroom);
  assert.equal(classified.duplicateSummary.exactCount, 1);
  assert.equal(classified.duplicateSummary.newCount, 1);
  assert.equal(classified.subjects[0].modules[0].topics[0].selected, false);
  assert.equal(classified.subjects[0].modules[0].topics[1].selected, true);

  // Verify CSV export + parseSyllabusCsvRecords compatibility
  const csv = curriculumToUtf8Csv(classified, { startingOrder: 10 });
  const parsedCsv = parseSyllabusCsvRecords(csv, { userId: 'u1', startingOrder: 10 });
  assert.equal(parsedCsv.length, 1);
  assert.equal(parsedCsv[0].topic, 'RISC-V Hazard Detection Unit');
  assert.equal(parsedCsv[0].is_learned, false);
  assert.equal(parsedCsv[0].video_id, null);
  assert.equal(parsedCsv[0].scheduled_date, null);
});

test('Organize & Import endpoints verify ownership, enforce idempotent import, and guard Document AI protected reserve', async () => {
  const budgetManager = createBudgetManager({
    allowInMemoryFallback: true,
    env: {
      SARVAM_ENABLED: 'true',
      SARVAM_TOTAL_BUDGET_CREDITS: '403',
      SARVAM_PROTECTED_RESERVE_CREDITS: '400',
      SARVAM_PHASE_BUDGET_CREDITS: '100',
      SARVAM_PHASE2_BUDGET_CREDITS: '150',
    },
  });
  const jobStore = createDocJobStore();

  // Protected reserve blocks a 5-page live extraction (5 credits > 3 spendable)
  const pdf5 = await makeValidPdfBuffer(5);
  const res402 = makeMockRes();
  await jobsHandler(
    { method: 'POST', headers: { 'content-type': 'application/pdf' }, _rawBuffer: pdf5 },
    res402,
    { mockMode: false, budgetManager, jobStore, resolveUserFn: async () => ({ id: 'u1' }) }
  );
  assert.equal(res402.statusCode, 402);

  // Completed mock job organize -> import idempotency
  const job = await jobStore.createJob({
    userId: 'u-imp-1',
    fingerprint: 'fp-imp-test',
    filename: 'cs302.pdf',
    status: 'completed',
    pageTexts: [{ pageNum: 1, text: 'CS302 Syllabus', partial: false }],
    processedPageCount: 1,
    mode: 'mock',
  });

  const orgRes = makeMockRes();
  await organizeHandler(
    { method: 'POST', body: { jobId: job.id, existingClassroomRows: [] } },
    orgRes,
    { mockMode: true, budgetManager, jobStore, resolveUserFn: async () => ({ id: 'u-imp-1' }) }
  );
  assert.equal(orgRes.statusCode, 200);
  assert.ok(orgRes.body.curriculum.subjects.length >= 1);

  const importId = 'batch-idemp-1';
  const imp1 = makeMockRes();
  await importHandler(
    {
      method: 'POST',
      body: { jobId: job.id, importId, curriculum: orgRes.body.curriculum, startingOrder: 1 },
    },
    imp1,
    { mockMode: true, jobStore, resolveUserFn: async () => ({ id: 'u-imp-1' }) }
  );
  assert.equal(imp1.statusCode, 200);
  assert.equal(imp1.body.imported, true);
  assert.ok(imp1.body.rows.every((r) => r.video_id === null && r.is_learned === false));

  // Repeated import retry with same importId blocked with 409
  const imp2 = makeMockRes();
  await importHandler(
    {
      method: 'POST',
      body: { jobId: job.id, importId, curriculum: orgRes.body.curriculum, startingOrder: 1 },
    },
    imp2,
    { mockMode: true, jobStore, resolveUserFn: async () => ({ id: 'u-imp-1' }) }
  );
  assert.equal(imp2.statusCode, 409);
  assert.equal(imp2.body.duplicate, true);
});
