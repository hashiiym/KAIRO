import { generateUuid } from './csv.js';
import { supabase } from './storage.js';

export const HABITS_STORAGE_KEY = 'retrocal_habits_v1';
export const HABIT_LOGS_STORAGE_KEY = 'retrocal_habit_logs_v1';

export const HABIT_CATEGORIES = ['FOCUS', 'STUDY', 'HEALTH', 'MINDSET', 'ROUTINE'];

export function toDateStr(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysLocal(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return toDateStr(dt);
}

export function getTodayDateStr() {
  return toDateStr(new Date());
}

export function getMonthDays(year, monthIndex) {
  const totalDays = new Date(year, monthIndex + 1, 0).getDate();
  const days = [];
  for (let day = 1; day <= totalDays; day++) {
    const d = new Date(year, monthIndex, day);
    days.push({
      day,
      dateStr: toDateStr(d),
      weekdayShort: ['S', 'M', 'T', 'W', 'T', 'F', 'S'][d.getDay()],
      weekdayName: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
    });
  }
  return days;
}

export function getWeekDays(anchorDateStr) {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const anchor = new Date(y, m - 1, d);
  const start = new Date(y, m - 1, d - anchor.getDay());
  const days = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    days.push({
      day: dt.getDate(),
      dateStr: toDateStr(dt),
      weekdayShort: ['S', 'M', 'T', 'W', 'T', 'F', 'S'][dt.getDay()],
      weekdayName: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()],
    });
  }
  return days;
}

export function buildSampleHabitsAndLogs(todayStr = getTodayDateStr()) {
  const sampleHabits = [
    {
      id: 'hab-init-1',
      name: 'Deep Study (90m)',
      category: 'STUDY',
      target_per_month: 24,
      sort_order: 1,
      is_archived: false,
    },
    {
      id: 'hab-init-2',
      name: 'Morning Workout',
      category: 'HEALTH',
      target_per_month: 22,
      sort_order: 2,
      is_archived: false,
    },
    {
      id: 'hab-init-3',
      name: 'Zero-Distraction Block',
      category: 'FOCUS',
      target_per_month: 25,
      sort_order: 3,
      is_archived: false,
    },
    {
      id: 'hab-init-4',
      name: 'Revise Notes & Flashcards',
      category: 'STUDY',
      target_per_month: 20,
      sort_order: 4,
      is_archived: false,
    },
    {
      id: 'hab-init-5',
      name: 'Read 20 Pages',
      category: 'MINDSET',
      target_per_month: 25,
      sort_order: 5,
      is_archived: false,
    },
  ];

  const logs = [];
  const patterns = {
    'hab-init-1': [0, 1, 2, 3, 5, 6, 7, 9, 10, 12],
    'hab-init-2': [1, 2, 4, 5, 7, 8, 10, 11],
    'hab-init-3': [0, 1, 2, 4, 6, 8, 9, 11],
    'hab-init-4': [0, 2, 3, 5, 7, 9],
    'hab-init-5': [1, 3, 4, 6, 8, 10],
  };

  for (const [habitId, offsets] of Object.entries(patterns)) {
    for (const offset of offsets) {
      const dateStr = addDaysLocal(todayStr, -offset);
      logs.push({
        id: `log-${habitId}-${dateStr}`,
        habit_id: habitId,
        completed_date: dateStr,
      });
    }
  }

  return { habits: sampleHabits, logs };
}

export function buildLogKey(habitId, dateStr) {
  return `${habitId}::${String(dateStr).slice(0, 10)}`;
}

export function createLogKeySet(logs = []) {
  const set = new Set();
  for (const log of logs) {
    if (log?.habit_id && log?.completed_date) {
      set.add(buildLogKey(log.habit_id, log.completed_date));
    }
  }
  return set;
}

/**
 * Computes current active streak ending today (or yesterday if today is not yet logged)
 * and the longest historical consecutive-day streak for one habit.
 */
