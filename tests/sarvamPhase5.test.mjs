import test from 'node:test';
import assert from 'node:assert/strict';
import skillCoachHandler from '../api/skill-coach.js';
import { createBudgetManager } from '../api/sarvam/_budget.js';
import {
  buildLearningPlanRequest,
  computeQuizAnswerKeyHmac,
  normalizeGeneratedLearningPlan,
  verifyQuizAnswerKeyHmac,
} from '../api/sarvam/_provider.js';
import { generateMockLearningPlanCompletion } from '../api/sarvam/_mock.js';
import {
  buildAdaptivePlanAdjustmentPreview,
  buildConfirmedLearningPlanPayload,
  recalculatePlanScheduleMetrics,
  scheduleLearningPlanMilestones,
} from '../src/utils/learningPlanScheduler.js';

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

test('Phase 5 scheduler respects daily minutes, skips weekends when disabled, and detects Task/Classroom/Syllabus/GCal conflicts cleanly', () => {
  const plan = {
    title: 'Embedded C Roadmap',
    subject: 'Embedded Systems',
    objective: 'Master registers and interrupts',
    milestones: [
      { id: 'm1', title: 'Bitwise Masks', activityType: 'Learn', durationMinutes: 45 },
      { id: 'm2', title: 'GPIO Registers', activityType: 'Practise', durationMinutes: 45 },
      { id: 'm3', title: 'Interrupts', activityType: 'Quiz', durationMinutes: 30 },
    ],
  };

  // Start Friday 2026-12-25 with weekends excluded -> M1 on Fri (25), M2 skips Sat/Sun -> Mon (28), M3 -> Tue (29)
  const existingTasks = [
    { id: 't1', title: 'Existing Evening Review', date: '2026-12-25', time: '19:00', completed: false },
  ];
  const classroomItems = [
    { id: 'c1', subject: 'Embedded Systems', topic: 'GPIO Registers', scheduled_date: '2026-12-28', is_learned: false },
  ];
  const googleEvents = [
    { summary: 'Weekly Lab Sync', start: { dateTime: '2026-12-29T19:15:00' }, end: { dateTime: '2026-12-29T20:00:00' } },
  ];

  const sched = scheduleLearningPlanMilestones({
    plan,
    planConfig: {
      startDate: '2026-12-25',
      targetDate: '2026-12-27', // Intentionally tight -> triggers deadline feasibility warning
      preferredTime: '19:00',
      dailyMinutes: 45,
      includeWeekends: false,
    },
    existingTasks,
    classroomItems,
    syllabusItems: [],
    googleEvents,
  });

  assert.equal(sched.sessions[0].date, '2026-12-25');
  assert.equal(sched.sessions[1].date, '2026-12-28'); // Skipped Sat 26 & Sun 27
  assert.equal(sched.sessions[2].date, '2026-12-29');

  assert.ok(sched.sessions[0].conflicts.some((c) => c.source === 'task'));
  assert.ok(sched.sessions[1].conflicts.some((c) => c.source === 'classroom'));
  assert.ok(sched.sessions[2].conflicts.some((c) => c.source === 'gcal'));
  assert.equal(sched.conflictsCount, 3);
  assert.equal(sched.exceedsDeadline, true);
  assert.ok(sched.suggestedAdjustment.length > 10);

  // Recalculating after local edit uses zero AI and updates completion date cleanly
  const moved = sched.sessions.map((s) => ({ ...s, date: '2026-12-25', time: '07:00' }));
  const localRecalc = recalculatePlanScheduleMetrics({
    sessions: moved,
    targetDate: '2026-12-27',
    startDate: '2026-12-25',
    existingTasks: [{ id: 't1', title: 'Existing Evening Review', date: '2026-12-25', time: '19:00', completed: false }],
    classroomItems: [],
    syllabusItems: [],
    googleEvents: [],
  });
  assert.equal(localRecalc.exceedsDeadline, false);
  assert.equal(localRecalc.conflictsCount, 0);
});

