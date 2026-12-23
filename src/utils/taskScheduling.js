import { generateUuid } from './csv.js';

export const MAX_RECURRENCE_OCCURRENCES = 120;
export const MAX_RECURRENCE_SPAN_DAYS = 366;

export const WEEKDAY_LABELS = [
  { id: 0, short: 'Sun', letter: 'S' },
  { id: 1, short: 'Mon', letter: 'M' },
  { id: 2, short: 'Tue', letter: 'T' },
  { id: 3, short: 'Wed', letter: 'W' },
  { id: 4, short: 'Thu', letter: 'T' },
  { id: 5, short: 'Fri', letter: 'F' },
  { id: 6, short: 'Sat', letter: 'S' },
];

export function parseLocalDateStr(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d);
}

export function formatLocalDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateStr(dateStr, deltaDays) {
  const dt = parseLocalDateStr(dateStr);
  if (!dt) return dateStr;
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDateStr(dt);
}

export function getWeekdayIndex(dateStr) {
  const dt = parseLocalDateStr(dateStr);
  return dt ? dt.getDay() : 0;
}

export function addMonthsClamped(anchorDateStr, monthsToAdd, anchorDay) {
  const dt = parseLocalDateStr(anchorDateStr);
  if (!dt) return anchorDateStr;
  const targetYear = dt.getFullYear();
  const targetMonthZero = dt.getMonth() + monthsToAdd;
  const firstOfTarget = new Date(targetYear, targetMonthZero, 1);
  const daysInTargetMonth = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0
  ).getDate();
  const clampedDay = Math.min(anchorDay, daysInTargetMonth);
  return formatLocalDateStr(
    new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), clampedDay)
  );
}

function isWeekend(dateStr) {
  const wd = getWeekdayIndex(dateStr);
  return wd === 0 || wd === 6;
}

/**
 * Generates bounded task occurrences for recurring tasks.
 * Supports daily, weekdays, weekly, monthly (clamped short months/leap years),
 * interval (every N days/weeks), and custom rules.
 */