export function computeHabitStreak(habitId, logKeySet, todayStr = getTodayDateStr()) {
  let currentStreak = 0;
  let cursor = logKeySet.has(buildLogKey(habitId, todayStr))
    ? todayStr
    : addDaysLocal(todayStr, -1);

  while (logKeySet.has(buildLogKey(habitId, cursor))) {
    currentStreak += 1;
    cursor = addDaysLocal(cursor, -1);
    if (currentStreak > 3660) break;
  }

  // Collect all sorted unique dates for this habit to compute longest streak
  const prefix = `${habitId}::`;
  const dates = [];
  for (const key of logKeySet) {
    if (key.startsWith(prefix)) {
      dates.push(key.slice(prefix.length));
    }
  }
  dates.sort();

  let longestStreak = 0;
  let run = 0;
  let prev = null;
  for (const d of dates) {
    if (prev && addDaysLocal(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = d;
  }

  return { currentStreak, bestStreak: Math.max(longestStreak, currentStreak) };
}

export function computeMonthlyAnalytics(habits, logs, year, monthIndex, todayStr = getTodayDateStr()) {
  const activeHabits = (habits || []).filter((h) => !h.is_archived);
  const monthDays = getMonthDays(year, monthIndex);
  const logKeySet = createLogKeySet(logs);
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;

  let totalCompleted = 0;
  const dailySeries = monthDays.map((dayObj) => {
    let doneCount = 0;
    for (const h of activeHabits) {
      if (logKeySet.has(buildLogKey(h.id, dayObj.dateStr))) {
        doneCount += 1;
      }
    }
    totalCompleted += doneCount;
    const pct = activeHabits.length > 0 ? Math.round((doneCount / activeHabits.length) * 100) : 0;
    return {
      ...dayObj,
      count: doneCount,
      pct,
      isToday: dayObj.dateStr === todayStr,
    };
  });

  // Rate denominator uses elapsed days in current month (up to today), or full month for past months
  const currentMonthPrefix = todayStr.slice(0, 8);
  let elapsedDays = monthDays.length;
  if (monthPrefix === currentMonthPrefix) {
    elapsedDays = Math.max(1, Number(todayStr.slice(8, 10)) || monthDays.length);
  } else if (monthPrefix > currentMonthPrefix) {
    elapsedDays = monthDays.length;
  }

  const elapsedPossible = activeHabits.length * elapsedDays;
  const overallRatePct =
    elapsedPossible > 0 ? Math.min(100, Math.round((totalCompleted / elapsedPossible) * 100)) : 0;

  let todayDone = 0;
  for (const h of activeHabits) {
    if (logKeySet.has(buildLogKey(h.id, todayStr))) todayDone += 1;
  }
  const todayPct =
    activeHabits.length > 0 ? Math.round((todayDone / activeHabits.length) * 100) : 0;

  let bestActiveStreak = 0;
  let targetsMetCount = 0;
  const perHabitStats = activeHabits.map((h) => {
    let doneCount = 0;
    for (const d of monthDays) {
      if (logKeySet.has(buildLogKey(h.id, d.dateStr))) doneCount += 1;
    }
    const target = Math.max(1, Math.min(monthDays.length, Number(h.target_per_month) || 25));
    const targetPct = Math.min(100, Math.round((doneCount / target) * 100));
    const { currentStreak, bestStreak } = computeHabitStreak(h.id, logKeySet, todayStr);
    if (currentStreak > bestActiveStreak) bestActiveStreak = currentStreak;
    if (doneCount >= target) targetsMetCount += 1;
    return {
      habit: h,
      doneCount,
      target,
      targetPct,
      currentStreak,
      bestStreak,
    };
  });

  return {
    totalCompleted,
    overallRatePct,
    todayDone,
    todayTotal: activeHabits.length,
    todayPct,
    bestActiveStreak,
    targetsMetCount,
    dailySeries,
    perHabitStats,
    logKeySet,
  };
}

function saveLocalHabitsState(habits, logs) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (Array.isArray(habits)) {
        localStorage.setItem(HABITS_STORAGE_KEY, JSON.stringify(habits));
      }
      if (Array.isArray(logs)) {
        localStorage.setItem(HABIT_LOGS_STORAGE_KEY, JSON.stringify(logs));
      }
    }
  } catch {}
}

export function readLocalHabitsState() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const hRaw = localStorage.getItem(HABITS_STORAGE_KEY);
    const lRaw = localStorage.getItem(HABIT_LOGS_STORAGE_KEY);
    if (!hRaw) return null;
    const habits = JSON.parse(hRaw);
    const logs = lRaw ? JSON.parse(lRaw) : [];
    if (!Array.isArray(habits)) return null;
    return { habits, logs: Array.isArray(logs) ? logs : [] };
  } catch {
    return null;
  }
}

