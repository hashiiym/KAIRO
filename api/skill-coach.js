import crypto from 'node:crypto';
import { getServiceSupabase, extractBearerToken } from './echo/_shared.js';
import { getSharedBudgetManager } from './sarvam/_budget.js';
import {
  generateMockQuizCompletion,
  generateMockQuizEvaluationFeedback,
  generateMockSarvamCompletion,
} from './sarvam/_mock.js';
import {
  DEFAULT_SARVAM_MODEL,
  buildQuizEvaluationFeedbackRequest,
  buildQuizGenerationRequest,
  buildSarvamChatRequest,
  buildSkillCoachSystemPrompt,
  callSarvamChat,
  normalizeConversationTurns,
  normalizeGeneratedQuiz,
  normalizeLearningProfile,
  normalizeSarvamApiResult,
} from './sarvam/_provider.js';
import { scoreDeterministicQuiz } from '../src/utils/skillCoachAnalytics.js';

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

  // Persist user's learning profile into Supabase when configured
  if (body.intent === 'save_profile') {
    const cleanProfile = normalizeLearningProfile(body.learningProfile || {});
    if (adminClient && sessionUser?.id) {
      await adminClient.from('skill_learning_profiles').upsert([
        {
          user_id: sessionUser.id,
          subject: cleanProfile.subject,
          level: cleanProfile.level,
          objective: cleanProfile.objective,
          language: cleanProfile.language,
          daily_minutes: cleanProfile.dailyMinutes,
          timezone: cleanProfile.timezone,
          updated_at: new Date().toISOString(),
        },
      ]);
    }
    return res.status(200).json({ saved: true, learningProfile: cleanProfile });
  }

  // Phase 4: Generate interactive structured quiz (`intent: 'generate_quiz'`)
  if (body.intent === 'generate_quiz') {
    const profile = normalizeLearningProfile(body.learningProfile || {});
    const model = env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL;
    const quizReq = buildQuizGenerationRequest({
      profile,
      topic: body.topic,
      weakConcepts: body.weakConcepts,
      contextData: body.contextData,
      questionCount: body.questionCount || 3,
      model,
    });

    const estIn = Math.ceil(JSON.stringify(quizReq.messages).length / 3.5);
    const reservation = await budgetManager.reserve({
      requestId,
      userId: effectiveUserId,
      product: 'chat',
      model: quizReq.model,
      mode: isMockMode ? 'mock' : 'live',
      estimatedInputTokens: estIn,
      estimatedOutputTokens: quizReq.max_tokens,
    });

    if (!reservation.allowed) {
      return res.status(reservation.status || 402).json({
        requestId,
        error: reservation.message,
        budgetSnapshot: reservation.snapshot,
      });
    }

    try {
      const completion = isMockMode
        ? generateMockQuizCompletion({
            profile,
            topic: body.topic,
            weakConcepts: body.weakConcepts,
            contextData: body.contextData || '',
          })
        : await (deps.callSarvamFn || callSarvamChat)({
            apiKey: env.SARVAM_API_KEY,
            payload: quizReq,
          });

      const quiz = normalizeGeneratedQuiz(completion, {
        fallbackSubject: profile.subject || 'General',
        fallbackTopic: body.topic || profile.objective || 'Practice Check',
      });

      const settled = await budgetManager.finalize({
        requestId,
        status: 'completed',
        inputTokens: quiz.usage.inputTokens,
        outputTokens: quiz.usage.outputTokens,
        usedPersistentDb: reservation.usedPersistentDb,
      });

      return res.status(200).json({
        requestId,
        status: 'ok',
        provider: 'sarvam',
        model: quizReq.model,
        mode: isMockMode ? 'mock' : 'live',
        quiz,
        usage: {
          ...quiz.usage,
          confirmedCredits: settled.confirmedCredits,
          confirmedInr: settled.confirmedInr,
        },
        budgetSnapshot: settled.snapshot,
      });
    } catch (quizErr) {
      await budgetManager.finalize({
        requestId,
        status: 'failed',
        errorCode: String(quizErr?.status || 'quiz_failed'),
        usedPersistentDb: reservation.usedPersistentDb,
      });
      return res.status(quizErr?.status || 502).json({
        requestId,
        provider: 'sarvam',
        error: quizErr?.message || 'Unable to generate quiz cleanly.',
        budgetSnapshot: budgetManager.getSnapshot(),
      });
    }
  }

  // Phase 4: Evaluate submitted quiz deterministically (+ optional 1 bounded coaching feedback call)
  if (body.intent === 'evaluate_quiz') {
    const profile = normalizeLearningProfile(body.learningProfile || {});
    const quiz = body.quiz;
    const answers = body.answers || {};
    if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length === 0) {
      return res.status(400).json({ error: 'Missing quiz questions to evaluate.' });
    }

    const det = scoreDeterministicQuiz(quiz, answers);
    const hasOpenEnded = quiz.questions.some(
      (q) => q.type === 'short_answer' && String(answers[q.id] || '').trim().length > 0
    );

    let coachingFeedback = '';
    let usedFeedbackTokens = { inputTokens: 0, outputTokens: 0 };
    let settledCredits = { confirmedCredits: 0, confirmedInr: 0, snapshot: budgetManager.getSnapshot() };

    if (isMockMode) {
      coachingFeedback = generateMockQuizEvaluationFeedback({
        deterministicResult: det,
        profile,
      });
    } else if (hasOpenEnded) {
      const model = env.SARVAM_CHAT_MODEL || DEFAULT_SARVAM_MODEL;
      const evalReq = buildQuizEvaluationFeedbackRequest({
        quiz,
        deterministicResult: det,
        answers,
        profile,
        model,
      });
      const resv = await budgetManager.reserve({
        requestId,
        userId: effectiveUserId,
        product: 'chat',
        model: evalReq.model,
        mode: 'live',
        estimatedInputTokens: Math.ceil(JSON.stringify(evalReq.messages).length / 3.5),
        estimatedOutputTokens: evalReq.max_tokens,
      });
      if (resv.allowed) {
        try {
          const fbCompletion = await (deps.callSarvamFn || callSarvamChat)({
            apiKey: env.SARVAM_API_KEY,
            payload: evalReq,
          });
          coachingFeedback = String(fbCompletion?.choices?.[0]?.message?.content || '').trim();
          usedFeedbackTokens = {
            inputTokens: Number(fbCompletion?.usage?.prompt_tokens) || 0,
            outputTokens: Number(fbCompletion?.usage?.completion_tokens) || 0,
          };
          settledCredits = await budgetManager.finalize({
            requestId,
            status: 'completed',
            inputTokens: usedFeedbackTokens.inputTokens,
            outputTokens: usedFeedbackTokens.outputTokens,
            usedPersistentDb: resv.usedPersistentDb,
          });
        } catch {
          await budgetManager.finalize({
            requestId,
            status: 'failed',
            errorCode: 'eval_feedback_failed',
            usedPersistentDb: resv.usedPersistentDb,
          });
        }
      }
    }

    if (!coachingFeedback) {
      coachingFeedback =
        det.weakConcepts.length > 0
          ? `Scored ${det.correctCount}/${det.totalQuestions} (${det.scorePct}%). Focus revision on: ${det.weakConcepts.join(', ')}.`
          : `Scored ${det.correctCount}/${det.totalQuestions} (${det.scorePct}%) cleanly across all tested concepts.`;
    }

    const attemptRecord = {
      id: `att_${crypto.randomUUID()}`,
      subject: quiz.subject || profile.subject || 'General',
      topic: quiz.topic || quiz.title || 'Practice Check',
      mode: isMockMode ? 'mock' : 'live',
      scorePct: det.scorePct,
      correctCount: det.correctCount,
      totalQuestions: det.totalQuestions,
      weakConcepts: det.weakConcepts,
      questionResults: det.questionResults,
      feedback: coachingFeedback,
      createdAt: new Date().toISOString(),
    };

    if (adminClient && sessionUser?.id) {
      try {
        await adminClient.from('skill_quiz_attempts').insert([
          {
            user_id: sessionUser.id,
            subject: attemptRecord.subject,
            topic: attemptRecord.topic,
            mode: attemptRecord.mode,
            score_pct: attemptRecord.scorePct,
            correct_count: attemptRecord.correctCount,
            total_questions: attemptRecord.totalQuestions,
            weak_concepts: attemptRecord.weakConcepts,
            question_results: attemptRecord.questionResults,
            feedback: attemptRecord.feedback,
          },
        ]);
      } catch {}
    }

    return res.status(200).json({
      requestId,
      status: 'ok',
      provider: 'sarvam',
      mode: isMockMode ? 'mock' : 'live',
      evaluation: attemptRecord,
      usage: {
        ...usedFeedbackTokens,
        confirmedCredits: settledCredits.confirmedCredits,
        confirmedInr: settledCredits.confirmedInr,
      },
      budgetSnapshot: settledCredits.snapshot,
    });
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