export function generateRecurrenceOccurrences(config = {}) {
  const {
    title = '',
    startDate,
    endCondition = 'count', // 'count' | 'endDate'
    occurrenceCount = 10,
    endDate = '',
    time = '10:00',
    frequency = 'weekdays', // 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'interval_days' | 'interval_weeks' | 'custom'
    interval = 1,
    weekdays = [1, 3, 5],
    excludeWeekends = false,
    priority = 'MEDIUM',
    tag = 'WORK',
    reminder = '15m',
    notes = '',
    seriesId = null,
  } = config;

  const startDt = parseLocalDateStr(startDate);
  if (!startDt || !title.trim()) {
    return { occurrences: [], capped: false, warnings: [] };
  }

  const maxCount = Math.max(
    1,
    Math.min(
      MAX_RECURRENCE_OCCURRENCES,
      endCondition === 'count' ? Number(occurrenceCount) || 10 : MAX_RECURRENCE_OCCURRENCES
    )
  );
  const maxAllowedEndStr = addDaysToDateStr(startDate, MAX_RECURRENCE_SPAN_DAYS);
  const effectiveEndStr =
    endCondition === 'endDate' && endDate
      ? endDate <= maxAllowedEndStr
        ? endDate
        : maxAllowedEndStr
      : maxAllowedEndStr;

  const selectedWeekdays =
    Array.isArray(weekdays) && weekdays.length > 0
      ? new Set(weekdays.map(Number))
      : new Set([startDt.getDay()]);
  const stepN = Math.max(1, Math.min(90, Number(interval) || 1));
  const anchorDay = startDt.getDate();

  const dates = [];
  const warnings = [];
  let capped = false;

  if (frequency === 'monthly') {
    for (let mOffset = 0; mOffset < 24 && dates.length < maxCount; mOffset += stepN) {
      let candidate = addMonthsClamped(startDate, mOffset, anchorDay);
      if (candidate < startDate) continue;
      if (excludeWeekends && isWeekend(candidate)) {
        // Move weekend monthly date to Monday while keeping it inside the schedule bounds
        const wd = getWeekdayIndex(candidate);
        candidate = addDaysToDateStr(candidate, wd === 6 ? 2 : 1);
      }
      if (candidate > effectiveEndStr) break;
      dates.push(candidate);
    }
  } else {
    const startMs = startDt.getTime();
    for (let dayOffset = 0; dayOffset <= MAX_RECURRENCE_SPAN_DAYS; dayOffset++) {
      if (dates.length >= maxCount) {
        if (endCondition === 'endDate' && dates.length >= MAX_RECURRENCE_OCCURRENCES) {
          capped = true;
        }
        break;
      }

      const candidate = addDaysToDateStr(startDate, dayOffset);
      if (candidate > effectiveEndStr) break;
      if (excludeWeekends && isWeekend(candidate)) continue;

      const wd = getWeekdayIndex(candidate);
      const weeksSinceStart = Math.floor(
        (parseLocalDateStr(candidate).getTime() - startMs) / (7 * 86400000)
      );

      let matches = false;
      if (frequency === 'daily') {
        matches = true;
      } else if (frequency === 'interval_days') {
        matches = dayOffset % stepN === 0;
      } else if (frequency === 'weekdays') {
        matches = selectedWeekdays.has(wd);
      } else if (frequency === 'weekly') {
        matches = wd === startDt.getDay() && weeksSinceStart % stepN === 0;
      } else if (frequency === 'interval_weeks' || frequency === 'custom') {
        matches = selectedWeekdays.has(wd) && weeksSinceStart % stepN === 0;
      }

      if (matches) dates.push(candidate);
    }
  }

  if (endCondition === 'count' && Number(occurrenceCount) > MAX_RECURRENCE_OCCURRENCES) {
    capped = true;
    warnings.push(`Capped at ${MAX_RECURRENCE_OCCURRENCES} occurrences per batch for safety.`);
  } else if (capped) {
    warnings.push(`Bounded at ${MAX_RECURRENCE_OCCURRENCES} occurrences.`);
  }
  if (endCondition === 'endDate' && endDate && endDate > maxAllowedEndStr) {
    warnings.push(`Recurrence span bounded to ${MAX_RECURRENCE_SPAN_DAYS} days from start date.`);
  }

  const occurrences = dates.map((dateStr, idx) => ({
    id: generateUuid(),
    series_id: seriesId,
    sequence_order: idx + 1,
    occurrence_key: seriesId ? `${seriesId}::${dateStr}::${idx + 1}` : null,
    title: title.trim(),
    date: dateStr,
    time: time || '10:00',
    priority: priority || 'MEDIUM',
    tag: tag || 'WORK',
    notes: notes.trim(),
    reminder: reminder || '15m',
    completed: false,
    original_scheduled_at: `${dateStr}T${time || '10:00'}`,
  }));

  return { occurrences, capped, warnings };
}

/**
 * Generates an ordered schedule for sequential long-term plan milestones.
 * Checks deadline feasibility and surfaces conflict warnings without mutating existing tasks.
 */
