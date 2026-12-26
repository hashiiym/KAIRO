import { generateUuid } from './csv.js';
import { supabase, storage, normalizeTag } from './storage.js';

const SERIES_CACHE_PREFIX = 'kairo_task_series_v1_';

function getCacheKey(userId) {
  return `${SERIES_CACHE_PREFIX}${userId || 'anon'}`;
}

export function readCachedTaskSeries(userId) {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(getCacheKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCachedTaskSeries(userId, list) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getCacheKey(userId), JSON.stringify(list || []));
    }
  } catch {}
}

export async function loadTaskSeries() {
  let authedUserId = null;
  if (supabase) {
    try {
      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser();
      if (!userErr && user?.id) {
        authedUserId = user.id;
        const { data, error } = await supabase
          .from('task_series')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false });
        if (!error && Array.isArray(data)) {
          writeCachedTaskSeries(user.id, data);
          return { series: data, userId: user.id, cloudSynced: true };
        }
        return { series: readCachedTaskSeries(user.id), userId: user.id, cloudSynced: false };
      }
    } catch (err) {
      console.warn('task_series load fallback:', err?.message || err);
      if (authedUserId) {
        return { series: readCachedTaskSeries(authedUserId), userId: authedUserId, cloudSynced: false };
      }
    }
  }

  return {
    series: [],
    userId: null,
    cloudSynced: false,
  };
}

/**
 * Persists a recurring or sequential task series + generates child task rows
 * through the unified `storage.addTasks` path.
 */
