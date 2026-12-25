import { generateUuid } from './csv.js';
import {
  addDaysToDateStr,
  formatLocalDateStr,
  getWeekdayIndex,
  parseLocalDateStr,
} from './taskScheduling.js';

export const MAX_PLAN_SESSIONS = 30;
export const MAX_PLAN_SPAN_DAYS = 180;

function parseMinutesFromHHMM(hhmm = '19:00') {
  const m = String(hhmm || '19:00').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 19 * 60;
  return Math.max(0, Math.min(23, Number(m[1]))) * 60 + Math.max(0, Math.min(59, Number(m[2])));
}

function formatHHMMFromMinutes(totalMin) {
  const clamped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function timeRangesOverlap(startA, durA, startB, durB) {
  const endA = startA + Math.max(15, durA);
  const endB = startB + Math.max(15, durB);
  return startA < endB && startB < endA;
}

function extractGoogleEventDateAndRange(evt) {
  const startRaw = evt?.start?.dateTime || evt?.start?.date || evt?.date || '';
  if (!startRaw) return null;
  const dateStr = String(startRaw).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;

  if (evt?.start?.dateTime && String(evt.start.dateTime).includes('T')) {
    const dtStart = new Date(evt.start.dateTime);
    const startMin = dtStart.getHours() * 60 + dtStart.getMinutes();
    let durMin = 60;
    if (evt?.end?.dateTime) {
      const dtEnd = new Date(evt.end.dateTime);
      const diff = Math.round((dtEnd.getTime() - dtStart.getTime()) / 60000);
      if (diff > 0 && diff <= 720) durMin = diff;
    }
    return { date: dateStr, startMin, durationMin: durMin, allDay: false };
  }

  return { date: dateStr, startMin: 0, durationMin: 1440, allDay: true };
}

/**
 * Inspects conflicts on a candidate date + HH:MM slot against:
 * 1) existing pending ordinary tasks
 * 2) scheduled Classroom [C] rows
 * 3) scheduled Syllabus [S] rows
 * 4) Google Calendar [G] events
 * Never mutates any external events or Classroom rows.
 */
export function detectSlotConflicts({
  date,
  time = '19:00',
  durationMinutes = 45,
  existingTasks = [],
  classroomItems = [],
  syllabusItems = [],
  googleEvents = [],
  ignoreTaskIds = new Set(),
}) {
  if (!date) return [];
  const startMin = parseMinutesFromHHMM(time);
  const dur = Math.max(15, Math.min(240, Number(durationMinutes) || 45));
  const conflicts = [];

  for (const t of existingTasks || []) {
    if (t.completed || ignoreTaskIds.has(t.id)) continue;
    if (String(t.date || '').slice(0, 10) !== date) continue;
    const tMin = parseMinutesFromHHMM(t.time || '10:00');
    if (timeRangesOverlap(startMin, dur, tMin, 45)) {
      conflicts.push({
        source: 'task',
        label: `[TASK] ${t.title} @ ${t.time || '10:00'}`,
      });
    }
  }

  for (const c of classroomItems || []) {
    if (String(c.scheduled_date || '').slice(0, 10) !== date || c.is_learned) continue;
    conflicts.push({
      source: 'classroom',
      label: `[C] ${c.topic} scheduled on ${date}`,
    });
  }

  for (const s of syllabusItems || []) {
    if (String(s.scheduled_date || '').slice(0, 10) !== date || s.is_learned) continue;
    conflicts.push({
      source: 'syllabus',
      label: `[S] ${s.topic} scheduled on ${date}`,
    });
  }

  for (const g of googleEvents || []) {
    const info = extractGoogleEventDateAndRange(g);
    if (!info || info.date !== date) continue;
    if (info.allDay || timeRangesOverlap(startMin, dur, info.startMin, info.durationMin)) {
      conflicts.push({
        source: 'gcal',
        label: `[G] ${g.summary || 'Google Calendar Event'}`,
      });
    }
  }

  return conflicts;
}

/**
 * Deterministically assigns calendar dates & times to AI-ordered milestones.
 * Zero AI calls occur here; live preview edits & preference tweaks recompute locally.
 */
export function scheduleLearningPlanMilestones({
  plan = {},
  planConfig = {},
  existingTasks = [],
  classroomItems = [],
  syllabusItems = [],
  googleEvents = [],
  todayStr = formatLocalDateStr(new Date()),
} = {}) {
  const milestones = Array.isArray(plan?.milestones) ? plan.milestones.slice(0, MAX_PLAN_SESSIONS) : [];
  const startDate =
    planConfig?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(planConfig.startDate)
      ? planConfig.startDate
      : addDaysToDateStr(todayStr, 1);
  const targetDate =
    planConfig?.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(planConfig.targetDate)
      ? planConfig.targetDate
      : '';
  const preferredTime =
    planConfig?.preferredTime && /^\d{2}:\d{2}$/.test(planConfig.preferredTime)
      ? planConfig.preferredTime
      : '19:00';
  const dailyMinutes = Math.max(15, Math.min(240, Number(planConfig?.dailyMinutes) || 45));
  const includeWeekends = planConfig?.includeWeekends !== false;
  const preferredWeekdays =
    Array.isArray(planConfig?.preferredWeekdays) && planConfig.preferredWeekdays.length > 0
      ? new Set(planConfig.preferredWeekdays.map(Number))
      : includeWeekends
        ? new Set([0, 1, 2, 3, 4, 5, 6])
        : new Set([1, 2, 3, 4, 5]);

  if (milestones.length === 0) {
    return {
      sessions: [],
      warnings: [],
      conflictsCount: 0,
      exceedsDeadline: false,
      totalMinutes: 0,
      estimatedCompletionDate: startDate,
      suggestedAdjustment: '',
      effectiveConfig: {
        startDate,
        targetDate,
        preferredTime,
        dailyMinutes,
        includeWeekends,
        preferredWeekdays: Array.from(preferredWeekdays),
        priority: planConfig?.priority || 'MEDIUM',
        reminder: planConfig?.reminder || '15m',
      },
    };
  }

  // Generate candidate eligible calendar days
  const eligibleDays = [];
  for (let offset = 0; offset <= MAX_PLAN_SPAN_DAYS && eligibleDays.length < milestones.length + 14; offset++) {
    const dStr = addDaysToDateStr(startDate, offset);
    if (preferredWeekdays.has(getWeekdayIndex(dStr))) {
      eligibleDays.push(dStr);
    }
  }
  if (eligibleDays.length === 0) eligibleDays.push(startDate);

  const sessions = [];
  let dayIdx = 0;
  let minutesUsedOnDay = 0;
  const preferredStartMin = parseMinutesFromHHMM(preferredTime);

  for (let i = 0; i < milestones.length; i++) {
    const m = milestones[i];
    const dur = Math.max(15, Math.min(180, Number(m.durationMinutes) || 45));

    // Advance to next eligible study day if adding this session exceeds dailyMinutes (unless current day is empty)
    if (minutesUsedOnDay > 0 && minutesUsedOnDay + dur > dailyMinutes) {
      dayIdx = Math.min(eligibleDays.length - 1, dayIdx + 1);
      minutesUsedOnDay = 0;
    }

    const assignedDate = eligibleDays[dayIdx] || addDaysToDateStr(startDate, i);
    const assignedTime = formatHHMMFromMinutes(preferredStartMin + minutesUsedOnDay);
    minutesUsedOnDay += dur;

    const conflicts = detectSlotConflicts({
      date: assignedDate,
      time: assignedTime,
      durationMinutes: dur,
      existingTasks,
      classroomItems,
      syllabusItems,
      googleEvents,
    });

    sessions.push({
      ...m,
      id: m.id || `ms_${i + 1}`,
      included: m.included !== false,
      sequenceOrder: i + 1,
      date: m.manualDate || assignedDate,
      time: m.manualTime || assignedTime,
      durationMinutes: dur,
      conflicts,
    });
  }

  return recalculatePlanScheduleMetrics({
    sessions,
    targetDate,
    startDate,
    preferredTime,
    dailyMinutes,
    includeWeekends,
    preferredWeekdays: Array.from(preferredWeekdays),
    priority: planConfig?.priority || 'MEDIUM',
    reminder: planConfig?.reminder || '15m',
    existingTasks,
    classroomItems,
    syllabusItems,
    googleEvents,
  });
}

/**
 * Recomputes conflicts, total minutes, completion date & deadline feasibility
 * when a user edits individual dates/times, reorders, toggles, or adjusts settings locally.
 */
export function recalculatePlanScheduleMetrics({
  sessions = [],
  targetDate = '',
  startDate = '',
  preferredTime = '19:00',
  dailyMinutes = 45,
  includeWeekends = true,
  preferredWeekdays = [0, 1, 2, 3, 4, 5, 6],
  priority = 'MEDIUM',
  reminder = '15m',
  existingTasks = [],
  classroomItems = [],
  syllabusItems = [],
  googleEvents = [],
} = {}) {
  const rechecked = sessions.map((s, idx) => {
    const conflicts =
      s.included !== false
        ? detectSlotConflicts({
            date: s.date,
            time: s.time,
            durationMinutes: s.durationMinutes,
            existingTasks,
            classroomItems,
            syllabusItems,
            googleEvents,
          })
        : [];
    return { ...s, sequenceOrder: idx + 1, conflicts };
  });

  const active = rechecked.filter((s) => s.included !== false);
  const totalMinutes = active.reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);
  const sortedDates = active.map((s) => s.date).filter(Boolean).sort();
  const effectiveStart = sortedDates[0] || startDate;
  const estimatedCompletionDate = sortedDates[sortedDates.length - 1] || startDate;

  const warnings = [];
  let exceedsDeadline = false;
  let suggestedAdjustment = '';

  if (targetDate && estimatedCompletionDate && targetDate < startDate) {
    exceedsDeadline = true;
    warnings.push(`Target deadline (${targetDate}) is earlier than start date (${startDate}).`);
  } else if (targetDate && estimatedCompletionDate && estimatedCompletionDate > targetDate) {
    exceedsDeadline = true;
    const startDt = parseLocalDateStr(startDate || effectiveStart);
    const endDt = parseLocalDateStr(targetDate);
    const spanDays = startDt && endDt ? Math.max(1, Math.round((endDt - startDt) / 86400000) + 1) : 7;
    const neededMinPerDay = Math.ceil(totalMinutes / spanDays);
    suggestedAdjustment = `Increase daily time to ~${Math.min(240, Math.max(dailyMinutes + 15, neededMinPerDay))}m/day or extend deadline to ${estimatedCompletionDate}.`;
    warnings.push(
      `Current pace ends on ${estimatedCompletionDate}, past target ${targetDate}. ${suggestedAdjustment}`
    );
  }

  const conflictsCount = active.filter((s) => s.conflicts && s.conflicts.length > 0).length;
  if (conflictsCount > 0) {
    warnings.push(
      `${conflictsCount} session(s) overlap existing Calendar / Classroom / G-Cal items (nothing else will be moved automatically).`
    );
  }

  return {
    sessions: rechecked,
    warnings,
    conflictsCount,
    exceedsDeadline,
    totalMinutes,
    activeCount: active.length,
    estimatedCompletionDate,
    suggestedAdjustment,
    effectiveConfig: {
      startDate: effectiveStart || startDate,
      targetDate,
      preferredTime,
      dailyMinutes,
      includeWeekends,
      preferredWeekdays,
      priority,
      reminder,
    },
  };
}