export function generateSequentialPlanItems(config = {}, taskInputs = [], existingTasks = []) {
  const {
    startDate,
    defaultTime = '18:00',
    intervalDays = 1,
    tasksPerDay = 1,
    preferredWeekdays = [0, 1, 2, 3, 4, 5, 6],
    deadline = '',
    priority = 'MEDIUM',
    tag = 'PLAN',
    reminder = '15m',
    seriesId = null,
  } = config;

  const validTasks = (taskInputs || [])
    .map((item, i) => ({
      tempId: item.tempId || `step-${i + 1}`,
      title: String(typeof item === 'string' ? item : item?.title || '').trim(),
      notes: String(typeof item === 'string' ? '' : item?.notes || '').trim(),
    }))
    .filter((item) => item.title.length > 0)
    .slice(0, MAX_RECURRENCE_OCCURRENCES);

  const startDt = parseLocalDateStr(startDate);
  if (!startDt || validTasks.length === 0) {
    return { items: [], warnings: [], exceedsDeadline: false };
  }

  const stepDays = Math.max(1, Math.min(30, Number(intervalDays) || 1));
  const perDay = Math.max(1, Math.min(10, Number(tasksPerDay) || 1));
  const allowedWeekdays =
    Array.isArray(preferredWeekdays) && preferredWeekdays.length > 0
      ? new Set(preferredWeekdays.map(Number))
      : new Set([0, 1, 2, 3, 4, 5, 6]);

  // Build eligible dates forward
  const eligibleDates = [];
  for (let offset = 0; offset <= MAX_RECURRENCE_SPAN_DAYS && eligibleDates.length < validTasks.length; offset++) {
    const candidate = addDaysToDateStr(startDate, offset);
    if (!allowedWeekdays.has(getWeekdayIndex(candidate))) continue;
    // Respect intervalDays relative to last selected slot or start offset when intervalDays > 1
    if (stepDays > 1 && eligibleDates.length > 0) {
      const lastDt = parseLocalDateStr(eligibleDates[eligibleDates.length - 1]);
      const currDt = parseLocalDateStr(candidate);
      const diff = Math.round((currDt.getTime() - lastDt.getTime()) / 86400000);
      if (diff < stepDays) continue;
    }
    eligibleDates.push(candidate);
  }

  // Fallback if overly restrictive weekdays yielded too few dates
  if (eligibleDates.length === 0) {
    eligibleDates.push(startDate);
  }

  const items = [];
  let dateCursorIdx = 0;
  let countOnCurrentDate = 0;

  for (let idx = 0; idx < validTasks.length; idx++) {
    while (countOnCurrentDate >= perDay && dateCursorIdx < eligibleDates.length - 1) {
      dateCursorIdx += 1;
      countOnCurrentDate = 0;
    }
    const assignedDate = eligibleDates[dateCursorIdx] || addDaysToDateStr(startDate, idx);
    countOnCurrentDate += 1;

    const existingSameSlot = (existingTasks || []).filter(
      (t) => !t.completed && t.date === assignedDate && (t.time || '10:00') === (defaultTime || '18:00')
    );

    items.push({
      id: generateUuid(),
      tempId: validTasks[idx].tempId,
      series_id: seriesId,
      sequence_order: idx + 1,
      occurrence_key: seriesId ? `${seriesId}::seq::${idx + 1}` : null,
      title: validTasks[idx].title,
      notes: validTasks[idx].notes,
      date: assignedDate,
      time: defaultTime || '18:00',
      priority: priority || 'MEDIUM',
      tag: tag || 'PLAN',
      reminder: reminder || '15m',
      completed: false,
      original_scheduled_at: `${assignedDate}T${defaultTime || '18:00'}`,
      hasConflict: existingSameSlot.length > 0,
      conflictTitle: existingSameSlot[0]?.title || '',
    });
  }

  const warnings = [];
  const lastScheduledDate = items[items.length - 1]?.date || startDate;
  const exceedsDeadline = Boolean(deadline && lastScheduledDate > deadline);
  if (exceedsDeadline) {
    warnings.push(
      `Projected completion (${lastScheduledDate}) extends past target deadline (${deadline}).`
    );
  }

  const conflictCount = items.filter((i) => i.hasConflict).length;
  if (conflictCount > 0) {
    warnings.push(
      `${conflictCount} milestone${conflictCount === 1 ? '' : 's'} overlap with existing task times (existing tasks left unchanged).`
    );
  }

  return { items, warnings, exceedsDeadline };
}

/**
 * Generates non-mutating preview rows for Smart Rescheduling.
 */