test('Confirmed learning plan payload maps cleanly into unified task_series & tasks without duplicating study tasks', () => {
  const plan = {
    title: 'STM32 Mastery',
    subject: 'Microcontrollers',
    objective: 'Exam readiness',
    focusAreas: ['Timers', 'Interrupts'],
    milestones: [
      {
        id: 'm1',
        title: 'Timers & PWM',
        activityType: 'Learn',
        durationMinutes: 60,
        expectedOutcome: 'Configure TIM2 PWM',
        weaknessRef: 'Timers',
        linkedTopicRef: { sourceTable: 'classroom', id: 'cls-9', subject: 'Microcontrollers', topic: 'Timers' },
      },
      { id: 'm2', title: 'Skipped Step', activityType: 'Revise', durationMinutes: 30, included: false },
    ],
  };

  const sched = scheduleLearningPlanMilestones({
    plan,
    planConfig: { startDate: '2026-12-26', preferredTime: '19:00', dailyMinutes: 60 },
  });
  // Uncheck milestone 2
  const updatedSessions = sched.sessions.map((s, idx) => (idx === 1 ? { ...s, included: false } : s));
  const { seriesInput, taskRows } = buildConfirmedLearningPlanPayload({
    plan,
    scheduleState: { ...sched, sessions: updatedSessions },
    actionId: 'act_plan_1',
    timezone: 'Asia/Kolkata',
  });

  assert.equal(seriesInput.series_type, 'sequence');
  assert.equal(seriesInput.scheduling_config.source, 'sarvam_learning_plan');
  assert.equal(taskRows.length, 1);
  assert.equal(taskRows[0].series_id, seriesInput.id);
  assert.equal(taskRows[0].tag, '#MICROCONTROL');
  assert.match(taskRows[0].notes, /\[LEARN · 60m\]/);
  assert.match(taskRows[0].notes, /Weakness Focus: Timers/);
});

test('Adaptive rescheduling preserves completed tasks and generates editable weak-concept priority updates', () => {
  const plan = { id: 'series-1', name: 'Embedded Plan', scheduling_config: { defaultTime: '19:00' } };
  const planTasks = [
    { id: 't1', title: 'Binary Basics', date: '2026-12-20', completed: true, sequence_order: 1 },
    { id: 't2', title: 'GPIO Polling', date: '2026-12-22', completed: false, sequence_order: 2 },
    { id: 't3', title: 'Bitwise Operations Drill', date: '2026-12-23', completed: false, sequence_order: 3 },
  ];

  const previewWeak = buildAdaptivePlanAdjustmentPreview({
    plan,
    planTasks,
    mode: 'prioritize_weak',
    weakConcepts: [{ concept: 'Bitwise Operations' }],
    todayStr: '2026-12-25',
  });

  // Completed task t1 MUST NOT appear in changes; t3 moves before t2 starting 2026-12-26
  assert.equal(previewWeak.changes.length, 2);
  assert.ok(!previewWeak.changes.some((c) => c.id === 't1'));
  assert.equal(previewWeak.changes[0].id, 't3');
  assert.equal(previewWeak.changes[0].toDate, '2026-12-26');
  assert.equal(previewWeak.changes[1].id, 't2');
  assert.equal(previewWeak.changes[1].toDate, '2026-12-27');
});