/**
 * Converts confirmed editable Learning Plan sessions into unified KAIRO
 * `task_series` (`sequence`) + `tasks` rows without duplicating derived study tasks.
 */
export function buildConfirmedLearningPlanPayload({
  plan = {},
  scheduleState = {},
  actionId = '',
  timezone = 'Asia/Kolkata',
}) {
  const included = (scheduleState.sessions || []).filter((s) => s.included !== false && s.title?.trim());
  const seriesId = generateUuid();
  const cfg = scheduleState.effectiveConfig || {};
  const dates = included.map((s) => s.date).filter(Boolean).sort();

  const subjectTagRaw = String(plan.subject || 'LEARN')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 12);
  const planTag = subjectTagRaw && subjectTagRaw !== 'GENERAL' ? `#${subjectTagRaw}` : '#LEARN';

  const seriesInput = {
    id: seriesId,
    name: String(plan.title || 'Learning Plan').trim().slice(0, 96),
    description: String(plan.objective || plan.rationale || '').trim().slice(0, 300),
    series_type: 'sequence',
    start_date: dates[0] || cfg.startDate,
    end_date: cfg.targetDate || dates[dates.length - 1] || cfg.startDate,
    timezone,
    scheduling_config: {
      source: 'sarvam_learning_plan',
      actionId: actionId || null,
      defaultTime: cfg.preferredTime || '19:00',
      dailyMinutes: cfg.dailyMinutes || 45,
      preferredWeekdays: cfg.preferredWeekdays || [0, 1, 2, 3, 4, 5, 6],
      priority: cfg.priority || 'MEDIUM',
      tag: planTag,
      reminder: cfg.reminder || '15m',
      focusAreas: plan.focusAreas || [],
      rationale: plan.rationale || '',
      milestoneMeta: included.map((s, idx) => ({
        sequenceOrder: idx + 1,
        activityType: s.activityType || 'Learn',
        durationMinutes: s.durationMinutes || 45,
        expectedOutcome: s.expectedOutcome || '',
        weaknessRef: s.weaknessRef || null,
        linkedTopicRef: s.linkedTopicRef || null,
      })),
    },
  };

  const taskRows = included.map((s, idx) => {
    const notesParts = [
      `[${String(s.activityType || 'Learn').toUpperCase()} · ${s.durationMinutes}m]`,
      s.expectedOutcome ? `Outcome: ${s.expectedOutcome}` : '',
      s.weaknessRef ? `Weakness Focus: ${s.weaknessRef}` : '',
      s.prerequisites?.length ? `Prereq: ${s.prerequisites.join(', ')}` : '',
      s.linkedTopicRef?.topic
        ? `Ref Topic: ${s.linkedTopicRef.subject || ''} · ${s.linkedTopicRef.topic}`
        : '',
    ].filter(Boolean);

    return {
      id: generateUuid(),
      series_id: seriesId,
      sequence_order: idx + 1,
      occurrence_key: `${seriesId}::learn::${idx + 1}`,
      title: `${s.title}`,
      date: s.date,
      time: s.time || cfg.preferredTime || '19:00',
      priority: s.priority || cfg.priority || 'MEDIUM',
      tag: planTag,
      notes: notesParts.join(' | '),
      reminder: cfg.reminder || '15m',
      completed: false,
      original_scheduled_at: `${s.date}T${s.time || cfg.preferredTime || '19:00'}`,
    };
  });

  return { seriesInput, taskRows };
}