export function previewSmartReschedule({
  planTasks = [],
  strategy = 'keep', // 'keep' | 'single' | 'shift_remaining' | 'redistribute'
  missedTaskId = null,
  targetDate,
  deadline = '',
  schedulingConfig = {},
}) {
  const ordered = [...planTasks].sort(
    (a, b) => (a.sequence_order || 9999) - (b.sequence_order || 9999) || String(a.date || '').localeCompare(String(b.date || ''))
  );
  const unfinished = ordered.filter((t) => !t.completed);
  if (strategy === 'keep' || unfinished.length === 0) {
    return { changes: [], warnings: [], unachievable: false };
  }

  const baseTarget = targetDate || formatLocalDateStr(new Date());
  const changes = [];
  const warnings = [];
  let unachievable = false;

  if (strategy === 'single') {
    const targetTask = unfinished.find((t) => t.id === missedTaskId) || unfinished[0];
    if (targetTask && targetTask.date !== baseTarget) {
      changes.push({
        id: targetTask.id,
        title: targetTask.title,
        fromDate: targetTask.date,
        toDate: baseTarget,
        time: targetTask.time || '18:00',
      });
    }
    return { changes, warnings, unachievable: false };
  }

  if (strategy === 'shift_remaining') {
    const pivotTask = unfinished.find((t) => t.id === missedTaskId) || unfinished[0];
    const pivotDt = parseLocalDateStr(pivotTask?.date || baseTarget);
    const targetDt = parseLocalDateStr(baseTarget);
    const deltaDays = Math.round((targetDt.getTime() - pivotDt.getTime()) / 86400000);
    const pivotSeq = pivotTask?.sequence_order || 0;

    for (const t of unfinished) {
      if ((t.sequence_order || 0) < pivotSeq && missedTaskId) continue;
      const newDate = addDaysToDateStr(t.date || baseTarget, deltaDays);
      if (newDate !== t.date) {
        changes.push({
          id: t.id,
          title: t.title,
          fromDate: t.date,
          toDate: newDate,
          time: t.time || '18:00',
        });
      }
    }

    if (deadline) {
      const lastDate = changes[changes.length - 1]?.toDate || unfinished[unfinished.length - 1]?.date;
      if (lastDate && lastDate > deadline) {
        unachievable = true;
        warnings.push(`Shifted schedule ends on ${lastDate}, after deadline ${deadline}.`);
      }
    }
    return { changes, warnings, unachievable };
  }

  if (strategy === 'redistribute') {
    const effectiveDeadline = deadline || addDaysToDateStr(baseTarget, 14);
    if (effectiveDeadline < baseTarget) {
      return {
        changes: [],
        warnings: [`Deadline (${effectiveDeadline}) is before start date (${baseTarget}).`],
        unachievable: true,
      };
    }

    const allowedWeekdays =
      Array.isArray(schedulingConfig?.preferredWeekdays) &&
      schedulingConfig.preferredWeekdays.length > 0
        ? new Set(schedulingConfig.preferredWeekdays.map(Number))
        : new Set([0, 1, 2, 3, 4, 5, 6]);
    const configuredPerDay = Math.max(1, Number(schedulingConfig?.tasksPerDay) || 1);

    const slots = [];
    for (let d = 0; d <= MAX_RECURRENCE_SPAN_DAYS; d++) {
      const candidate = addDaysToDateStr(baseTarget, d);
      if (candidate > effectiveDeadline) break;
      if (allowedWeekdays.has(getWeekdayIndex(candidate))) slots.push(candidate);
    }

    if (slots.length === 0) {
      return {
        changes: [],
        warnings: ['No eligible weekdays remain before the selected deadline.'],
        unachievable: true,
      };
    }

    if (unfinished.length > slots.length * configuredPerDay) {
      unachievable = true;
      warnings.push(
        `${unfinished.length} unfinished tasks exceed ${slots.length * configuredPerDay} available slots (${configuredPerDay}/day × ${slots.length} eligible days) before ${effectiveDeadline}.`
      );
    }

    for (let i = 0; i < unfinished.length; i++) {
      const t = unfinished[i];
      const slotIdx = Math.min(slots.length - 1, Math.floor((i * slots.length) / unfinished.length));
      const newDate = slots[slotIdx];
      changes.push({
        id: t.id,
        title: t.title,
        fromDate: t.date,
        toDate: newDate,
        time: t.time || '18:00',
      });
    }
    return { changes, warnings, unachievable };
  }

  return { changes, warnings, unachievable: false };
}

/**
 * Computes deterministic analytics for a long-term task plan / recurring series.
 */