export async function createTaskSeriesWithTasks(seriesInput, taskRows) {
  if (!Array.isArray(taskRows) || taskRows.length === 0) {
    throw new Error('At least one task occurrence or milestone is required.');
  }

  const userId = await storage.getTaskWriteUser();
  const seriesId = seriesInput.id || generateUuid();
  const dates = taskRows.map((t) => t.date).filter(Boolean).sort();
  const nowIso = new Date().toISOString();

  const seriesRecord = {
    id: seriesId,
    ...(userId ? { user_id: userId } : {}),
    name: String(seriesInput.name || '').trim(),
    description: String(seriesInput.description || '').trim(),
    series_type: seriesInput.series_type === 'sequence' ? 'sequence' : 'recurring',
    start_date: seriesInput.start_date || dates[0],
    end_date: seriesInput.end_date || dates[dates.length - 1] || null,
    scheduling_config: seriesInput.scheduling_config || {},
    timezone:
      seriesInput.timezone ||
      (typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        : 'UTC'),
    archived_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let savedSeries = seriesRecord;
  if (supabase && userId) {
    const { data, error } = await supabase
      .from('task_series')
      .insert([seriesRecord])
      .select('*')
      .single();
    if (error) {
      throw new Error(`Failed to save task series: ${error.message}`);
    }
    if (data) savedSeries = data;
  }

  const preparedTasks = taskRows.map((row, idx) => ({
    ...row,
    id: row.id || generateUuid(),
    series_id: savedSeries.id,
    sequence_order: row.sequence_order ?? idx + 1,
    occurrence_key:
      row.occurrence_key || `${savedSeries.id}::${row.date || idx}::${idx + 1}`,
    original_scheduled_at:
      row.original_scheduled_at || `${row.date}T${row.time || '10:00'}`,
    sync_to_google: Boolean(row.sync_to_google),
    tag: normalizeTag(row.tag),
  }));

  try {
    const savedTasks = await storage.addTasks(preparedTasks);
    const syncedSaved = (savedTasks || []).filter((t) => t?.sync_to_google);
    if (syncedSaved.length > 0) {
      import('./googleCalendar.js')
        .then(({ googleCalendar }) => googleCalendar.pushTaskChangesBulk(syncedSaved))
        .catch(() => {});
    }
    const cacheKeyId = userId || 'anon';
    const existingSeries = readCachedTaskSeries(cacheKeyId).filter((s) => s.id !== savedSeries.id);
    writeCachedTaskSeries(cacheKeyId, [savedSeries, ...existingSeries]);
    return { series: savedSeries, tasks: savedTasks };
  } catch (err) {
    // Compensate series header if task insert fails on DB
    if (supabase && userId) {
      try {
        await supabase.from('task_series').delete().eq('id', savedSeries.id).eq('user_id', userId);
      } catch {}
    }
    throw err;
  }
}

/**
 * Atomic confirmation helper for Phase 5 Learning Plans.
 * Uses transactional `create_sarvam_learning_plan` RPC when present, with safe
 * duplicate guard + compensating fallback when RPC migration is not yet applied.
 */
export async function createLearningPlanAtomically({ actionId, seriesInput, taskRows }) {
  if (!Array.isArray(taskRows) || taskRows.length === 0) {
    throw new Error('Select at least one learning session before confirming.');
  }

  const userId = await storage.getTaskWriteUser();
  const seriesId = seriesInput.id || generateUuid();
  const dates = taskRows.map((t) => t.date).filter(Boolean).sort();
  const nowIso = new Date().toISOString();

  const preparedSeries = {
    id: seriesId,
    ...(userId ? { user_id: userId } : {}),
    name: String(seriesInput.name || 'Learning Plan').trim(),
    description: String(seriesInput.description || '').trim(),
    series_type: 'sequence',
    start_date: seriesInput.start_date || dates[0],
    end_date: seriesInput.end_date || dates[dates.length - 1] || null,
    scheduling_config: seriesInput.scheduling_config || {},
    timezone: seriesInput.timezone || 'Asia/Kolkata',
    archived_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const preparedTasks = taskRows.map((row, idx) => ({
    ...row,
    id: row.id || generateUuid(),
    series_id: seriesId,
    sequence_order: row.sequence_order ?? idx + 1,
    occurrence_key: row.occurrence_key || `${seriesId}::learn::${idx + 1}`,
    original_scheduled_at: row.original_scheduled_at || `${row.date}T${row.time || '19:00'}`,
    tag: normalizeTag(row.tag || '#LEARN'),
  }));

  if (supabase && userId && actionId) {
    try {
      const { data, error } = await supabase.rpc('create_sarvam_learning_plan', {
        p_action_id: actionId,
        p_series: preparedSeries,
        p_tasks: preparedTasks,
      });

      if (!error && data?.series_id) {
        // Hydrate client caches immediately after verified atomic RPC commit
        const refreshedTasks = await storage.fetchFromSupabase(userId);
        const cacheKeyId = userId || 'anon';
        const existingSeries = readCachedTaskSeries(cacheKeyId).filter((s) => s.id !== seriesId);
        writeCachedTaskSeries(cacheKeyId, [preparedSeries, ...existingSeries]);
        return {
          series: preparedSeries,
          tasks: Array.isArray(refreshedTasks)
            ? refreshedTasks.filter((t) => t.series_id === seriesId)
            : preparedTasks,
          atomicRpc: true,
        };
      }

      if (error && (error.code === '23505' || /duplicate/i.test(error.message || ''))) {
        throw new Error('This learning plan was already scheduled previously.');
      }

      // If migration RPC hasn't been deployed yet (PGRST202 / function does not exist), fall back safely
      if (error && !/PGRST202|does not exist|could not find the function/i.test(error.message || error.code || '')) {
        throw new Error(`Atomic plan confirmation failed: ${error.message}`);
      }
    } catch (rpcErr) {
      if (/already scheduled/i.test(rpcErr?.message || '')) throw rpcErr;
      if (!/PGRST202|does not exist|could not find/i.test(rpcErr?.message || '')) {
        throw rpcErr;
      }
    }
  }

  const res = await createTaskSeriesWithTasks(preparedSeries, preparedTasks);
  return { ...res, atomicRpc: false };
}

export async function updateTaskSeriesMetadata(seriesId, updates) {
  const userId = await storage.getTaskWriteUser();
  const patch = {
    ...updates,
    updated_at: new Date().toISOString(),
  };

  let saved = null;
  if (supabase && userId) {
    const { data, error } = await supabase
      .from('task_series')
      .update(patch)
      .eq('id', seriesId)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error) throw new Error(`Plan update failed: ${error.message}`);
    saved = data;
  }

  const cacheKeyId = userId || 'anon';
  const current = readCachedTaskSeries(cacheKeyId);
  const updated = current.map((s) => (s.id === seriesId ? saved || { ...s, ...patch } : s));
  writeCachedTaskSeries(cacheKeyId, updated);
  return updated.find((s) => s.id === seriesId);
}

export async function applySeriesScopedEdit(
  baseTask,
  updates,
  scope = 'single', // 'single' | 'this_and_future' | 'all_unfinished'
  allTasks = []
) {
  if (!baseTask?.series_id || scope === 'single') {
    const saved = await storage.updateTask(baseTask.id, updates);
    return [saved];
  }

  const seriesTasks = allTasks.filter((t) => t.series_id === baseTask.series_id);
  const baseSeq = baseTask.sequence_order ?? 0;
  const targetTasks = seriesTasks.filter((t) => {
    if (scope === 'all_unfinished') return !t.completed;
    if (scope === 'this_and_future') {
      if (t.completed) return false;
      const tSeq = t.sequence_order ?? 0;
      return tSeq >= baseSeq && (t.date || '') >= (baseTask.date || '');
    }
    return t.id === baseTask.id;
  });

  // For multi-occurrence edits, propagate common attributes (never overwrite individual dates unless single)
  const batchPatch = {
    title: updates.title,
    time: updates.time,
    priority: updates.priority,
    tag: updates.tag,
    notes: updates.notes,
    reminder: updates.reminder,
    ...('sync_to_google' in updates ? { sync_to_google: Boolean(updates.sync_to_google) } : {}),
  };

  const results = [];
  for (const t of targetTasks) {
    const perTaskPatch =
      t.id === baseTask.id && updates.date ? { ...batchPatch, date: updates.date } : batchPatch;
    results.push(await storage.updateTask(t.id, perTaskPatch));
  }

  const syncedUpdates = results.filter((t) => t?.sync_to_google);
  const unsyncedDeletes = results.filter((t, i) => !t?.sync_to_google && targetTasks[i]?.sync_to_google);
  if (syncedUpdates.length > 0 || unsyncedDeletes.length > 0) {
    import('./googleCalendar.js')
      .then(({ googleCalendar }) => {
        if (syncedUpdates.length > 0) {
          googleCalendar.pushTaskChangesBulk(syncedUpdates).catch(() => {});
        }
        if (unsyncedDeletes.length > 0) {
          googleCalendar.deleteTasksFromGoogle(unsyncedDeletes).catch(() => {});
        }
      })
      .catch(() => {});
  }
  return results;
}

export async function applySmartRescheduleChanges(changes = [], allTasks = []) {
  if (!Array.isArray(changes) || changes.length === 0) return [];
  const taskMap = new Map(allTasks.map((t) => [t.id, t]));
  const updatedRows = [];
  const nowIso = new Date().toISOString();

  for (const ch of changes) {
    const existing = taskMap.get(ch.id);
    if (!existing || existing.completed) continue;
    const prevHistory = Array.isArray(existing.scheduling_history)
      ? existing.scheduling_history
      : [];
    const nextHistory = [
      ...prevHistory,
      { from: existing.date, to: ch.toDate, changedAt: nowIso },
    ];
    const row = await storage.updateTask(existing.id, {
      date: ch.toDate,
      ...(ch.time ? { time: ch.time } : {}),
      original_scheduled_at:
        existing.original_scheduled_at || `${existing.date}T${existing.time || '10:00'}`,
      scheduling_history: nextHistory,
    });
    updatedRows.push(row);
  }
  const syncedRescheduled = updatedRows.filter((t) => t?.sync_to_google);
  if (syncedRescheduled.length > 0) {
    import('./googleCalendar.js')
      .then(({ googleCalendar }) => googleCalendar.pushTaskChangesBulk(syncedRescheduled))
      .catch(() => {});
  }
  return updatedRows;
}

export async function addMilestoneToPlan(plan, milestoneInput, existingPlanTasks = []) {
  const maxOrder = existingPlanTasks.reduce(
    (max, t) => (typeof t.sequence_order === 'number' ? Math.max(max, t.sequence_order) : max),
    0
  );
  const nextOrder = maxOrder + 1;
  const dateStr = milestoneInput.date || plan.end_date || plan.start_date;
  const timeStr =
    milestoneInput.time || plan.scheduling_config?.defaultTime || '18:00';

  const saved = await storage.addTasks([
    {
      series_id: plan.id,
      sequence_order: nextOrder,
      occurrence_key: `${plan.id}::seq::${nextOrder}::${Date.now()}`,
      title: milestoneInput.title,
      date: dateStr,
      time: timeStr,
      priority: milestoneInput.priority || plan.scheduling_config?.priority || 'MEDIUM',
      tag: milestoneInput.tag || plan.scheduling_config?.tag || 'PLAN',
      notes: milestoneInput.notes || '',
      reminder: milestoneInput.reminder || plan.scheduling_config?.reminder || '15m',
      original_scheduled_at: `${dateStr}T${timeStr}`,
    },
  ]);

  if (dateStr && (!plan.end_date || dateStr > plan.end_date)) {
    await updateTaskSeriesMetadata(plan.id, { end_date: dateStr }).catch(() => {});
  }
  return saved[0];
}

export async function deleteTaskSeriesAndTasks(seriesId, allTasks = [], { deleteTasks = true } = {}) {
  const userId = await storage.getTaskWriteUser();
  const childTasks = allTasks.filter((t) => t.series_id === seriesId);
  const childIds = childTasks.map((t) => t.id);
  const syncedChildren = childTasks.filter((t) => t.sync_to_google);

  if (deleteTasks) {
    let googleCalendarMod = null;
    if (syncedChildren.length > 0) {
      try {
        const mod = await import('./googleCalendar.js');
        googleCalendarMod = mod.googleCalendar;
        await googleCalendarMod.queuePreDelete(syncedChildren.map((t) => t.id));
      } catch {}
    }
    for (const id of childIds) {
      await storage.deleteTask(id);
    }
    if (syncedChildren.length > 0 && googleCalendarMod) {
      googleCalendarMod.deleteTasksFromGoogle(syncedChildren).catch(() => {});
    }
  } else {
    for (const id of childIds) {
      await storage.updateTask(id, { series_id: null });
    }
  }

  if (supabase && userId) {
    const { error } = await supabase
      .from('task_series')
      .delete()
      .eq('id', seriesId)
      .eq('user_id', userId);
    if (error) throw new Error(`Failed to delete task plan: ${error.message}`);
  }

  const cacheKeyId = userId || 'anon';
  const remaining = readCachedTaskSeries(cacheKeyId).filter((s) => s.id !== seriesId);
  writeCachedTaskSeries(cacheKeyId, remaining);
  return true;
}
