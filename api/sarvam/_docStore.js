import crypto from 'node:crypto';

/**
 * Private per-user Document Job store & fingerprint cache.
 * Uses Supabase `sarvam_document_jobs` + `doc_import_batches` when service-role
 * client is available; falls back to an owner-scoped local Map for dev/unit testing.
 */
export function createDocJobStore({ adminClient = null } = {}) {
  const memJobs =
    globalThis.__KAIRO_DOC_MEM_JOBS__ || (globalThis.__KAIRO_DOC_MEM_JOBS__ = new Map());
  const memImports =
    globalThis.__KAIRO_DOC_MEM_IMPORTS__ || (globalThis.__KAIRO_DOC_MEM_IMPORTS__ = new Map());

  const isUuid = (val) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val || ''));

  const dbEnabled = (userId) => Boolean(adminClient && isUuid(userId));

  const mapDbRow = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      sarvamJobId: row.sarvam_job_id,
      requestId: row.request_id,
      fingerprint: row.fingerprint,
      filename: row.filename,
      fileSize: row.file_size,
      originalPageCount: row.original_page_count,
      selectedPagesLabel: row.selected_pages_label,
      processedPageCount: row.processed_page_count,
      language: row.language,
      outputFormat: row.output_format,
      mode: row.mode,
      status: row.status,
      warnings: Array.isArray(row.warnings) ? row.warnings : [],
      pageTexts: Array.isArray(row.page_texts) ? row.page_texts : [],
      organizedCurriculum: row.organized_curriculum || null,
      organizationRequestId: row.organization_request_id || null,
      importStatus: row.import_status || 'pending',
      errorMessage: row.error_message || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  async function findActiveJob(userId) {
    if (dbEnabled(userId)) {
      try {
        const { data } = await adminClient
          .from('sarvam_document_jobs')
          .select('*')
          .eq('user_id', userId)
          .in('status', ['accepted', 'pending', 'running'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) return mapDbRow(data);
      } catch {}
    }

    for (const job of memJobs.values()) {
      if (
        job.userId === userId &&
        ['accepted', 'pending', 'running'].includes(job.status)
      ) {
        return job;
      }
    }
    return null;
  }

  async function findCachedByFingerprint(userId, fingerprint, expectedMode = null) {
    if (dbEnabled(userId)) {
      try {
        let q = adminClient
          .from('sarvam_document_jobs')
          .select('*')
          .eq('user_id', userId)
          .eq('fingerprint', fingerprint)
          .in('status', ['completed', 'partially_completed']);
        if (expectedMode) q = q.eq('mode', expectedMode);
        const { data } = await q
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) return mapDbRow(data);
      } catch {}
    }

    for (const job of memJobs.values()) {
      if (
        job.userId === userId &&
        job.fingerprint === fingerprint &&
        (!expectedMode || job.mode === expectedMode) &&
        ['completed', 'partially_completed'].includes(job.status)
      ) {
        return job;
      }
    }
    return null;
  }

  async function createJob(jobInput) {
    const id = jobInput.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      userId: jobInput.userId,
      sarvamJobId: jobInput.sarvamJobId || null,
      requestId: jobInput.requestId || null,
      fingerprint: jobInput.fingerprint,
      filename: jobInput.filename,
      fileSize: jobInput.fileSize || 0,
      originalPageCount: jobInput.originalPageCount || 1,
      selectedPagesLabel: jobInput.selectedPagesLabel || '1',
      processedPageCount: jobInput.processedPageCount || 0,
      language: jobInput.language || 'en-IN',
      outputFormat: jobInput.outputFormat || 'json',
      mode: jobInput.mode || 'mock',
      status: jobInput.status || 'pending',
      warnings: jobInput.warnings || [],
      pageTexts: jobInput.pageTexts || [],
      organizedCurriculum: jobInput.organizedCurriculum || null,
      organizationRequestId: jobInput.organizationRequestId || null,
      importStatus: jobInput.importStatus || 'pending',
      errorMessage: jobInput.errorMessage || null,
      simulateScenario: jobInput.simulateScenario || 'success',
      pollCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    if (dbEnabled(record.userId)) {
      try {
        const { data, error } = await adminClient
          .from('sarvam_document_jobs')
          .insert([
            {
              id: record.id,
              user_id: record.userId,
              sarvam_job_id: record.sarvamJobId,
              request_id: record.requestId,
              fingerprint: record.fingerprint,
              filename: record.filename,
              file_size: record.fileSize,
              original_page_count: record.originalPageCount,
              selected_pages_label: record.selectedPagesLabel,
              processed_page_count: record.processedPageCount,
              language: record.language,
              output_format: record.outputFormat,
              mode: record.mode,
              status: record.status,
              warnings: record.warnings,
              page_texts: record.pageTexts,
              organized_curriculum: record.organizedCurriculum,
              import_status: record.importStatus,
              error_message: record.errorMessage,
            },
          ])
          .select('*')
          .single();
        if (!error && data) {
          const mapped = mapDbRow(data);
          mapped.simulateScenario = record.simulateScenario;
          mapped.pollCount = 0;
          memJobs.set(mapped.id, mapped);
          return mapped;
        }
      } catch {}
    }

    memJobs.set(record.id, record);
    return record;
  }

  async function getJobById(jobId) {
    if (memJobs.has(jobId)) {
      return memJobs.get(jobId);
    }
    if (adminClient && isUuid(jobId)) {
      try {
        const { data } = await adminClient
          .from('sarvam_document_jobs')
          .select('*')
          .eq('id', jobId)
          .maybeSingle();
        if (data) {
          const mapped = mapDbRow(data);
          memJobs.set(mapped.id, mapped);
          return mapped;
        }
      } catch {}
    }
    return null;
  }

  async function updateJob(jobId, userId, patch) {
    const existing = await getJobById(jobId);
    if (!existing) return null;
    if (existing.userId !== userId) {
      throw Object.assign(new Error('Forbidden: job belongs to another account.'), { status: 403 });
    }

    const next = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    memJobs.set(jobId, next);

    if (dbEnabled(userId)) {
      try {
        const dbPatch = {
          updated_at: next.updatedAt,
          ...(patch.sarvamJobId !== undefined ? { sarvam_job_id: patch.sarvamJobId } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.processedPageCount !== undefined
            ? { processed_page_count: patch.processedPageCount }
            : {}),
          ...(patch.warnings !== undefined ? { warnings: patch.warnings } : {}),
          ...(patch.pageTexts !== undefined ? { page_texts: patch.pageTexts } : {}),
          ...(patch.organizedCurriculum !== undefined
            ? { organized_curriculum: patch.organizedCurriculum }
            : {}),
          ...(patch.organizationRequestId !== undefined
            ? { organization_request_id: patch.organizationRequestId }
            : {}),
          ...(patch.importStatus !== undefined ? { import_status: patch.importStatus } : {}),
          ...(patch.errorMessage !== undefined ? { error_message: patch.errorMessage } : {}),
        };
        await adminClient
          .from('sarvam_document_jobs')
          .update(dbPatch)
          .eq('id', jobId)
          .eq('user_id', userId);
      } catch {}
    }

    return next;
  }

  async function deleteJob(jobId, userId) {
    const existing = await getJobById(jobId);
    if (!existing) return { deleted: false, reason: 'not_found' };
    if (existing.userId !== userId) {
      throw Object.assign(new Error('Forbidden: cannot delete another user document.'), {
        status: 403,
      });
    }
    memJobs.delete(jobId);

    if (dbEnabled(userId)) {
      try {
        await adminClient
          .from('sarvam_document_jobs')
          .delete()
          .eq('id', jobId)
          .eq('user_id', userId);
      } catch {}
    }
    return { deleted: true, id: jobId };
  }

  async function recordImportBatch({ userId, jobId = null, importId, insertedCount = 0, skippedDuplicates = 0 }) {
    const memKey = `${userId}::${importId}`;
    if (memImports.has(memKey)) {
      return { duplicate: true, existing: memImports.get(memKey) };
    }

    if (dbEnabled(userId)) {
      const { error } = await adminClient.from('doc_import_batches').insert([
        {
          user_id: userId,
          job_id: jobId,
          import_id: importId,
          inserted_count: insertedCount,
          skipped_duplicates: skippedDuplicates,
        },
      ]);
      if (error && error.code === '23505') {
        return { duplicate: true };
      }
      if (error && !/does not exist|schema cache/i.test(error.message || '')) {
        throw new Error(`Import batch lock failed: ${error.message}`);
      }
    }

    memImports.set(memKey, { importId, insertedCount, skippedDuplicates, createdAt: Date.now() });
    return { duplicate: false };
  }

  return {
    findActiveJob,
    findCachedByFingerprint,
    createJob,
    getJobById,
    updateJob,
    deleteJob,
    recordImportBatch,
  };
}

export function getSharedDocJobStore(options = {}) {
  if (!globalThis.__KAIRO_SHARED_DOC_JOB_STORE__) {
    globalThis.__KAIRO_SHARED_DOC_JOB_STORE__ = createDocJobStore(options);
  }
  return globalThis.__KAIRO_SHARED_DOC_JOB_STORE__;
}
