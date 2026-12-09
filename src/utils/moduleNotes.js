import { parseCsv } from './csv.js';
import { supabase } from './storage.js';

export const MODULE_NOTES_STORAGE_KEY = 'retrocal_module_notes_v1';
export const MODULE_NOTES_UPDATED_EVENT = 'retrocal_module_notes_updated';

export const SAMPLE_MODULE_NOTES_CSV = [
  'subject,module_name,notes_url',
  'COMPUTER ARCHITECTURE,"Module 1: Processor Datapath & Control",https://drive.google.com/file/d/1exampleDatapathNotes/view',
  'COMPUTER ARCHITECTURE,"Module 2: Pipelining & Hazards",https://drive.google.com/file/d/1examplePipeliningNotes/view',
  'OPERATING SYSTEMS,"Module 1: Process Synchronization",https://drive.google.com/file/d/1exampleSyncNotes/view',
  'DATABASE SYSTEMS,"Module 1: Indexing & B+ Trees",https://drive.google.com/file/d/1exampleBPlusTreeNotes/view',
].join('\n');

function normalizeToken(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function validateNotesUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Notes URL is required.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'Notes URL must use HTTPS (https://...).' };
    }
    if (!parsed.hostname) {
      return { valid: false, error: 'Notes URL is missing a valid hostname.' };
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, error: 'Invalid Notes URL format. Expected https://...' };
  }
}

export function findNoteForModule(notesList, subject, moduleName) {
  if (!Array.isArray(notesList) || !subject || !moduleName) return null;
  const targetSubj = normalizeToken(subject);
  const targetMod = normalizeToken(moduleName);
  const match = notesList.find(
    (n) => normalizeToken(n?.subject) === targetSubj && normalizeToken(n?.module_name) === targetMod
  );
  if (!match?.notes_url) return null;
  const checked = validateNotesUrl(match.notes_url);
  return checked.valid ? { ...match, notes_url: checked.url } : null;
}

export function emitModuleNotesUpdated(notesList) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MODULE_NOTES_STORAGE_KEY, JSON.stringify(notesList));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MODULE_NOTES_UPDATED_EVENT, { detail: notesList }));
    }
  } catch (err) {
    console.warn('Module notes cache sync warning:', err);
  }
}

export function clearLocalModuleNotesCache() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(MODULE_NOTES_STORAGE_KEY);
    }
  } catch {}
}

export function readLocalModuleNotesCache() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const saved = localStorage.getItem(MODULE_NOTES_STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Resolves parsed `subject,module_name,notes_url` CSV rows against known curriculum modules.
 * Reports invalid URLs, unmatched subjects/modules, and ambiguous partial matches.
 */
export function parseAndMatchNotesCsv(text, curriculumItems = []) {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    return { matchedRows: [], errors: ['CSV file is empty.'] };
  }

  const normalizeHeader = (c) =>
    String(c ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');

  const firstHeaders = rows[0].map(normalizeHeader);
  const subjTokens = new Set(['subject', 'subjects', 'course', 'course_name', 'subject_name']);
  const modTokens = new Set(['module_name', 'module', 'modules', 'unit', 'chapter']);
  const urlTokens = new Set(['notes_url', 'url', 'notes', 'pdf_url', 'link', 'drive_url']);

  const hasHeader = firstHeaders.some(
    (h) => subjTokens.has(h) || modTokens.has(h) || urlTokens.has(h)
  );

  let subjIdx = 0;
  let modIdx = 1;
  let urlIdx = 2;
  if (hasHeader) {
    const sIdx = firstHeaders.findIndex((h) => subjTokens.has(h));
    const mIdx = firstHeaders.findIndex((h) => modTokens.has(h));
    const uIdx = firstHeaders.findIndex((h) => urlTokens.has(h));
    if (sIdx !== -1) subjIdx = sIdx;
    if (mIdx !== -1) modIdx = mIdx;
    if (uIdx !== -1) urlIdx = uIdx;
  }

  // Build canonical module catalog from syllabus (+ optional classroom) items
  const catalogBySubject = new Map();
  for (const item of curriculumItems || []) {
    const rawSubj = String(item?.subject ?? '').trim();
    const rawMod = String(item?.module_name ?? '').trim();
    if (!rawSubj || !rawMod) continue;
    const subjKey = normalizeToken(rawSubj);
    if (!catalogBySubject.has(subjKey)) {
      catalogBySubject.set(subjKey, {
        canonicalSubject: rawSubj.toUpperCase(),
        modules: new Map(),
      });
    }
    const entry = catalogBySubject.get(subjKey);
    const modKey = normalizeToken(rawMod);
    if (!entry.modules.has(modKey)) {
      entry.modules.set(modKey, rawMod);
    }
  }

  const errors = [];
  const dedupedByTarget = new Map();
  const startRow = hasHeader ? 1 : 0;

  for (let i = startRow; i < rows.length; i++) {
    const cols = rows[i];
    const lineNum = i + 1;
    const rawSubj = String(cols[subjIdx] ?? '').trim();
    const rawMod = String(cols[modIdx] ?? '').trim();
    const rawUrl = String(cols[urlIdx] ?? '').trim();

    if (!rawSubj && !rawMod && !rawUrl) continue;

    if (!rawSubj || !rawMod) {
      errors.push(`Row ${lineNum}: Missing subject or module_name.`);
      continue;
    }

    const urlCheck = validateNotesUrl(rawUrl);
    if (!urlCheck.valid) {
      errors.push(`Row ${lineNum} (${rawSubj} / ${rawMod}): ${urlCheck.error}`);
      continue;
    }

    const subjEntry = catalogBySubject.get(normalizeToken(rawSubj));
    if (!subjEntry) {
      errors.push(`Row ${lineNum}: Subject "${rawSubj}" not found in current syllabus.`);
      continue;
    }

    const modNorm = normalizeToken(rawMod);
    let canonicalMod = subjEntry.modules.get(modNorm);

    if (!canonicalMod) {
      const partialMatches = [];
      for (const [k, label] of subjEntry.modules.entries()) {
        if (k.includes(modNorm) || modNorm.includes(k)) {
          partialMatches.push(label);
        }
      }
      if (partialMatches.length === 1) {
        canonicalMod = partialMatches[0];
      } else if (partialMatches.length > 1) {
        errors.push(
          `Row ${lineNum}: Module "${rawMod}" in ${subjEntry.canonicalSubject} is ambiguous (matches: ${partialMatches.join(', ')}).`
        );
        continue;
      } else {
        errors.push(
          `Row ${lineNum}: Module "${rawMod}" not found under ${subjEntry.canonicalSubject}.`
        );
        continue;
      }
    }

    const dedupeKey = `${subjEntry.canonicalSubject}::${canonicalMod}`;
    dedupedByTarget.set(dedupeKey, {
      subject: subjEntry.canonicalSubject,
      module_name: canonicalMod,
      notes_url: urlCheck.url,
    });
  }

  return {
    matchedRows: Array.from(dedupedByTarget.values()),
    errors,
  };
}

async function requireAuthenticatedUser() {
  if (!supabase) {
    return { error: 'Supabase is not configured. Sign in to sync module notes.' };
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error) {
    return { error: `Authentication error: ${error.message}` };
  }
  if (!user?.id) {
    return { error: 'Sign in first before saving module notes to Supabase.' };
  }
  return { user };
}

export async function fetchModuleNotesFromSupabase() {
  if (!supabase) {
    return { ok: true, notes: readLocalModuleNotesCache(), fromCloud: false };
  }
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError && userError.name !== 'AuthSessionMissingError') {
    return { ok: false, error: userError.message, notes: [] };
  }
  if (!user?.id) {
    return { ok: true, notes: readLocalModuleNotesCache(), fromCloud: false };
  }

  const { data, error } = await supabase
    .from('module_notes')
    .select('*')
    .eq('user_id', user.id)
    .order('subject', { ascending: true });

  if (error) {
    return { ok: false, error: error.message, notes: [] };
  }

  const rows = Array.isArray(data) ? data : [];
  emitModuleNotesUpdated(rows);
  return { ok: true, notes: rows, fromCloud: true, userId: user.id };
}

