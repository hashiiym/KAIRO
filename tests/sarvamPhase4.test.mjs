import test from 'node:test';
import assert from 'node:assert/strict';
import skillCoachHandler from '../api/skill-coach.js';
import { createBudgetManager } from '../api/sarvam/_budget.js';
import {
  buildQuizGenerationRequest,
  buildQuizEvaluationFeedbackRequest,
  normalizeGeneratedQuiz,
} from '../api/sarvam/_provider.js';
import {
  generateMockQuizCompletion,
  generateMockQuizEvaluationFeedback,
} from '../api/sarvam/_mock.js';
import {
  scoreDeterministicQuiz,
  computeEvidenceBasedProgress,
} from '../src/utils/skillCoachAnalytics.js';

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

test('scoreDeterministicQuiz computes deterministic MCQ and keyword short-answer scores cleanly', () => {
  const quiz = {
    id: 'quiz_1',
    subject: 'Embedded Systems',
    topic: 'Pointers & Bitwise',
    questions: [
      {
        id: 'q1',
        type: 'mcq',
        conceptTag: 'Bitwise Masks',
        prompt: 'Which operator sets bit 3?',
        options: ['&', '|', '^', '~'],
        correctIndex: 1,
        explanation: 'Bitwise OR sets targeted bits.',
      },
      {
        id: 'q2',
        type: 'mcq',
        conceptTag: 'Pointer Dereference',
        prompt: 'What does *ptr return?',
        options: ['Address', 'Pointed value', 'Sizeof ptr', 'NULL'],
        correctIndex: 1,
        explanation: '* dereferences the pointer.',
      },
      {
        id: 'q3',
        type: 'short_answer',
        conceptTag: 'Volatile Registers',
        prompt: 'Why use volatile on MMIO?',
        expectedKeywords: ['compiler', 'optimize', 'hardware'],
        explanation: 'Prevents compiler caching of hardware register reads.',
      },
    ],
  };

  // Miss q1, get q2 right, match 2/3 keywords in q3
  const det = scoreDeterministicQuiz(quiz, {
    q1: 0,
    q2: 1,
    q3: 'It stops the compiler from optimize-caching hardware register reads.',
  });

  assert.equal(det.totalQuestions, 3);
  assert.equal(det.correctCount, 2);
  assert.equal(det.scorePct, 67);
  assert.deepEqual(det.weakConcepts, ['Bitwise Masks']);
  assert.equal(det.questionResults[0].isCorrect, false);
  assert.equal(det.questionResults[1].isCorrect, true);
  assert.equal(det.questionResults[2].isCorrect, true);

  // Empty quiz fails gracefully
  const empty = scoreDeterministicQuiz({ questions: [] }, {});
  assert.equal(empty.scorePct, 0);
  assert.equal(empty.totalQuestions, 0);
});

test('computeEvidenceBasedProgress computes mastery, quiz accuracy, weak flags and revision recommendations without fabricated stats', () => {
  const empty = computeEvidenceBasedProgress();
  assert.equal(empty.overall.totalTopics, 0);
  assert.equal(empty.overall.avgQuizScorePct, null);
  assert.equal(empty.weakConcepts.length, 0);
  assert.equal(empty.recommendations.length, 0);

  const progress = computeEvidenceBasedProgress({
    todayStr: '2026-12-25',
    classroomItems: [
      {
        id: 'c1',
        subject: 'Embedded Systems',
        module_name: 'Module 1',
        topic: 'GPIO Registers',
        is_learned: true,
        is_revised: false,
        scheduled_date: '2026-12-20',
      },
      {
        id: 'c2',
        subject: 'Embedded Systems',
        module_name: 'Module 2',
        topic: 'Interrupts & ISR',
        is_learned: false,
        is_revised: false,
        scheduled_date: '2026-12-22', // overdue
      },
      {
        id: 'c3',
        subject: 'Embedded Systems',
        module_name: 'Module 2',
        topic: 'Timers',
        is_learned: true,
        is_revised: true,
        scheduled_date: '2026-12-25',
      },
    ],
    quizAttempts: [
      {
        id: 'a1',
        subject: 'Embedded Systems',
        topic: 'Bitwise Operations',
        scorePct: 50,
        questionResults: [
          { conceptTag: 'Bitwise Operations', isCorrect: false },
          { conceptTag: 'Timers', isCorrect: true },
        ],
      },
    ],
  });

  assert.equal(progress.overall.totalTopics, 3);
  assert.equal(progress.overall.learnedCount, 2);
  assert.equal(progress.overall.revisedCount, 1);
  assert.equal(progress.overall.learnedPct, 67);
  assert.equal(progress.overall.avgQuizScorePct, 50);
  assert.equal(progress.weakConcepts.length, 1);
  assert.equal(progress.weakConcepts[0].concept, 'Bitwise Operations');
  assert.equal(progress.weakConcepts[0].severity, 'high');
  assert.ok(progress.recommendations.length >= 2);
  assert.ok(progress.recommendations.some((r) => /Bitwise Operations/i.test(r.topic || r.suggestedActionTitle)));
  assert.ok(progress.recommendations.some((r) => /Interrupts|GPIO/i.test(r.topic || r.suggestedActionTitle)));
});