export async function loadHabitsAndLogs() {
  if (supabase) {
    try {
      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser();

      if (!userErr && user?.id) {
        const [habRes, logRes] = await Promise.all([
          supabase
            .from('habits')
            .select('*')
            .eq('user_id', user.id)
            .eq('is_archived', false)
            .order('sort_order', { ascending: true }),
          supabase.from('habit_logs').select('*').eq('user_id', user.id),
        ]);

        if (!habRes.error && !logRes.error) {
          const habits = Array.isArray(habRes.data) ? habRes.data : [];
          const logs = Array.isArray(logRes.data) ? logRes.data : [];
          saveLocalHabitsState(habits, logs);
          return { habits, logs, cloudSynced: true, userId: user.id };
        }
      }
    } catch (err) {
      console.warn('Habit Desk Supabase load fallback:', err?.message || err);
    }
  }

  const local = readLocalHabitsState();
  if (local) {
    return { habits: local.habits, logs: local.logs, cloudSynced: false, userId: null };
  }

  const seeded = buildSampleHabitsAndLogs();
  saveLocalHabitsState(seeded.habits, seeded.logs);
  return { habits: seeded.habits, logs: seeded.logs, cloudSynced: false, userId: null };
}

export async function persistNewHabit(habitInput, existingHabits = []) {
  const maxOrder = existingHabits.reduce(
    (max, h) => (typeof h.sort_order === 'number' ? Math.max(max, h.sort_order) : max),
    0
  );
  const record = {
    id: generateUuid(),
    name: String(habitInput.name || '').trim(),
    category: String(habitInput.category || 'FOCUS').trim().toUpperCase(),
    target_per_month: Math.max(1, Math.min(31, Number(habitInput.target_per_month) || 25)),
    sort_order: maxOrder + 1,
    is_archived: false,
  };

  if (supabase) {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id) {
        const { data, error } = await supabase
          .from('habits')
          .insert([{ ...record, user_id: user.id }])
          .select();
        if (!error && Array.isArray(data) && data[0]) {
          return { habit: data[0], cloudSynced: true };
        }
      }
    } catch {}
  }

  return { habit: record, cloudSynced: false };
}

export async function persistUpdatedHabit(habitId, updates) {
  const cleanUpdates = {
    name: String(updates.name || '').trim(),
    category: String(updates.category || 'FOCUS').trim().toUpperCase(),
    target_per_month: Math.max(1, Math.min(31, Number(updates.target_per_month) || 25)),
  };

  if (supabase) {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id) {
        await supabase
          .from('habits')
          .update(cleanUpdates)
          .eq('id', habitId)
          .eq('user_id', user.id);
      }
    } catch {}
  }

  return cleanUpdates;
}

export async function persistDeleteHabit(habitId) {
  if (supabase) {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id) {
        await supabase.from('habits').delete().eq('id', habitId).eq('user_id', user.id);
      }
    } catch {}
  }
}

export async function persistHabitLogToggle(habitId, dateStr, shouldComplete) {
  const normalizedDate = String(dateStr).slice(0, 10);
  if (supabase) {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id) {
        if (shouldComplete) {
          const { data } = await supabase
            .from('habit_logs')
            .upsert(
              [
                {
                  id: generateUuid(),
                  user_id: user.id,
                  habit_id: habitId,
                  completed_date: normalizedDate,
                },
              ],
              { onConflict: 'user_id,habit_id,completed_date' }
            )
            .select();
          if (Array.isArray(data) && data[0]) return data[0];
        } else {
          await supabase
            .from('habit_logs')
            .delete()
            .eq('user_id', user.id)
            .eq('habit_id', habitId)
            .eq('completed_date', normalizedDate);
        }
      }
    } catch {}
  }

  return shouldComplete
    ? {
        id: `log-${habitId}-${normalizedDate}`,
        habit_id: habitId,
        completed_date: normalizedDate,
      }
    : null;
}

export function cacheHabitsState(habits, logs) {
  saveLocalHabitsState(habits, logs);
}