test('normalizeGeneratedLearningPlan grounds topics safely and refuses invalid outputs, while Quiz HMAC prevents key tampering', async () => {
  const req = buildLearningPlanRequest({
    profile: { subject: 'Embedded C', level: 'beginner', language: 'en' },
    goalPrompt: 'Teach me Embedded C in 14 days',
    planConfig: { dailyMinutes: 60 },
  });
  assert.ok(req.max_tokens <= 1650);
  assert.match(req.messages[0].content, /never invent topic IDs/i);

  assert.throws(
    () => normalizeGeneratedLearningPlan({ choices: [{ message: { content: '{}' } }] }),
    /could not be validated/i
  );

  const mockCompletion = generateMockLearningPlanCompletion({
    profile: { subject: 'Embedded Systems', language: 'manglish' },
    goalPrompt: 'Help me improve weak topics from last quiz',
    weakConcepts: ['Bitwise Operations'],
  });

  const normalized = normalizeGeneratedLearningPlan(mockCompletion, {
    fallbackSubject: 'Embedded Systems',
    knownTopics: [{ id: 'cls-real-1', subject: 'Embedded Systems', module_name: 'Mod 1', topic: 'Bitwise Operations' }],
  });
  assert.ok(normalized.milestones.length >= 3);
  assert.equal(normalized.milestones[0].linkedTopicRef?.id, 'cls-real-1');

  // Test HMAC tamper rejection on evaluate_quiz
  const quiz = {
    id: 'qz-sec-1',
    subject: 'C',
    topic: 'Pointers',
    questions: [
      { id: 'q1', type: 'mcq', conceptTag: 'Pointers', prompt: 'Q?', options: ['A', 'B', 'C', 'D'], correctIndex: 1 },
    ],
  };
  quiz.integrityToken = computeQuizAnswerKeyHmac(quiz, 'test-secret');
  assert.equal(verifyQuizAnswerKeyHmac(quiz, 'test-secret').valid, true);

  // Tamper correctIndex client-side -> HMAC fails -> /api/skill-coach rejects 403
  const tamperedQuiz = {
    ...quiz,
    questions: [{ ...quiz.questions[0], correctIndex: 0 }],
  };
  const resTamper = makeMockRes();
  await skillCoachHandler(
    {
      method: 'POST',
      headers: {},
      body: {
        requestId: 'tamper_test_1',
        intent: 'evaluate_quiz',
        quiz: tamperedQuiz,
        answers: { q1: 0 },
      },
    },
    resTamper,
    {
      env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true', SARVAM_QUIZ_SECRET: 'test-secret' },
      budgetManager: createBudgetManager(),
      resolveUserFn: async () => ({ id: 'u-p5-tamper' }),
    }
  );
  assert.equal(resTamper.statusCode, 403);
});