export async function upsertModuleNoteInSupabase({ subject, module_name, notes_url }) {
  const urlCheck = validateNotesUrl(notes_url);
  if (!urlCheck.valid) {
    return { ok: false, error: urlCheck.error };
  }

  const auth = await requireAuthenticatedUser();
  if (auth.error) {
    return { ok: false, error: auth.error };
  }

  const payload = {
    user_id: auth.user.id,
    subject: String(subject).trim().toUpperCase(),
    module_name: String(module_name).trim(),
    notes_url: urlCheck.url,
  };

  const { data, error } = await supabase
    .from('module_notes')
    .upsert([payload], { onConflict: 'user_id,subject,module_name' })
    .select();

  if (error) {
    return { ok: false, error: `Failed to save module note: ${error.message}` };
  }
  if (!Array.isArray(data) || data.length === 0) {
    return { ok: false, error: 'Database did not confirm saving the module note.' };
  }

  const refreshed = await fetchModuleNotesFromSupabase();
  return {
    ok: true,
    note: data[0],
    notes: refreshed.ok ? refreshed.notes : data,
  };
}

export async function deleteModuleNoteInSupabase({ subject, module_name }) {
  const auth = await requireAuthenticatedUser();
  if (auth.error) {
    return { ok: false, error: auth.error };
  }

  const normalizedSubject = String(subject).trim().toUpperCase();
  const normalizedModule = String(module_name).trim();

  const { error } = await supabase
    .from('module_notes')
    .delete()
    .eq('user_id', auth.user.id)
    .eq('subject', normalizedSubject)
    .eq('module_name', normalizedModule);

  if (error) {
    return { ok: false, error: `Failed to remove module note: ${error.message}` };
  }

  const refreshed = await fetchModuleNotesFromSupabase();
  return {
    ok: true,
    notes: refreshed.ok ? refreshed.notes : [],
  };
}

export async function importModuleNotesCsvText(text, curriculumItems = []) {
  const { matchedRows, errors } = parseAndMatchNotesCsv(text, curriculumItems);
  if (matchedRows.length === 0) {
    return {
      ok: false,
      error: errors.length > 0 ? errors.join(' ') : 'No valid module notes rows found in CSV.',
      errors,
    };
  }

  const auth = await requireAuthenticatedUser();
  if (auth.error) {
    return { ok: false, error: auth.error, errors };
  }

  const upsertPayload = matchedRows.map((row) => ({
    user_id: auth.user.id,
    subject: row.subject,
    module_name: row.module_name,
    notes_url: row.notes_url,
  }));

  const { data, error } = await supabase
    .from('module_notes')
    .upsert(upsertPayload, { onConflict: 'user_id,subject,module_name' })
    .select();

  if (error) {
    return {
      ok: false,
      error: `Supabase module_notes upsert failed: ${error.message}`,
      errors,
    };
  }
  if (!Array.isArray(data) || data.length === 0) {
    return {
      ok: false,
      error: 'Database did not confirm any saved module notes rows.',
      errors,
    };
  }

  const refreshed = await fetchModuleNotesFromSupabase();
  return {
    ok: true,
    upsertedCount: data.length,
    notes: refreshed.ok ? refreshed.notes : data,
    warnings: errors,
  };
}
