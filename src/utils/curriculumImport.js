import { supabase } from './storage.js';
import {
  parseCsv,
  isTaskCsv,
  parseCsvBoolean,
  parseCsvInt,
  normalizeNullableCsvString,
  parseSyllabusCsvRecords,
} from './csv.js';
import { isModuleNotesCsv } from './fileClassification.js';

/**
 * Parameterized RFC-4180 CSV importer targeting a Supabase curriculum table
 * (`syllabus` or `classroom`). Rejects on Supabase errors without silent fallback.
 */
export async function importCurriculumCsvText(
  text,
  {
    tableName = 'syllabus',
    localStorageKey = tableName === 'classroom' ? 'retrocal_classroom_v1' : 'retrocal_syllabus_v1',
    eventName = tableName === 'classroom' ? 'retrocal_classroom_updated' : 'retrocal_syllabus_updated',
    startingOrder = 1,
  } = {}
) {
  if (!text || typeof text !== 'string') {
    return { ok: false, error: 'CSV file is empty.' };
  }

  const parsedRows = parseCsv(text);
  if (parsedRows.length === 0) {
    return { ok: false, error: 'CSV file is empty.' };
  }

  if (isTaskCsv(parsedRows)) {
    return {
      ok: false,
      error: 'This is a task CSV. Use File → Import Tasks CSV to keep tasks out of Syllabus and Classroom.',
      recommendation: { target: 'tasks_csv', label: 'Switch to Import Tasks CSV' },
    };
  }

  if (isModuleNotesCsv(parsedRows)) {
    return {
      ok: false,
      error: 'This is a Module Notes CSV (`subject, module_name, notes_url`). Use Syllabus → Import Notes CSV instead.',
      recommendation: { target: 'module_notes_csv', label: 'Switch to Import Notes CSV' },
    };
  }

  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured. Cannot sync CSV rows to cloud.' };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) {
    return { ok: false, error: `Authentication error: ${userError.message}` };
  }
  if (!user?.id) {
    return {
      ok: false,
      error: `Sign in first before importing a ${tableName} CSV to Supabase cloud sync.`,
    };
  }

  const parsedRecords = parseSyllabusCsvRecords(text, {
    userId: user.id,
    startingOrder,
  });

  if (parsedRecords.length === 0) {
    return {
      ok: false,
      error: 'No valid rows parsed from CSV. Expected: Subject, Module, Topic.',
    };
  }

  const rows = parsedRecords.map((row) => ({
    ...row,
    user_id: user.id,
    sort_order: parseCsvInt(row.sort_order, 1),
    is_learned: Boolean(row.is_learned ?? parseCsvBoolean(row.is_learned)),
    is_revised: Boolean(row.is_revised ?? parseCsvBoolean(row.is_revised)),
    scheduled_date: normalizeNullableCsvString(row.scheduled_date),
    video_id: normalizeNullableCsvString(row.video_id),
  }));

  const { data: insertedRows, error: insertError } = await supabase
    .from(tableName)
    .insert(rows)
    .select();

  if (insertError) {
    console.error(`Supabase ${tableName} import error:`, insertError);
    return {
      ok: false,
      error: `Supabase ${tableName} insert failed: ${insertError.message}`,
    };
  }

  const { data: syncedRows, error: fetchError } = await supabase
    .from(tableName)
    .select('*')
    .eq('user_id', user.id)
    .order('sort_order', { ascending: true });

  const appliedRows =
    !fetchError && Array.isArray(syncedRows)
      ? syncedRows
      : Array.isArray(insertedRows) && insertedRows.length > 0
        ? insertedRows
        : rows;

  try {
    if (localStorageKey && typeof localStorage !== 'undefined') {
      localStorage.setItem(localStorageKey, JSON.stringify(appliedRows));
    }
    if (eventName && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(eventName, { detail: appliedRows }));
    }
  } catch (err) {
    console.warn(`${tableName} local cache update warning:`, err);
  }

  const subjectCount = new Set(rows.map((r) => r.subject)).size;
  return {
    ok: true,
    user,
    insertedCount: rows.length,
    subjectCount,
    rows: appliedRows,
    syncedFromCloud: !fetchError && Array.isArray(syncedRows),
  };
}

/**
 * Reads a browser File object and imports it into the given curriculum table (`syllabus` or `classroom`).
 */
export function importCurriculumCsvFile(file, options = {}) {
  if (!file) return;
  const { onSuccess, onError, ...rest } = options;

  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const result = await importCurriculumCsvText(event.target?.result, rest);
      if (!result.ok) {
        onError?.(result.error);
        return;
      }
      onSuccess?.(result);
    } catch (err) {
      console.error('CSV Import error:', err);
      onError?.(err?.message || `Error importing ${rest.tableName || 'syllabus'} CSV to Supabase.`);
    }
  };
  reader.readAsText(file);
}