test('buildQuizGenerationRequest enforces bounds & language rules and normalizeGeneratedQuiz rejects malformed payloads', () => {
  const req = buildQuizGenerationRequest({
    profile: { subject: 'Embedded Systems', level: 'beginner', language: 'manglish' },
    topic: 'Interrupts',
    weakConcepts: ['ISR latency', 'volatile'],
    contextData: '[Module 2] Interrupts',
    questionCount: 10, // should clamp <= 4
  });

  assert.ok(req.max_tokens <= 1400);
  assert.match(req.messages[0].content, /Manglish/i);
  assert.match(req.messages[1].content, /ISR latency/i);

  assert.throws(
    () => normalizeGeneratedQuiz({ choices: [{ message: { content: 'NOT JSON AT ALL' } }] }),
    /could not be validated cleanly/i
  );

  const mockCompletion = generateMockQuizCompletion({
    profile: { subject: 'Embedded Systems', language: 'ml' },
    topic: 'Pointers',
  });
  const normalized = normalizeGeneratedQuiz(mockCompletion, {
    fallbackSubject: 'Embedded Systems',
    fallbackTopic: 'Pointers',
  });
  assert.equal(normalized.questions.length, 3);
  assert.equal(normalized.questions[0].type, 'mcq');
  assert.equal(normalized.questions[2].type, 'short_answer');
  assert.match(normalized.questions[0].prompt, /Embedded|pointer|Bitwise/i);
});

test('api/skill-coach generate_quiz and evaluate_quiz run cleanly at 0 credits in mock mode across EN/ML/Manglish', async () => {
  const budgetManager = createBudgetManager();
  const mockEnv = {
    SARVAM_ENABLED: 'true',
    SARVAM_MOCK_MODE: 'true',
    SARVAM_API_KEY: 'unused-in-mock',
  };

  for (const language of ['en', 'ml', 'manglish']) {
    const reqGen = {
      method: 'POST',
      headers: {},
      body: {
        requestId: `p4_gen_${language}`,
        intent: 'generate_quiz',
        topic: 'Embedded C Pointers',
        learningProfile: { subject: 'Embedded Systems', level: 'beginner', language },
      },
    };
    const resGen = makeMockRes();
    await skillCoachHandler(reqGen, resGen, {
      env: mockEnv,
      budgetManager,
      resolveUserFn: async () => ({ id: 'u-p4-mock' }),
    });

    assert.equal(resGen.statusCode, 200);
    assert.equal(resGen.body.mode, 'mock');
    assert.equal(resGen.body.provider, 'sarvam');
    assert.equal(resGen.body.usage.confirmedCredits, 0);
    assert.equal(resGen.body.quiz.questions.length, 3);

    const quiz = resGen.body.quiz;
    const wrongIdx = (quiz.questions[0].correctIndex + 1) % quiz.questions[0].options.length;
    const reqEval = {
      method: 'POST',
      headers: {},
      body: {
        requestId: `p4_eval_${language}`,
        intent: 'evaluate_quiz',
        learningProfile: { subject: 'Embedded Systems', level: 'beginner', language },
        quiz,
        answers: {
          [quiz.questions[0].id]: wrongIdx,
          [quiz.questions[1].id]: quiz.questions[1].correctIndex,
          [quiz.questions[2].id]: 'Pass the memory address via a pointer instead of a value copy.',
        },
      },
    };
    const resEval = makeMockRes();
    await skillCoachHandler(reqEval, resEval, {
      env: mockEnv,
      budgetManager,
      resolveUserFn: async () => ({ id: 'u-p4-mock' }),
    });

    assert.equal(resEval.statusCode, 200);
    assert.equal(resEval.body.mode, 'mock');
    assert.equal(resEval.body.usage.confirmedCredits, 0);
    assert.equal(resEval.body.evaluation.correctCount, 2);
    assert.equal(resEval.body.evaluation.scorePct, 67);
    assert.ok(resEval.body.evaluation.weakConcepts.length >= 1);
    assert.ok(resEval.body.evaluation.feedback.length > 10);
  }

  assert.equal(budgetManager.getSnapshot().developmentSpent, 0);
});