export function computePlanAnalytics(plan, planTasks = [], todayStr = formatLocalDateStr(new Date())) {
  const ordered = [...(planTasks || [])].sort(
    (a, b) =>
      (a.sequence_order || 9999) - (b.sequence_order || 9999) ||
      String(a.date || '').localeCompare(String(b.date || ''))
  );

  const total = ordered.length;
  const completedTasks = ordered.filter((t) => t.completed);
  const pendingTasks = ordered.filter((t) => !t.completed);
  const overdueTasks = pendingTasks.filter((t) => t.date && t.date < todayStr);
  const completedCount = completedTasks.length;
  const pendingCount = pendingTasks.length;
  const overdueCount = overdueTasks.length;
  const completionPct = total > 0 ? Math.round((completedCount / total) * 100) : 0;

  // On-time performance uses original_scheduled_at (immutable baseline) when available
  let onTimeEligible = 0;
  let onTimeCount = 0;
  for (const t of completedTasks) {
    const baselineDate = t.original_scheduled_at
      ? String(t.original_scheduled_at).slice(0, 10)
      : t.date || '';
    const doneDate = t.completed_at
      ? String(t.completed_at).slice(0, 10)
      : t.date || todayStr;
    if (baselineDate) {
      onTimeEligible += 1;
      if (doneDate <= baselineDate) onTimeCount += 1;
    }
  }
  const onTimePct = onTimeEligible > 0 ? Math.round((onTimeCount / onTimeEligible) * 100) : null;

  // Expected completion date: latest pending task date (or plan end_date / last completed date)
  const allDates = ordered.map((t) => t.date).filter(Boolean).sort();
  const pendingDates = pendingTasks.map((t) => t.date).filter(Boolean).sort();
  const expectedCompletionDate =
    pendingDates[pendingDates.length - 1] || allDates[allDates.length - 1] || plan?.end_date || null;

  const nextTask = pendingTasks[0] || null;

  // Weekly buckets for Planned vs Actual line chart & Weekly completion bar chart
  const weekBucketsMap = new Map();
  const ensureWeekBucket = (dateStr) => {
    const dt = parseLocalDateStr(dateStr);
    if (!dt) return null;
    const sun = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - dt.getDay());
    const key = formatLocalDateStr(sun);
    if (!weekBucketsMap.has(key)) {
      weekBucketsMap.set(key, {
        weekStart: key,
        label: key.slice(5),
        plannedInWeek: 0,
        completedInWeek: 0,
      });
    }
    return weekBucketsMap.get(key);
  };

  for (const t of ordered) {
    const plannedDate = t.original_scheduled_at
      ? String(t.original_scheduled_at).slice(0, 10)
      : t.date;
    if (plannedDate) {
      const b = ensureWeekBucket(plannedDate);
      if (b) b.plannedInWeek += 1;
    }
    if (t.completed) {
      const doneDate = t.completed_at
        ? String(t.completed_at).slice(0, 10)
        : t.date || todayStr;
      const b = ensureWeekBucket(doneDate);
      if (b) b.completedInWeek += 1;
    }
  }

  const rawWeeks = Array.from(weekBucketsMap.values()).sort((a, b) =>
    a.weekStart.localeCompare(b.weekStart)
  );
  let cumPlanned = 0;
  let cumActual = 0;
  const weeklySeries = rawWeeks.map((w) => {
    cumPlanned += w.plannedInWeek;
    cumActual += w.completedInWeek;
    return {
      ...w,
      cumPlanned,
      cumActual,
    };
  });

  const avgWeeklyCompletion =
    rawWeeks.length > 0 ? Number((completedCount / rawWeeks.length).toFixed(1)) : 0;

  return {
    total,
    completedCount,
    pendingCount,
    overdueCount,
    completionPct,
    onTimePct,
    onTimeCount,
    onTimeEligible,
    avgWeeklyCompletion,
    expectedCompletionDate,
    nextTask,
    remainingMilestones: pendingTasks,
    orderedMilestones: ordered,
    weeklySeries,
  };
}
