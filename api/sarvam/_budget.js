/**
 * Server-side Sarvam AI budget & usage ledger.
 *
 * Production strategy: uses PostgreSQL row-level locking via `reserve_sarvam_credits`
 * and `finalize_sarvam_credits` RPCs when `SUPABASE_SERVICE_ROLE_KEY` is configured.
 * Local/test fallback: serializes reservations through an async mutex queue backed by
 * state in memory/optional store so concurrent requests cannot overshoot limits.
 */

export const SARVAM_BUDGET_DEFAULTS = {
  TOTAL_ALLOCATION: Number(process.env.SARVAM_TOTAL_BUDGET_CREDITS) || 1000,
  PROTECTED_RESERVE: Number(process.env.SARVAM_PROTECTED_RESERVE_CREDITS) || 400,
  PHASE_1_LIMIT: Number(process.env.SARVAM_PHASE_BUDGET_CREDITS) || 100,
  PHASE_2_LIMIT: Number(process.env.SARVAM_PHASE2_BUDGET_CREDITS) || 150,
  PHASE_3_LIMIT: Number(process.env.SARVAM_PHASE3_BUDGET_CREDITS) || 150,
  PHASE_4_LIMIT: Number(process.env.SARVAM_PHASE4_BUDGET_CREDITS) || 100,
  PHASE_5_LIMIT: Number(process.env.SARVAM_PHASE5_BUDGET_CREDITS) || 100,
  DAILY_USER_LIMIT: Number(process.env.SARVAM_USER_DAILY_CREDITS) || 40,
  USER_RPM_LIMIT: Number(process.env.SARVAM_USER_RPM_LIMIT) || 10,
};

// Sarvam 105B pricing (INR per 1M tokens, verified on docs.sarvam.ai):
// Input = ₹10 / 1M, Output = ₹25 / 1M.
export function estimateInrCost({ inputTokens = 0, outputTokens = 0 }) {
  const inCost = (Math.max(0, inputTokens) / 1_000_000) * 10;
  const outCost = (Math.max(0, outputTokens) / 1_000_000) * 25;
  return Number((inCost + outCost).toFixed(6));
}

// Sarvam Document AI Parse pricing (verified on docs.sarvam.ai): ₹0.50 / page
export function estimateDocParseInr(pages = 1) {
  return Number((Math.max(0, Number(pages) || 0) * 0.5).toFixed(4));
}

// Conservative hackathon planning-credit estimator for Document AI Parse (1 credit per page min 1)
export function estimateDocParseCredits(pages = 1) {
  return Number(Math.max(1, Math.ceil(Number(pages) || 1)).toFixed(4));
}

// Sarvam Saaras Speech-to-Text pricing reference (~₹0.49/min on Pay-as-you-go)
export function estimateSttInr(seconds = 1) {
  const clamped = Math.max(0, Number(seconds) || 0);
  return Number(((clamped / 60) * 0.49).toFixed(6));
}

// Conservative hackathon planning-credit estimator for STT (1 credit per <=20s clip)
export function estimateSttCredits(seconds = 1) {
  const clamped = Math.max(1, Math.ceil(Number(seconds) || 1));
  return Number(Math.max(1, Math.ceil(clamped / 20)).toFixed(4));
}

// Conservative hackathon planning-credit estimator (minimum 1 unit per live chat call)
export function estimatePlanningCredits({ inputTokens = 0, outputTokens = 0 }) {
  const weighted = (Math.max(0, inputTokens) + Math.max(0, outputTokens) * 2) / 1500;
  return Number(Math.max(1, Math.min(5, Math.ceil(weighted * 2) / 2)).toFixed(4));
}