/**
 * Deterministic adaptive revision adjustment previewer for an existing Learning Plan.
 * Preserves completed tasks and outputs reviewable changes without mutating DB directly.
 */
export function buildAdaptivePlanAdjustmentPreview({
  plan,
  planTasks = [],
  mode = 'shift_next_week', // 'shift_next_week' | 'reduce_30m' | 'prioritize_weak' | 'compress_before_deadline'
  weakConcepts = [],
  todayStr = formatLocalDateStr(new Date()),
} = {}) {
  const ordered = [...(planTasks || [])].sort(
    (a, b) =>
      (a.sequence_order || 9999) - (b.sequence_order || 9999) ||
      String(a.date || '').localeCompare(String(b.date || ''))
  );
  const unfinished = ordered.filter((t) => !t.completed);
  const completedCount = ordered.length - unfinished.length;

  if (unfinished.length === 0) {
    return {
      changes: [],
      newMilestones: [],
      warnings: ['All tasks in this plan are already completed.'],
      summary: 'Nothing unfinished to adjust.',
    };
  }

  const weakNames = (weakConcepts || []).map((w) => String(w.concept || w).toLowerCase());
  const nextWeekStart = addDaysToDateStr(todayStr, 7);
  const cfg = plan?.scheduling_config || {};
  const baseTime = cfg.defaultTime || '19:00';

  if (mode === 'shift_next_week') {
    const changes = unfinished.map((t, idx) => ({
      id: t.id,
      title: t.title,
      fromDate: t.date,
      toDate: addDaysToDateStr(nextWeekStart, idx),
      time: t.time || baseTime,
    }));
    return {
      changes,
      newMilestones: [],
      warnings: [],
      summary: `Shifts ${unfinished.length} unfinished session(s) starting ${nextWeekStart} (preserves ${completedCount} completed).`,
    };
  }

  if (mode === 'reduce_30m') {
    // Space sessions to 1 per day if compacting to 30m pace & update notes label cleanly in preview
    const anchor = addDaysToDateStr(todayStr, 1);
    const changes = unfinished.map((t, idx) => ({
      id: t.id,
      title: t.title,
      fromDate: t.date,
      toDate: addDaysToDateStr(anchor, idx),
      time: t.time || baseTime,
    }));
    return {
      changes,
      newMilestones: [],
      updatedDailyMinutes: 30,
      warnings: ['Limits workload to one lighter 30m session/day starting tomorrow.'],
      summary: `Re-spaces ${unfinished.length} pending sessions into daily 30m blocks starting ${anchor}.`,
    };
  }

  if (mode === 'prioritize_weak') {
    const anchor = addDaysToDateStr(todayStr, 1);
    const isWeakTask = (t) => {
      const hay = `${t.title || ''} ${t.notes || ''}`.toLowerCase();
      return weakNames.some((w) => w && hay.includes(w));
    };
    const reordered = [
      ...unfinished.filter(isWeakTask),
      ...unfinished.filter((t) => !isWeakTask(t)),
    ];
    const changes = reordered.map((t, idx) => ({
      id: t.id,
      title: t.title,
      fromDate: t.date,
      toDate: addDaysToDateStr(anchor, idx),
      time: t.time || baseTime,
    }));
    const newMilestones =
      weakNames.length > 0 && !unfinished.some(isWeakTask)
        ? [
            {
              title: `Targeted Drill: ${weakConcepts[0]?.concept || weakConcepts[0]}`,
              date: anchor,
              time: baseTime,
              priority: 'HIGH',
              notes: '[REVISE · 30m] Added from latest quiz weak-concept evidence.',
            },
          ]
        : [];
    return {
      changes,
      newMilestones,
      warnings: [],
      summary: `Prioritizes weak-concept sessions first starting ${anchor} while keeping ${completedCount} completed task(s) intact.`,
    };
  }

  return { changes: [], newMilestones: [], warnings: [], summary: '' };
}