test('api/skill-coach generate_quiz enforces 401 auth and 402 protected budget reserve in live mode', async () => {
  const budgetManager = createBudgetManager({
    env: {
      SARVAM_TOTAL_BUDGET_CREDITS: '1000',
      SARVAM_PROTECTED_RESERVE_CREDITS: '400',
      SARVAM_PHASE4_BUDGET_CREDITS: '100',
    },
  });

  // Live mode missing Authorization bearer token -> 401
  const reqNoAuth = {
    method: 'POST',
    headers: {},
    body: {
      requestId: 'p4_live_noauth',
      intent: 'generate_quiz',
      learningProfile: { subject: 'Embedded C', language: 'en' },
    },
  };
  const resNoAuth = makeMockRes();
  await skillCoachHandler(reqNoAuth, resNoAuth, {
    env: {
      SARVAM_ENABLED: 'true',
      SARVAM_MOCK_MODE: 'false',
      SARVAM_API_KEY: 'test-key',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
    },
    budgetManager,
    resolveUserFn: async () => null,
  });
  assert.equal(resNoAuth.statusCode, 401);

  // Exhaust cumulative budget up to protected cap (1000 - 400 = 600) or phase limit -> 402
  const tightBudget = createBudgetManager({
    allowInMemoryFallback: true,
    env: {
      SARVAM_TOTAL_BUDGET_CREDITS: '400',
      SARVAM_PROTECTED_RESERVE_CREDITS: '400',
    },
  });

  let sarvamCalled = false;
  const reqBlocked = {
    method: 'POST',
    headers: { authorization: 'Bearer valid-tok' },
    body: {
      requestId: 'p4_live_budget_stop',
      intent: 'generate_quiz',
      learningProfile: { subject: 'Embedded C', language: 'en' },
    },
  };
  const resBlocked = makeMockRes();
  await skillCoachHandler(reqBlocked, resBlocked, {
    env: {
      SARVAM_ENABLED: 'true',
      SARVAM_MOCK_MODE: 'false',
      SARVAM_API_KEY: 'test-key',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
    },
    budgetManager: tightBudget,
    resolveUserFn: async () => ({ id: 'user_123' }),
    callSarvamFn: async () => {
      sarvamCalled = true;
      return {};
    },
  });

  assert.equal(resBlocked.statusCode, 402);
  assert.equal(sarvamCalled, false);

  // Also test open-ended evaluation prompt builder + fallback mock feedback helper
  const fbReq = buildQuizEvaluationFeedbackRequest({
    quiz: { subject: 'Physics', topic: 'Optics' },
    deterministicResult: { scorePct: 67, correctCount: 2, totalQuestions: 3, weakConcepts: ['Refraction'] },
    answers: { q3: 'Snell law relates angles' },
    profile: { language: 'en' },
  });
  assert.ok(fbReq.max_tokens <= 360);
  const fbMock = generateMockQuizEvaluationFeedback({
    deterministicResult: { scorePct: 67, correctCount: 2, totalQuestions: 3, weakConcepts: ['Refraction'] },
    profile: { language: 'ml' },
  });
  assert.match(fbMock, /67%/);
});