export function createBudgetManager({
  adminClient = null,
  env = process.env,
  allowInMemoryFallback = false,
} = {}) {
  const ledgerRows = [];
  const seenRequests = new Set();
  const userRpmHits = new Map();
  let developmentSpent = 0;
  let mutex = Promise.resolve();

  const runExclusive = (fn) => {
    const next = mutex.then(fn, fn);
    mutex = next.then(
      () => {},
      () => {}
    );
    return next;
  };

  const getLimits = () => {
    const total = Number(env.SARVAM_TOTAL_BUDGET_CREDITS) || SARVAM_BUDGET_DEFAULTS.TOTAL_ALLOCATION;
    const reserve =
      Number(env.SARVAM_PROTECTED_RESERVE_CREDITS) || SARVAM_BUDGET_DEFAULTS.PROTECTED_RESERVE;
    const phase1Limit = Number(env.SARVAM_PHASE_BUDGET_CREDITS) || SARVAM_BUDGET_DEFAULTS.PHASE_1_LIMIT;
    const phase2Limit = Number(env.SARVAM_PHASE2_BUDGET_CREDITS) || SARVAM_BUDGET_DEFAULTS.PHASE_2_LIMIT;
    const phase3Limit = Number(env.SARVAM_PHASE3_BUDGET_CREDITS) || SARVAM_BUDGET_DEFAULTS.PHASE_3_LIMIT;
    const phase4Limit = Number(env.SARVAM_PHASE4_BUDGET_CREDITS) || SARVAM_BUDGET_DEFAULTS.PHASE_4_LIMIT;
    const phase5Limit = Number(env.SARVAM_PHASE5_BUDGET_CREDITS) || SARVAM_BUDGET_DEFAULTS.PHASE_5_LIMIT;
    const phaseLimit = phase1Limit + phase2Limit + phase3Limit + phase4Limit + phase5Limit;
    const dailyUserLimit =
      Number(env.SARVAM_USER_DAILY_CREDITS) || SARVAM_BUDGET_DEFAULTS.DAILY_USER_LIMIT;
    const rpmLimit = Number(env.SARVAM_USER_RPM_LIMIT) || SARVAM_USER_RPM_LIMIT_FALLBACK;
    const killSwitch = String(env.SARVAM_ENABLED ?? 'true').trim().toLowerCase() === 'false';
    const maxSpendable = Math.min(Math.max(0, total - reserve), phaseLimit);
    return {
      total,
      reserve,
      phaseLimit,
      phase1Limit,
      phase2Limit,
      phase3Limit,
      phase4Limit,
      phase5Limit,
      dailyUserLimit,
      rpmLimit,
      killSwitch,
      maxSpendable,
    };
  };

  const SARVAM_USER_RPM_LIMIT_FALLBACK = SARVAM_BUDGET_DEFAULTS.USER_RPM_LIMIT;

  const checkRpm = (userId, rpmLimit) => {
    const now = Date.now();
    const hits = (userRpmHits.get(userId) || []).filter((ts) => now - ts < 60_000);
    if (hits.length >= rpmLimit) {
      userRpmHits.set(userId, hits);
      return false;
    }
    hits.push(now);
    userRpmHits.set(userId, hits);
    return true;
  };

  const getSnapshot = () => {
    const { total, reserve, maxSpendable, killSwitch } = getLimits();
    return {
      totalAllocation: total,
      protectedReserve: reserve,
      maxSpendableBudget: maxSpendable,
      developmentSpent: Number(developmentSpent.toFixed(4)),
      remainingSpendable: Number(Math.max(0, maxSpendable - developmentSpent).toFixed(4)),
      killSwitchActive: killSwitch,
      totalRequestsLogged: ledgerRows.length,
    };
  };

  const reserve = async ({
    requestId,
    userId,
    product = 'chat',
    model = 'sarvam-105b',
    mode = 'mock',
    estimatedInputTokens = 600,
    estimatedOutputTokens = 700,
    documentPages = 0,
    audioSeconds = 0,
  }) => {
    const limits = getLimits();
    if (limits.killSwitch) {
      return {
        allowed: false,
        status: 503,
        reason: 'kill_switch_active',
        message: 'Sarvam live AI is currently paused via global kill switch (SARVAM_ENABLED=false).',
        snapshot: getSnapshot(),
      };
    }

    if (!requestId || !userId) {
      return {
        allowed: false,
        status: 400,
        reason: 'invalid_request',
        message: 'Request ID and authenticated user are required.',
        snapshot: getSnapshot(),
      };
    }

    if (!checkRpm(userId, limits.rpmLimit)) {
      return {
        allowed: false,
        status: 429,
        reason: 'user_rpm_exceeded',
        message: 'Rate limit exceeded. Wait a few seconds before sending another request.',
        snapshot: getSnapshot(),
      };
    }

    const estCredits =
      mode === 'mock'
        ? 0
        : product === 'document_ai'
          ? estimateDocParseCredits(documentPages)
          : product === 'stt'
            ? estimateSttCredits(audioSeconds)
            : estimatePlanningCredits({
                inputTokens: estimatedInputTokens,
                outputTokens: estimatedOutputTokens,
              });
    const estInr =
      mode === 'mock'
        ? 0
        : product === 'document_ai'
          ? estimateDocParseInr(documentPages)
          : product === 'stt'
            ? estimateSttInr(audioSeconds)
            : estimateInrCost({
                inputTokens: estimatedInputTokens,
                outputTokens: estimatedOutputTokens,
              });

    // Production fail-closed invariant: all live requests MUST reserve credits against
    // persistent Postgres RPC regardless of deployment platform unless explicitly in unit-test fallback mode.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(userId)
    );
    const strictPersistentBudget = mode !== 'mock' && !allowInMemoryFallback;

    if (adminClient && isUuid) {
      try {
        const { data, error } = await adminClient.rpc('reserve_sarvam_credits', {
          p_request_id: requestId,
          p_user_id: userId,
          p_product: product,
          p_model: model,
          p_mode: mode,
          p_estimated_credits: estCredits,
          p_estimated_inr: estInr,
          p_daily_user_limit: limits.dailyUserLimit,
        });
        if (!error && data && typeof data.allowed === 'boolean') {
          if (!data.allowed) {
            return {
              allowed: false,
              status:
                data.reason === 'duplicate_request'
                  ? 409
                  : data.reason === 'protected_reserve_reached' || data.reason === 'user_daily_limit_exceeded'
                    ? 402
                    : 503,
              reason: data.reason,
              message:
                data.reason === 'protected_reserve_reached'
                  ? 'Phase budget / protected final reserve limit reached. Request blocked to protect judging credits.'
                  : data.reason === 'user_daily_limit_exceeded'
                    ? 'Daily per-user credit allowance reached.'
                    : data.reason === 'duplicate_request'
                      ? 'Duplicate request blocked.'
                      : 'Sarvam budget check rejected request.',
              snapshot: {
                ...getSnapshot(),
                developmentSpent: Number(data.development_spent ?? developmentSpent),
                remainingSpendable: Number(data.remaining_spendable ?? 0),
              },
            };
          }
          return {
            allowed: true,
            estimatedCredits: estCredits,
            estimatedInr: estInr,
            usedPersistentDb: true,
            snapshot: {
              ...getSnapshot(),
              developmentSpent: Number(data.development_spent ?? 0),
              remainingSpendable: Number(data.remaining_spendable ?? limits.maxSpendable),
            },
          };
        }
        if (strictPersistentBudget && error) {
          return {
            allowed: false,
            status: 503,
            reason: 'budget_persistence_unavailable',
            message: `Live Sarvam credit reserve unavailable (${error.message}). Request blocked to protect reserve.`,
            snapshot: getSnapshot(),
          };
        }
      } catch (rpcErr) {
        if (strictPersistentBudget) {
          return {
            allowed: false,
            status: 503,
            reason: 'budget_persistence_unavailable',
            message: `Live Sarvam credit reserve check failed (${rpcErr?.message || 'RPC error'}). Request blocked for safety.`,
            snapshot: getSnapshot(),
          };
        }
      }
    } else if (strictPersistentBudget) {
      return {
        allowed: false,
        status: 503,
        reason: 'budget_persistence_unavailable',
        message: 'Live Sarvam credit ledger requires persistent Supabase service-role configuration.',
        snapshot: getSnapshot(),
      };
    }

    return await runExclusive(() => {
      if (seenRequests.has(requestId)) {
        return {
          allowed: false,
          status: 409,
          reason: 'duplicate_request',
          message: 'Duplicate request ID rejected to prevent double billing.',
          snapshot: getSnapshot(),
        };
      }

      if (mode !== 'mock') {
        if (developmentSpent + estCredits > limits.maxSpendable) {
          return {
            allowed: false,
            status: 402,
            reason: 'protected_reserve_reached',
            message: `Request blocked to protect the ${limits.protectedReserve}-credit final reserve (phase limit ${limits.phaseLimit}).`,
            snapshot: getSnapshot(),
          };
        }

        const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
        const userDaily = ledgerRows
          .filter(
            (r) =>
              r.userId === userId &&
              r.mode === 'live' &&
              (r.status === 'reserved' || r.status === 'completed') &&
              r.createdAtMs >= dayAgo
          )
          .reduce((acc, r) => acc + (r.confirmedCredits ?? r.estimatedCredits), 0);

        if (userDaily + estCredits > limits.dailyUserLimit) {
          return {
            allowed: false,
            status: 402,
            reason: 'user_daily_limit_exceeded',
            message: 'Daily per-user credit limit reached.',
            snapshot: getSnapshot(),
          };
        }

        developmentSpent = Number((developmentSpent + estCredits).toFixed(4));
      }

      seenRequests.add(requestId);
      ledgerRows.push({
        requestId,
        userId,
        product,
        model,
        mode,
        inputTokens: 0,
        outputTokens: 0,
        audioSeconds: Number(audioSeconds) || 0,
        documentPages: Number(documentPages) || 0,
        estimatedCredits: estCredits,
        confirmedCredits: mode === 'mock' ? 0 : null,
        estimatedInr: estInr,
        confirmedInr: mode === 'mock' ? 0 : null,
        status: mode === 'mock' ? 'completed' : 'reserved',
        errorCode: null,
        createdAtMs: Date.now(),
      });

      return {
        allowed: true,
        estimatedCredits: estCredits,
        estimatedInr: estInr,
        usedPersistentDb: false,
        snapshot: getSnapshot(),
      };
    });
  };

  const finalize = async ({
    requestId,
    status = 'completed',
    inputTokens = 0,
    outputTokens = 0,
    documentPages = 0,
    audioSeconds = 0,
    errorCode = null,
    usedPersistentDb = false,
  }) => {
    const existingRow = ledgerRows.find((r) => r.requestId === requestId);
    const isDoc = existingRow?.product === 'document_ai' || documentPages > 0;
    const isStt = existingRow?.product === 'stt' || audioSeconds > 0;
    const confirmedCredits =
      status === 'failed'
        ? 0
        : isDoc
          ? estimateDocParseCredits(documentPages || existingRow?.documentPages || 1)
          : isStt
            ? estimateSttCredits(audioSeconds || existingRow?.audioSeconds || 1)
            : estimatePlanningCredits({ inputTokens, outputTokens });
    const confirmedInr =
      status === 'failed'
        ? 0
        : isDoc
          ? estimateDocParseInr(documentPages || existingRow?.documentPages || 1)
          : isStt
            ? estimateSttInr(audioSeconds || existingRow?.audioSeconds || 1)
            : estimateInrCost({ inputTokens, outputTokens });

    if (adminClient && usedPersistentDb) {
      try {
        await adminClient.rpc('finalize_sarvam_credits', {
          p_request_id: requestId,
          p_status: status,
          p_input_tokens: inputTokens,
          p_output_tokens: outputTokens,
          p_confirmed_credits: confirmedCredits,
          p_confirmed_inr: confirmedInr,
          p_error_code: errorCode,
          p_document_pages: documentPages || 0,
          p_audio_seconds: audioSeconds || 0,
        });

        const { data: ledgerRow } = await adminClient
          .from('sarvam_usage_ledger')
          .select('mode, confirmed_credits, confirmed_inr')
          .eq('request_id', requestId)
          .maybeSingle();

        const { data: dbBudget } = await adminClient
          .from('sarvam_budget_state')
          .select('total_allocation, protected_reserve, development_spent, phase_limit, kill_switch')
          .eq('id', 'global')
          .maybeSingle();

        const isMockRow = ledgerRow?.mode === 'mock';
        const finalCreds =
          isMockRow || status === 'failed'
            ? 0
            : Number(ledgerRow?.confirmed_credits ?? confirmedCredits);
        const finalInr =
          isMockRow || status === 'failed'
            ? 0
            : Number(ledgerRow?.confirmed_inr ?? confirmedInr);

        if (dbBudget) {
          const total = Number(dbBudget.total_allocation) || getLimits().total;
          const reserve = Number(dbBudget.protected_reserve) || getLimits().reserve;
          const maxSpendable = Math.min(
            Math.max(0, total - reserve),
            Number(dbBudget.phase_limit) || getLimits().phaseLimit
          );
          const spent = Number(dbBudget.development_spent) || 0;
          developmentSpent = spent;
          return {
            confirmedCredits: finalCreds,
            confirmedInr: finalInr,
            snapshot: {
              ...getSnapshot(),
              totalAllocation: total,
              protectedReserve: reserve,
              maxSpendableBudget: maxSpendable,
              developmentSpent: spent,
              remainingSpendable: Number(Math.max(0, maxSpendable - spent).toFixed(4)),
              killSwitchActive: Boolean(dbBudget.kill_switch) || getLimits().killSwitch,
            },
          };
        }

        return {
          confirmedCredits: finalCreds,
          confirmedInr: finalInr,
          snapshot: getSnapshot(),
        };
      } catch {}
    }

    return await runExclusive(() => {
      const row = ledgerRows.find((r) => r.requestId === requestId);
      if (!row || row.mode === 'mock') {
        return { confirmedCredits: 0, confirmedInr: 0, snapshot: getSnapshot() };
      }

      if (status === 'failed' && row.status === 'reserved') {
        developmentSpent = Number(Math.max(0, developmentSpent - row.estimatedCredits).toFixed(4));
        row.status = 'failed';
        row.confirmedCredits = 0;
        row.confirmedInr = 0;
        row.errorCode = errorCode;
        return { confirmedCredits: 0, confirmedInr: 0, snapshot: getSnapshot() };
      }

      const delta = confirmedCredits - row.estimatedCredits;
      developmentSpent = Number(Math.max(0, developmentSpent + delta).toFixed(4));
      row.status = status;
      row.inputTokens = inputTokens;
      row.outputTokens = outputTokens;
      if (documentPages > 0) row.documentPages = documentPages;
      if (audioSeconds > 0) row.audioSeconds = audioSeconds;
      row.confirmedCredits = confirmedCredits;
      row.confirmedInr = confirmedInr;
      row.errorCode = errorCode;
      return { confirmedCredits, confirmedInr, snapshot: getSnapshot() };
    });
  };

  return { reserve, finalize, getSnapshot, ledgerRows };
}

export function getSharedBudgetManager(options = {}) {
  if (!globalThis.__KAIRO_SHARED_SARVAM_BUDGET__) {
    globalThis.__KAIRO_SHARED_SARVAM_BUDGET__ = createBudgetManager(options);
  }
  return globalThis.__KAIRO_SHARED_SARVAM_BUDGET__;
}