test('api/skill-coach generate_learning_plan runs at 0 credits in mock mode and enforces 401/402/600-cap in live mode', async () => {
  const budgetManager = createBudgetManager({
    env: {
      SARVAM_TOTAL_BUDGET_CREDITS: '1000',
      SARVAM_PROTECTED_RESERVE_CREDITS: '400',
      SARVAM_PHASE_BUDGET_CREDITS: '100',
      SARVAM_PHASE2_BUDGET_CREDITS: '150',
      SARVAM_PHASE3_BUDGET_CREDITS: '150',
      SARVAM_PHASE4_BUDGET_CREDITS: '100',
      SARVAM_PHASE5_BUDGET_CREDITS: '100',
    },
  });

  // Cumulative cap should equal 600 leaving 400 reserve protected
  assert.equal(budgetManager.getSnapshot().maxSpendableBudget, 600);
  assert.equal(budgetManager.getSnapshot().protectedReserve, 400);

  const resMock = makeMockRes();
  await skillCoachHandler(
    {
      method: 'POST',
      headers: {},
      body: {
        requestId: 'p5_mock_1',
        intent: 'generate_learning_plan',
        goalPrompt: 'Schedule one hour of STM32 practice every evening',
        learningProfile: { subject: 'Embedded Systems', level: 'beginner', language: 'en', dailyMinutes: 60 },
      },
    },
    resMock,
    {
      env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'true' },
      budgetManager,
      resolveUserFn: async () => ({ id: 'u-p5-mock' }),
    }
  );
  assert.equal(resMock.statusCode, 200);
  assert.equal(resMock.body.mode, 'mock');
  assert.equal(resMock.body.usage.confirmedCredits, 0);
  assert.ok(resMock.body.plan.milestones.length >= 4);
  assert.equal(budgetManager.getSnapshot().developmentSpent, 0);

  // Live unauthenticated -> 401
  const resNoAuth = makeMockRes();
  await skillCoachHandler(
    {
      method: 'POST',
      headers: {},
      body: { requestId: 'p5_live_noauth', intent: 'generate_learning_plan', goalPrompt: 'Learn Rust' },
    },
    resNoAuth,
    {
      env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'false', SARVAM_API_KEY: 'key' },
      budgetManager,
      resolveUserFn: async () => null,
    }
  );
  assert.equal(resNoAuth.statusCode, 401);

  // Tight budget stop -> 402
  const tightBudget = createBudgetManager({
    allowInMemoryFallback: true,
    env: { SARVAM_TOTAL_BUDGET_CREDITS: '400', SARVAM_PROTECTED_RESERVE_CREDITS: '400' },
  });
  let liveCalled = false;
  const resReserve = makeMockRes();
  await skillCoachHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer tok' },
      body: { requestId: 'p5_live_cap', intent: 'generate_learning_plan', goalPrompt: 'Learn Rust' },
    },
    resReserve,
    {
      env: { SARVAM_ENABLED: 'true', SARVAM_MOCK_MODE: 'false', SARVAM_API_KEY: 'key' },
      budgetManager: tightBudget,
      resolveUserFn: async () => ({ id: 'usr_1' }),
      callSarvamFn: async () => {
        liveCalled = true;
        return {};
      },
    }
  );
  assert.equal(resReserve.statusCode, 402);
  assert.equal(liveCalled, false);

  // Fail-closed budget hardening (unconditional across all environments without allowInMemoryFallback)
  const noDbLiveBudget = createBudgetManager({ env: {}, adminClient: null });
  const resNoDb = await noDbLiveBudget.reserve({
    requestId: 'live_no_db_1',
    userId: '11111111-1111-4111-8111-111111111111',
    product: 'chat',
    model: 'sarvam-105b',
    mode: 'live',
    estimatedInputTokens: 200,
    estimatedOutputTokens: 200,
  });
  assert.equal(resNoDb.allowed, false);
  assert.equal(resNoDb.status, 503);
  assert.equal(resNoDb.reason, 'budget_persistence_unavailable');

  const brokenRpcBudget = createBudgetManager({
    env: {},
    adminClient: {
      rpc: async () => ({ data: null, error: { message: 'connection refused' } }),
    },
  });
  const resFailClosed = await brokenRpcBudget.reserve({
    requestId: 'prod_fail_closed_1',
    userId: '11111111-1111-4111-8111-111111111111',
    product: 'chat',
    model: 'sarvam-105b',
    mode: 'live',
    estimatedInputTokens: 200,
    estimatedOutputTokens: 200,
  });
  assert.equal(resFailClosed.allowed, false);
  assert.equal(resFailClosed.status, 503);
  assert.equal(resFailClosed.reason, 'budget_persistence_unavailable');

  // Verify finalize() returns real DB confirmedCredits & refreshed DB developmentSpent when usedPersistentDb=true
  const dbSyncedBudget = createBudgetManager({
    env: {},
    adminClient: {
      rpc: async () => ({ data: { allowed: true, development_spent: 1, remaining_spendable: 599 }, error: null }),
      from: (tbl) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () =>
              tbl === 'sarvam_usage_ledger'
                ? { data: { mode: 'live', confirmed_credits: 1, confirmed_inr: 0.032667 }, error: null }
                : { data: { total_allocation: 1000, protected_reserve: 400, development_spent: 1, phase_limit: 600, kill_switch: false }, error: null },
          }),
        }),
      }),
    },
  });
  const fin = await dbSyncedBudget.finalize({
    requestId: 'fin_db_sync_1',
    status: 'completed',
    audioSeconds: 4,
    usedPersistentDb: true,
  });
  assert.equal(fin.confirmedCredits, 1);
  assert.equal(fin.snapshot.developmentSpent, 1);
  assert.equal(fin.snapshot.remainingSpendable, 599);
});
