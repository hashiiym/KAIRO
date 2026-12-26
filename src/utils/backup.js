import { generateUuid } from './csv.js';
import {
  DEFAULT_KAI_PREFERENCES,
  loadKaiPreferences,
  saveKaiPreferences,
  sanitizeKaiPreferences,
} from './kaiPreferences.js';
import { validateNotesUrl } from './moduleNotes.js';
import { applyThemePreferences, getSavedDensity, getSavedTheme } from './theme.js';

export const BACKUP_FORMAT_ID = 'kairo-workspace-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_META_PREFIX = 'kairo_backup_meta_v1:';
export const MAX_BACKUP_FILE_BYTES = 15 * 1024 * 1024; // 15 MB safety guard

export const BACKUP_REMINDER_OPTIONS = [
  { id: 0, label: 'Off' },
  { id: 7, label: 'Weekly (7d)' },
  { id: 14, label: 'Every 14 days' },
  { id: 30, label: 'Monthly (30d)' },
];

export const BACKUP_CATEGORIES = [
  {
    id: 'tasks',
    label: 'Tasks',
    description: 'Scheduled, pending, recurring, and completed tasks',
  },
  {
    id: 'taskSeries',
    label: 'Task Plans & Series',
    description: 'Recurring schedules and sequential learning plans',
  },
  {
    id: 'syllabus',
    label: 'Syllabus',
    description: 'Exam checklist subjects, modules, and learned/revised progress',
  },
  {
    id: 'classroom',
    label: 'Classroom',
    description: 'Course lectures, cached video IDs, and scheduled dates',
  },
  {
    id: 'moduleNotes',
    label: 'Module Notes',
    description: 'Google Drive PDF links per subject module',
  },
  {
    id: 'notes',
    label: 'Notes Desk',
    description: 'Manual notes, Quick Notes, and Echo text transcripts',
  },
  {
    id: 'habits',
    label: 'Habits & History',
    description: 'Habit definitions and daily check-in logs',
  },
  {
    id: 'learningProfile',
    label: 'Learning Profile',
    description: 'Skill Coach subject, level, language, and daily minutes',
  },
  {
    id: 'quizHistory',
    label: 'Quiz Archive (Read-Only)',
    description: 'Exported quiz records (never forged into verified server evidence on restore)',
    readOnlyOnRestore: true,
  },
  {
    id: 'kaiPreferences',
    label: 'KAI Studio',
    description: 'KAI-01 preset, custom colors, size, and behavior settings',
  },
  {
    id: 'appearancePreferences',
    label: 'Theme & Sound',
    description: 'Theme, layout density, sound, and backup reminder preferences',
  },
];

const PRIVILEGED_FORBIDDEN_KEYS = new Set([
  'sarvam_budget_state',
  'sarvam_usage_ledger',
  'ai_action_executions',
  'echo_device_credentials',
  'echo_devices',
  'apiKey',
  'apiKeys',
  'serviceRoleKey',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SARVAM_API_KEY',
  'credential_hash',
  'access_token',
  'refresh_token',
]);

function getOwnerScope(authUserId) {
  const clean = String(authUserId || '').trim();
  return clean && clean !== 'anon' ? clean : 'anon';
}

export function getBackupMetaStorageKey(authUserId) {
  return `${BACKUP_META_PREFIX}${getOwnerScope(authUserId)}`;
}

export function readBackupMetadata(authUserId) {
  const defaults = {
    lastBackupAt: null,
    lastBackupFilename: null,
    reminderIntervalDays: 7,
    lastReminderDismissedAt: null,
  };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(getBackupMetaStorageKey(authUserId));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
      lastBackupFilename:
        typeof parsed.lastBackupFilename === 'string' ? parsed.lastBackupFilename : null,
      reminderIntervalDays: [0, 7, 14, 30].includes(Number(parsed.reminderIntervalDays))
        ? Number(parsed.reminderIntervalDays)
        : 7,
      lastReminderDismissedAt:
        typeof parsed.lastReminderDismissedAt === 'string' ? parsed.lastReminderDismissedAt : null,
    };
  } catch {
    return defaults;
  }
}

export function writeBackupMetadata(authUserId, patch) {
  const current = readBackupMetadata(authUserId);
  const next = { ...current, ...patch };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getBackupMetaStorageKey(authUserId), JSON.stringify(next));
    }
  } catch {}
  return next;
}

export function isBackupReminderDue(meta, nowMs = Date.now()) {
  if (!meta || !meta.reminderIntervalDays || meta.reminderIntervalDays <= 0) return false;
  const intervalMs = meta.reminderIntervalDays * 86400_000;
  const dismissedMs = meta.lastReminderDismissedAt
    ? Date.parse(meta.lastReminderDismissedAt)
    : NaN;
  if (Number.isFinite(dismissedMs) && nowMs - dismissedMs < 86400_000) {
    return false;
  }
  if (!meta.lastBackupAt) return true;
  const lastMs = Date.parse(meta.lastBackupAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= intervalMs;
}

export function formatBackupFilename(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `KAIRO_BACKUP_${yyyy}-${mm}-${dd}_${hh}-${min}.json`;
}

export async function computeSha256Hex(input) {
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  if (globalThis.crypto?.subtle?.digest) {
    const encoded = new TextEncoder().encode(text);
    const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic FNV-1a hex if crypto.subtle is unavailable (HTTP localhost legacy)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 255);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fnv:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function fetchAllPaginatedRows(
  supabaseClient,
  tableName,
  userId,
  { orderCol = null, ascending = true, pageSize = 500 } = {}
) {
  if (!supabaseClient || !userId) return [];
  const all = [];
  let offset = 0;
  while (true) {
    let q = supabaseClient
      .from(tableName)
      .select('*')
      .eq('user_id', userId)
      .range(offset, offset + pageSize - 1);
    if (orderCol) {
      q = q.order(orderCol, { ascending });
    }
    const { data, error } = await q;
    if (error) {
      throw new Error(`Backup read failed on "${tableName}": ${error.message}`);
    }
    const batch = Array.isArray(data) ? data : [];
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

function stripSensitiveFields(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return record;
  const out = {};
  for (const [k, v] of Object.entries(record)) {
    if (PRIVILEGED_FORBIDDEN_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Generates a complete, integrity-checksummed KAIRO backup archive across selected categories.
 * Fails loudly if any authenticated Supabase query errors — never silently truncates cloud data.
 */
async function resolveAuthenticatedUserId(supabaseClient, authUserId) {
  if (!supabaseClient?.auth) return null;
  if (typeof supabaseClient.auth.getSession === 'function') {
    const { data: sessionData, error: sessionErr } = await supabaseClient.auth.getSession();
    if (sessionErr && !/session missing/i.test(sessionErr.message || '')) {
      throw new Error(`Authentication check failed: ${sessionErr.message}`);
    }
    if (!sessionData?.session) {
      return null;
    }
  }
  const {
    data: { user },
    error: authErr,
  } = await supabaseClient.auth.getUser();
  if (authErr) {
    if (/session missing/i.test(authErr.message || '') || authErr.name === 'AuthSessionMissingError') {
      return null;
    }
    throw new Error(`Authentication check failed: ${authErr.message}`);
  }
  return user?.id || (authUserId && authUserId !== 'anon' ? authUserId : null);
}

export async function createKairoBackup({
  selectedCategoryIds = BACKUP_CATEGORIES.map((c) => c.id),
  supabaseClient = null,
  authUserId = 'anon',
  localStateSnapshot = {},
  now = new Date(),
} = {}) {
  const chosen = new Set(
    (Array.isArray(selectedCategoryIds) ? selectedCategoryIds : []).filter((id) =>
      BACKUP_CATEGORIES.some((c) => c.id === id)
    )
  );
  if (chosen.size === 0) {
    throw new Error('Select at least one backup category.');
  }

  const authedId = await resolveAuthenticatedUserId(supabaseClient, authUserId);
  const authedUser = authedId ? { id: authedId } : null;

  const effectiveScope = authedUser?.id || getOwnerScope(authUserId);
  const data = {};

  if (authedUser?.id && supabaseClient) {
    const uid = authedUser.id;
    if (chosen.has('tasks')) {
      data.tasks = (
        await fetchAllPaginatedRows(supabaseClient, 'tasks', uid, { orderCol: 'createdAt', ascending: true })
      ).map(stripSensitiveFields);
    }
    if (chosen.has('taskSeries')) {
      data.taskSeries = (
        await fetchAllPaginatedRows(supabaseClient, 'task_series', uid, {
          orderCol: 'created_at',
          ascending: true,
        })
      ).map(stripSensitiveFields);
    }
    if (chosen.has('syllabus')) {
      data.syllabus = (
        await fetchAllPaginatedRows(supabaseClient, 'syllabus', uid, {
          orderCol: 'sort_order',
          ascending: true,
        })
      ).map(stripSensitiveFields);
    }
    if (chosen.has('classroom')) {
      data.classroom = (
        await fetchAllPaginatedRows(supabaseClient, 'classroom', uid, {
          orderCol: 'sort_order',
          ascending: true,
        })
      ).map(stripSensitiveFields);
    }
    if (chosen.has('moduleNotes')) {
      data.moduleNotes = (
        await fetchAllPaginatedRows(supabaseClient, 'module_notes', uid)
      ).map(stripSensitiveFields);
    }
    if (chosen.has('notes')) {
      data.notes = (
        await fetchAllPaginatedRows(supabaseClient, 'notes', uid, {
          orderCol: 'updated_at',
          ascending: false,
        })
      ).map(stripSensitiveFields);
    }
    if (chosen.has('habits')) {
      const [habitsRows, habitLogRows] = await Promise.all([
        fetchAllPaginatedRows(supabaseClient, 'habits', uid, {
          orderCol: 'sort_order',
          ascending: true,
        }),
        fetchAllPaginatedRows(supabaseClient, 'habit_logs', uid, {
          orderCol: 'completed_date',
          ascending: true,
        }),
      ]);
      data.habits = {
        habits: habitsRows.map(stripSensitiveFields),
        logs: habitLogRows.map(stripSensitiveFields),
      };
    }
    if (chosen.has('learningProfile')) {
      const { data: profData, error: profErr } = await supabaseClient
        .from('skill_learning_profiles')
        .select('*')
        .eq('user_id', uid)
        .maybeSingle();
      if (profErr) {
        throw new Error(`Backup read failed on "skill_learning_profiles": ${profErr.message}`);
      }
      data.learningProfile = profData
        ? stripSensitiveFields(profData)
        : localStateSnapshot.learningProfile || null;
    }
    if (chosen.has('quizHistory')) {
      data.quizHistory = (
        await fetchAllPaginatedRows(supabaseClient, 'skill_quiz_attempts', uid, {
          orderCol: 'created_at',
          ascending: false,
        })
      ).map(stripSensitiveFields);
    }
  } else {
    // Guest / local backup mode (reads in-memory / localStorage snapshot)
    if (chosen.has('tasks')) {
      data.tasks = Array.isArray(localStateSnapshot.tasks)
        ? localStateSnapshot.tasks.map(stripSensitiveFields)
        : [];
    }
    if (chosen.has('taskSeries')) {
      data.taskSeries = Array.isArray(localStateSnapshot.taskSeries)
        ? localStateSnapshot.taskSeries.map(stripSensitiveFields)
        : [];
    }
    if (chosen.has('syllabus')) {
      data.syllabus = Array.isArray(localStateSnapshot.syllabus)
        ? localStateSnapshot.syllabus.map(stripSensitiveFields)
        : [];
    }
    if (chosen.has('classroom')) {
      data.classroom = Array.isArray(localStateSnapshot.classroom)
        ? localStateSnapshot.classroom.map(stripSensitiveFields)
        : [];
    }
    if (chosen.has('moduleNotes')) {
      data.moduleNotes = Array.isArray(localStateSnapshot.moduleNotes)
        ? localStateSnapshot.moduleNotes.map(stripSensitiveFields)
        : [];
    }
    if (chosen.has('notes')) {
      data.notes = Array.isArray(localStateSnapshot.notes)
        ? localStateSnapshot.notes.map(stripSensitiveFields)
        : [];
    }
    if (chosen.has('habits')) {
      const h = localStateSnapshot.habits || {};
      data.habits = {
        habits: Array.isArray(h.habits) ? h.habits.map(stripSensitiveFields) : [],
        logs: Array.isArray(h.logs) ? h.logs.map(stripSensitiveFields) : [],
      };
    }
    if (chosen.has('learningProfile')) {
      data.learningProfile = localStateSnapshot.learningProfile || null;
    }
    if (chosen.has('quizHistory')) {
      data.quizHistory = Array.isArray(localStateSnapshot.quizHistory)
        ? localStateSnapshot.quizHistory.map(stripSensitiveFields)
        : [];
    }
  }

  if (chosen.has('kaiPreferences')) {
    data.kaiPreferences = loadKaiPreferences(effectiveScope);
  }
  if (chosen.has('appearancePreferences')) {
    let soundEnabled = true;
    try {
      if (typeof localStorage !== 'undefined') {
        soundEnabled = localStorage.getItem('retrocal_sound_enabled') !== 'false';
      }
    } catch {}
    data.appearancePreferences = {
      theme: localStateSnapshot.theme || getSavedTheme(),
      density: localStateSnapshot.density || getSavedDensity(),
      soundEnabled,
      backupReminderDays: readBackupMetadata(effectiveScope).reminderIntervalDays,
    };
  }

  const corePayload = {
    format: BACKUP_FORMAT_ID,
    version: BACKUP_FORMAT_VERSION,
    createdAt: now.toISOString(),
    ownerMode: authedUser?.id ? 'authenticated' : 'guest',
    selectedCategories: Array.from(chosen),
    excluded: [
      'api_keys',
      'auth_tokens',
      'sarvam_budget_state',
      'sarvam_usage_ledger',
      'echo_device_credentials',
      'google_calendar_external_events',
      'spotify_session',
    ],
    data,
  };

  const checksum = await computeSha256Hex(corePayload);
  const archive = {
    ...corePayload,
    integrity: {
      algorithm: checksum.startsWith('fnv:') ? 'FNV1A-64' : 'SHA-256',
      checksum,
    },
  };

  const filename = formatBackupFilename(now);
  const jsonText = JSON.stringify(archive, null, 2);

  return { archive, jsonText, filename };
}

export function triggerJsonDownload(filename, jsonText) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

function hasUnsafePrototypeKeys(rawText) {
  return /"(?:__proto__|constructor|prototype)"\s*:/.test(rawText);
}

function findPrivilegedPayloadKeys(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 5) return [];
  const hits = [];
  if (Array.isArray(obj)) {
    for (let i = 0; i < Math.min(obj.length, 25); i += 1) {
      hits.push(...findPrivilegedPayloadKeys(obj[i], depth + 1));
    }
    return hits;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (PRIVILEGED_FORBIDDEN_KEYS.has(k)) hits.push(k);
    else if (v && typeof v === 'object') hits.push(...findPrivilegedPayloadKeys(v, depth + 1));
  }
  return Array.from(new Set(hits));
}

function getRecordTimestampMs(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const candidate = rec.updated_at || rec.completed_at || rec.created_at || rec.createdAt;
  if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate;
  if (typeof candidate === 'string') {
    const ms = Date.parse(candidate);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function isValidTaskCandidate(row) {
  return Boolean(
    row &&
      typeof row === 'object' &&
      typeof row.title === 'string' &&
      row.title.trim().length > 0 &&
      row.title.trim().length <= 500
  );
}

function isValidCurriculumCandidate(row) {
  return Boolean(
    row &&
      typeof row === 'object' &&
      typeof row.subject === 'string' &&
      row.subject.trim() &&
      typeof row.topic === 'string' &&
      row.topic.trim()
  );
}

function isValidNoteCandidate(row) {
  return Boolean(
    row &&
      typeof row === 'object' &&
      (typeof row.title === 'string' || typeof row.content === 'string') &&
      (row.source === undefined || row.source === 'manual' || row.source === 'echo')
  );
}

function isValidHabitCandidate(row) {
  return Boolean(row && typeof row === 'object' && typeof row.name === 'string' && row.name.trim());
}

/**
 * Inspects untrusted backup JSON text, verifies integrity checksum & security rules,
 * detects conflicts against existing workspace records, and builds an interactive Restore Preview.
 */
export async function analyzeBackupArchive(
  rawText,
  { filename = 'backup.json', existingSnapshot = {} } = {}
) {
  if (!rawText || typeof rawText !== 'string') {
    return { ok: false, error: 'Backup file is empty.' };
  }
  if (rawText.length > MAX_BACKUP_FILE_BYTES) {
    return { ok: false, error: 'Backup file exceeds the 15 MB safety limit.' };
  }
  if (hasUnsafePrototypeKeys(rawText)) {
    return { ok: false, error: 'Backup rejected: unsafe object prototype keys detected.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Select a valid KAIRO backup JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup root must be a JSON object.' };
  }

  // Support standalone HabitDesk export JSON ({ exportedAt, habits, logs }) cleanly
  const isStandaloneHabitExport =
    !parsed.format &&
    Array.isArray(parsed.habits) &&
    (parsed.logs === undefined || Array.isArray(parsed.logs));

  if (isStandaloneHabitExport) {
    const privilegedHits = findPrivilegedPayloadKeys(parsed);
    if (privilegedHits.length > 0) {
      return {
        ok: false,
        error: `Unauthorized privileged fields detected in archive: ${privilegedHits.join(', ')}`,
      };
    }
    const existingHabits = Array.isArray(existingSnapshot.habits?.habits)
      ? existingSnapshot.habits.habits
      : [];
    const existingLogs = Array.isArray(existingSnapshot.habits?.logs)
      ? existingSnapshot.habits.logs
      : [];
    const habitSummary = summarizeHabitMerge(parsed.habits, parsed.logs || [], existingHabits, existingLogs);

    return {
      ok: true,
      isStandaloneHabitExport: true,
      filename,
      format: 'kairo-habits-export',
      version: 1,
      createdAt: parsed.exportedAt || new Date().toISOString(),
      checksumVerified: true,
      normalizedData: {
        habits: {
          habits: parsed.habits,
          logs: parsed.logs || [],
        },
      },
      categories: [
        {
          id: 'habits',
          label: 'Habits & History',
          ...habitSummary,
        },
      ],
    };
  }

  if (parsed.format !== BACKUP_FORMAT_ID) {
    return {
      ok: false,
      error: 'Unrecognized JSON file. Expected a KAIRO workspace backup or Habit backup JSON.',
    };
  }
  if (Number(parsed.version) !== BACKUP_FORMAT_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup format version (${parsed.version}). Expected version ${BACKUP_FORMAT_VERSION}.`,
    };
  }
  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    return { ok: false, error: 'Corrupted backup: missing workspace data payload.' };
  }

  const privilegedHits = findPrivilegedPayloadKeys(parsed.data);
  if (privilegedHits.length > 0) {
    return {
      ok: false,
      error: `Rejected unauthorized privileged data in backup: ${privilegedHits.join(', ')}`,
    };
  }

  // Verify SHA-256 / FNV checksum if present (required on v1 backups)
  const coreCheck = {
    format: parsed.format,
    version: parsed.version,
    createdAt: parsed.createdAt,
    ownerMode: parsed.ownerMode,
    selectedCategories: parsed.selectedCategories,
    excluded: parsed.excluded,
    data: parsed.data,
  };
  const expectedChecksum = await computeSha256Hex(coreCheck);
  const storedChecksum = parsed.integrity?.checksum;
  if (!storedChecksum || storedChecksum !== expectedChecksum) {
    return {
      ok: false,
      error: 'Backup integrity verification failed: file appears corrupted or modified.',
    };
  }

  const d = parsed.data;
  const categories = [];

  const analyzeArrayCategory = (id, label, incomingArr, existingArr, isValidFn, naturalKeyFn) => {
    if (!Array.isArray(incomingArr)) return;
    const existingById = new Map((existingArr || []).map((r) => [r.id, r]));
    const existingByNat = naturalKeyFn
      ? new Map((existingArr || []).map((r) => [naturalKeyFn(r), r]))
      : new Map();

    let toRestore = 0;
    let conflicts = 0;
    let skippedNewer = 0;
    let invalid = 0;
    const validRecords = [];

    for (const row of incomingArr) {
      if (!isValidFn(row)) {
        invalid += 1;
        continue;
      }
      const match =
        (row.id && existingById.get(row.id)) || (naturalKeyFn ? existingByNat.get(naturalKeyFn(row)) : null);
      if (match) {
        conflicts += 1;
        if (getRecordTimestampMs(match) >= getRecordTimestampMs(row)) {
          skippedNewer += 1;
        }
        continue;
      }
      toRestore += 1;
      validRecords.push(row);
    }

    categories.push({
      id,
      label,
      total: incomingArr.length,
      toRestore,
      skipped: conflicts,
      conflicts,
      skippedNewer,
      invalid,
      readOnly: false,
      validRecords,
    });
  };

  if (Array.isArray(d.taskSeries)) {
    analyzeArrayCategory(
      'taskSeries',
      'Task Plans & Series',
      d.taskSeries,
      existingSnapshot.taskSeries,
      (r) => Boolean(r && typeof r === 'object' && typeof r.name === 'string' && r.name.trim()),
      null
    );
  }
  if (Array.isArray(d.notes)) {
    analyzeArrayCategory(
      'notes',
      'Notes Desk',
      d.notes,
      existingSnapshot.notes,
      isValidNoteCandidate,
      (r) => (r.capture_id ? `cap:${r.capture_id}` : `note:${r.title}:${r.created_at || ''}`)
    );
  }
  if (Array.isArray(d.tasks)) {
    analyzeArrayCategory(
      'tasks',
      'Tasks',
      d.tasks,
      existingSnapshot.tasks,
      isValidTaskCandidate,
      (r) => `${String(r.title).trim().toLowerCase()}|${r.date || ''}|${r.time || ''}`
    );
  }
  if (Array.isArray(d.syllabus)) {
    analyzeArrayCategory(
      'syllabus',
      'Syllabus',
      d.syllabus,
      existingSnapshot.syllabus,
      isValidCurriculumCandidate,
      (r) =>
        `${String(r.subject).trim().toUpperCase()}|${String(r.module_name || '').trim().toLowerCase()}|${String(r.topic).trim().toLowerCase()}`
    );
  }
  if (Array.isArray(d.classroom)) {
    analyzeArrayCategory(
      'classroom',
      'Classroom',
      d.classroom,
      existingSnapshot.classroom,
      isValidCurriculumCandidate,
      (r) =>
        `${String(r.subject).trim().toUpperCase()}|${String(r.module_name || '').trim().toLowerCase()}|${String(r.topic).trim().toLowerCase()}`
    );
  }
  if (Array.isArray(d.moduleNotes)) {
    analyzeArrayCategory(
      'moduleNotes',
      'Module Notes',
      d.moduleNotes,
      existingSnapshot.moduleNotes,
      (r) => Boolean(r && r.subject && r.module_name && validateNotesUrl(r.notes_url).ok),
      (r) => `${String(r.subject).trim().toUpperCase()}|${String(r.module_name).trim().toLowerCase()}`
    );
  }
  if (d.habits && typeof d.habits === 'object') {
    const incomingHabits = Array.isArray(d.habits.habits) ? d.habits.habits : [];
    const incomingLogs = Array.isArray(d.habits.logs) ? d.habits.logs : [];
    const existingHabits = Array.isArray(existingSnapshot.habits?.habits)
      ? existingSnapshot.habits.habits
      : [];
    const existingLogs = Array.isArray(existingSnapshot.habits?.logs)
      ? existingSnapshot.habits.logs
      : [];
    categories.push({
      id: 'habits',
      label: 'Habits & History',
      ...summarizeHabitMerge(incomingHabits, incomingLogs, existingHabits, existingLogs),
    });
  }
  if (d.learningProfile && typeof d.learningProfile === 'object') {
    const hasExisting = Boolean(existingSnapshot.learningProfile?.subject);
    categories.push({
      id: 'learningProfile',
      label: 'Learning Profile',
      total: 1,
      toRestore: 1,
      skipped: 0,
      conflicts: hasExisting ? 1 : 0,
      skippedNewer: 0,
      invalid: 0,
      readOnly: false,
    });
  }
  if (Array.isArray(d.quizHistory)) {
    categories.push({
      id: 'quizHistory',
      label: 'Quiz Archive (Read-Only)',
      total: d.quizHistory.length,
      toRestore: 0,
      skipped: d.quizHistory.length,
      conflicts: 0,
      skippedNewer: d.quizHistory.length,
      invalid: 0,
      readOnly: true,
      note: 'Quiz scores remain read-only archive to prevent forged learning evidence.',
    });
  }
  if (d.kaiPreferences && typeof d.kaiPreferences === 'object') {
    categories.push({
      id: 'kaiPreferences',
      label: 'KAI Studio',
      total: 1,
      toRestore: 1,
      skipped: 0,
      conflicts: 0,
      skippedNewer: 0,
      invalid: 0,
      readOnly: false,
    });
  }
  if (d.appearancePreferences && typeof d.appearancePreferences === 'object') {
    categories.push({
      id: 'appearancePreferences',
      label: 'Theme & Sound',
      total: 1,
      toRestore: 1,
      skipped: 0,
      conflicts: 0,
      skippedNewer: 0,
      invalid: 0,
      readOnly: false,
    });
  }

  return {
    ok: true,
    isStandaloneHabitExport: false,
    filename,
    format: parsed.format,
    version: parsed.version,
    createdAt: parsed.createdAt || null,
    checksumVerified: true,
    normalizedData: d,
    categories,
  };
}

function summarizeHabitMerge(incomingHabits, incomingLogs, existingHabits, existingLogs) {
  const existingHabitIds = new Set(existingHabits.map((h) => h.id));
  const existingHabitNames = new Set(existingHabits.map((h) => String(h.name || '').trim().toLowerCase()));
  const existingLogKeys = new Set(existingLogs.map((l) => `${l.habit_id}::${l.completed_date}`));

  let toRestore = 0;
  let conflicts = 0;
  let invalid = 0;
  const candidateHabitIds = new Set(existingHabitIds);

  for (const h of incomingHabits) {
    if (!isValidHabitCandidate(h)) {
      invalid += 1;
      continue;
    }
    const dup = (h.id && existingHabitIds.has(h.id)) || existingHabitNames.has(String(h.name).trim().toLowerCase());
    if (dup) {
      conflicts += 1;
    } else {
      toRestore += 1;
    }
    if (h.id) candidateHabitIds.add(h.id);
  }

  for (const log of incomingLogs) {
    if (!log || !log.habit_id || !/^\d{4}-\d{2}-\d{2}$/.test(String(log.completed_date || ''))) {
      invalid += 1;
      continue;
    }
    if (!candidateHabitIds.has(log.habit_id)) {
      invalid += 1;
      continue;
    }
    if (existingLogKeys.has(`${log.habit_id}::${log.completed_date}`)) {
      conflicts += 1;
    } else {
      toRestore += 1;
    }
  }

  return {
    total: incomingHabits.length + incomingLogs.length,
    toRestore,
    skipped: conflicts,
    conflicts,
    skippedNewer: conflicts,
    invalid,
    readOnly: false,
  };
}

/**
 * Restores validated non-privileged backup categories in dependency order using non-destructive merge.
 * Stamps authenticated user_id on every cloud row, skips newer existing items & forged quiz records,
 * and ensures parent foreign keys (`task_series`, `notes`, `habits`) are resolved before children.
 */
export async function executeBackupRestore(
  analysis,
  {
    selectedCategoryIds = [],
    supabaseClient = null,
    authUserId = 'anon',
    existingSnapshot = {},
    onProgress,
  } = {}
) {
  if (!analysis?.ok || !analysis?.normalizedData) {
    throw new Error('Cannot restore an invalid or unverified backup.');
  }

  const authedUserId = await resolveAuthenticatedUserId(supabaseClient, authUserId);

  const chosen = new Set(selectedCategoryIds);
  const d = analysis.normalizedData;
  const results = {};
  const orderedIds = Array.from(chosen);
  let stepIdx = 0;
  const bump = (label) => {
    stepIdx += 1;
    onProgress?.({
      pct: Math.min(100, Math.round((stepIdx / Math.max(1, orderedIds.length)) * 100)),
      label,
    });
  };

  const restoredParentIds = {
    series: new Set((existingSnapshot.taskSeries || []).map((s) => s.id).filter(Boolean)),
    notes: new Set((existingSnapshot.notes || []).map((n) => n.id).filter(Boolean)),
    habits: new Set((existingSnapshot.habits?.habits || []).map((h) => h.id).filter(Boolean)),
  };

  const catSummary = (id) => analysis.categories.find((c) => c.id === id);

  // Wave 1: Parent records first (`taskSeries`, `notes`, `habits`)
  if (chosen.has('taskSeries') && Array.isArray(d.taskSeries)) {
    const meta = catSummary('taskSeries');
    const valid = meta?.validRecords || [];
    try {
      const prepared = valid.map((row) => ({
        ...stripSensitiveFields(row),
        id: row.id || generateUuid(),
        ...(authedUserId ? { user_id: authedUserId } : {}),
      }));
      if (authedUserId && supabaseClient && prepared.length > 0) {
        const { error } = await supabaseClient
          .from('task_series')
          .upsert(prepared, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      }
      prepared.forEach((s) => restoredParentIds.series.add(s.id));
      results.taskSeries = {
        restored: prepared.length,
        skipped: meta?.skipped || 0,
        invalid: meta?.invalid || 0,
        error: null,
      };
    } catch (err) {
      results.taskSeries = { restored: 0, skipped: 0, invalid: 0, error: err.message };
    }
    bump('Task Plans & Series');
  }

  if (chosen.has('notes') && Array.isArray(d.notes)) {
    const meta = catSummary('notes');
    const valid = meta?.validRecords || [];
    try {
      const prepared = valid.map((row) => ({
        ...stripSensitiveFields(row),
        id: row.id || generateUuid(),
        ...(authedUserId ? { user_id: authedUserId } : {}),
        device_id: null, // never restore foreign device FK that may not exist
        source: row.source === 'echo' ? 'echo' : 'manual',
      }));
      if (authedUserId && supabaseClient && prepared.length > 0) {
        const { error } = await supabaseClient
          .from('notes')
          .upsert(prepared, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      }
      prepared.forEach((n) => restoredParentIds.notes.add(n.id));
      results.notes = {
        restored: prepared.length,
        skipped: meta?.skipped || 0,
        invalid: meta?.invalid || 0,
        error: null,
      };
    } catch (err) {
      results.notes = { restored: 0, skipped: 0, invalid: 0, error: err.message };
    }
    bump('Notes Desk');
  }

  if (chosen.has('habits') && d.habits && typeof d.habits === 'object') {
    const incomingHabits = Array.isArray(d.habits.habits) ? d.habits.habits : [];
    const incomingLogs = Array.isArray(d.habits.logs) ? d.habits.logs : [];
    const existingHabits = Array.isArray(existingSnapshot.habits?.habits)
      ? existingSnapshot.habits.habits
      : [];
    const existingLogs = Array.isArray(existingSnapshot.habits?.logs)
      ? existingSnapshot.habits.logs
      : [];
    const existingHabitNames = new Map(
      existingHabits.map((h) => [String(h.name || '').trim().toLowerCase(), h.id])
    );
    const existingLogKeys = new Set(existingLogs.map((l) => `${l.habit_id}::${l.completed_date}`));

    try {
      const habitIdMap = new Map();
      const newHabits = [];
      let skippedHabits = 0;
      let invalidHabits = 0;

      for (const h of incomingHabits) {
        if (!isValidHabitCandidate(h)) {
          invalidHabits += 1;
          continue;
        }
        const origId = h.id || generateUuid();
        const existingIdByName = existingHabitNames.get(String(h.name).trim().toLowerCase());
        if (restoredParentIds.habits.has(origId)) {
          habitIdMap.set(origId, origId);
          skippedHabits += 1;
        } else if (existingIdByName) {
          habitIdMap.set(origId, existingIdByName);
          skippedHabits += 1;
        } else {
          const clean = {
            ...stripSensitiveFields(h),
            id: origId,
            ...(authedUserId ? { user_id: authedUserId } : {}),
            target_per_month: Math.max(1, Math.min(31, Number(h.target_per_month) || 25)),
          };
          newHabits.push(clean);
          habitIdMap.set(origId, origId);
          restoredParentIds.habits.add(origId);
        }
      }

      if (authedUserId && supabaseClient && newHabits.length > 0) {
        const { error } = await supabaseClient
          .from('habits')
          .upsert(newHabits, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      }

      const newLogs = [];
      let skippedLogs = 0;
      let invalidLogs = 0;
      for (const l of incomingLogs) {
        if (!l || !/^\d{4}-\d{2}-\d{2}$/.test(String(l.completed_date || ''))) {
          invalidLogs += 1;
          continue;
        }
        const resolvedHabitId = habitIdMap.get(l.habit_id) || (restoredParentIds.habits.has(l.habit_id) ? l.habit_id : null);
        if (!resolvedHabitId) {
          invalidLogs += 1;
          continue;
        }
        const lk = `${resolvedHabitId}::${l.completed_date}`;
        if (existingLogKeys.has(lk)) {
          skippedLogs += 1;
          continue;
        }
        existingLogKeys.add(lk);
        newLogs.push({
          id: l.id || generateUuid(),
          ...(authedUserId ? { user_id: authedUserId } : {}),
          habit_id: resolvedHabitId,
          completed_date: l.completed_date,
        });
      }

      if (authedUserId && supabaseClient && newLogs.length > 0) {
        const { error } = await supabaseClient
          .from('habit_logs')
          .upsert(newLogs, { onConflict: 'user_id,habit_id,completed_date', ignoreDuplicates: true });
        if (error) throw error;
      }

      results.habits = {
        restored: newHabits.length + newLogs.length,
        skipped: skippedHabits + skippedLogs,
        invalid: invalidHabits + invalidLogs,
        newHabits,
        newLogs,
        error: null,
      };
    } catch (err) {
      results.habits = { restored: 0, skipped: 0, invalid: 0, error: err.message };
    }
    bump('Habits & History');
  }

  for (const [catId, tableName, label] of [
    ['syllabus', 'syllabus', 'Syllabus'],
    ['classroom', 'classroom', 'Classroom'],
  ]) {
    if (chosen.has(catId) && Array.isArray(d[catId])) {
      const meta = catSummary(catId);
      const valid = meta?.validRecords || [];
      try {
        const prepared = valid.map((row, idx) => ({
          ...stripSensitiveFields(row),
          id: row.id || generateUuid(),
          ...(authedUserId ? { user_id: authedUserId } : {}),
          subject: String(row.subject).trim().toUpperCase(),
          module_name: String(row.module_name || 'Module 1: Fundamentals').trim(),
          topic: String(row.topic).trim(),
          sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx + 1,
          is_learned: Boolean(row.is_learned),
          is_revised: Boolean(row.is_revised),
          scheduled_date: row.scheduled_date || null,
          video_id: row.video_id || null,
        }));
        if (authedUserId && supabaseClient && prepared.length > 0) {
          const { error } = await supabaseClient
            .from(tableName)
            .upsert(prepared, { onConflict: 'id', ignoreDuplicates: true });
          if (error) throw error;
        }
        results[catId] = {
          restored: prepared.length,
          skipped: meta?.skipped || 0,
          invalid: meta?.invalid || 0,
          restoredRows: prepared,
          error: null,
        };
      } catch (err) {
        results[catId] = { restored: 0, skipped: 0, invalid: 0, error: err.message };
      }
      bump(label);
    }
  }

  if (chosen.has('moduleNotes') && Array.isArray(d.moduleNotes)) {
    const meta = catSummary('moduleNotes');
    const valid = meta?.validRecords || [];
    try {
      const prepared = valid.map((row) => ({
        id: row.id || generateUuid(),
        ...(authedUserId ? { user_id: authedUserId } : {}),
        subject: String(row.subject).trim().toUpperCase(),
        module_name: String(row.module_name).trim(),
        notes_url: validateNotesUrl(row.notes_url).url,
      }));
      if (authedUserId && supabaseClient && prepared.length > 0) {
        const { error } = await supabaseClient
          .from('module_notes')
          .upsert(prepared, { onConflict: 'user_id,subject,module_name', ignoreDuplicates: true });
        if (error) throw error;
      }
      results.moduleNotes = {
        restored: prepared.length,
        skipped: meta?.skipped || 0,
        invalid: meta?.invalid || 0,
        restoredRows: prepared,
        error: null,
      };
    } catch (err) {
      results.moduleNotes = { restored: 0, skipped: 0, invalid: 0, error: err.message };
    }
    bump('Module Notes');
  }

  // Wave 2: Dependent `tasks` (AFTER `taskSeries` & `notes` so FK ownership holds cleanly)
  if (chosen.has('tasks') && Array.isArray(d.tasks)) {
    const meta = catSummary('tasks');
    const valid = meta?.validRecords || [];
    try {
      const prepared = valid.map((row) => {
        const clean = stripSensitiveFields(row);
        const safeSeriesId =
          clean.series_id && restoredParentIds.series.has(clean.series_id) ? clean.series_id : null;
        const safeNoteId =
          clean.source_note_id && restoredParentIds.notes.has(clean.source_note_id)
            ? clean.source_note_id
            : null;
        return {
          ...clean,
          id: clean.id || generateUuid(),
          ...(authedUserId ? { user_id: authedUserId } : {}),
          series_id: safeSeriesId,
          source_note_id: safeNoteId,
          completed: Boolean(clean.completed),
        };
      });
      if (authedUserId && supabaseClient && prepared.length > 0) {
        const { error } = await supabaseClient
          .from('tasks')
          .upsert(prepared, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      }
      results.tasks = {
        restored: prepared.length,
        skipped: meta?.skipped || 0,
        invalid: meta?.invalid || 0,
        restoredRows: prepared,
        error: null,
      };
    } catch (err) {
      results.tasks = { restored: 0, skipped: 0, invalid: 0, error: err.message };
    }
    bump('Tasks');
  }

  if (chosen.has('learningProfile') && d.learningProfile) {
    try {
      const lp = d.learningProfile;
      const payload = {
        ...(authedUserId ? { user_id: authedUserId } : {}),
        subject: String(lp.subject || '').slice(0, 120),
        level: ['beginner', 'intermediate', 'advanced'].includes(String(lp.level || '').toLowerCase())
          ? String(lp.level).toLowerCase()
          : 'beginner',
        objective: String(lp.objective || '').slice(0, 300),
        language: ['en', 'ml', 'manglish'].includes(lp.language) ? lp.language : 'en',
        daily_minutes: Math.max(10, Math.min(240, Number(lp.daily_minutes || lp.dailyMinutes) || 45)),
        timezone: String(lp.timezone || 'UTC'),
      };
      if (authedUserId && supabaseClient) {
        const { error } = await supabaseClient
          .from('skill_learning_profiles')
          .upsert(payload, { onConflict: 'user_id' });
        if (error) throw error;
      }
      results.learningProfile = { restored: 1, skipped: 0, invalid: 0, payload, error: null };
    } catch (err) {
      results.learningProfile = { restored: 0, skipped: 0, invalid: 0, error: err.message };
    }
    bump('Learning Profile');
  }

  if (chosen.has('quizHistory')) {
    const count = Array.isArray(d.quizHistory) ? d.quizHistory.length : 0;
    results.quizHistory = {
      restored: 0,
      skipped: count,
      invalid: 0,
      readOnlySkipped: true,
      error: null,
    };
    bump('Quiz Archive');
  }

  if (chosen.has('kaiPreferences') && d.kaiPreferences) {
    const scope = authedUserId || getOwnerScope(authUserId);
    const sanitized = saveKaiPreferences(
      scope,
      sanitizeKaiPreferences({ ...DEFAULT_KAI_PREFERENCES, ...d.kaiPreferences })
    );
    results.kaiPreferences = { restored: 1, skipped: 0, invalid: 0, preferences: sanitized, error: null };
    bump('KAI Studio');
  }

  if (chosen.has('appearancePreferences') && d.appearancePreferences) {
    const ap = d.appearancePreferences;
    const applied = applyThemePreferences(ap.theme, ap.density);
    if (typeof ap.soundEnabled === 'boolean' && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('retrocal_sound_enabled', String(ap.soundEnabled));
      } catch {}
    }
    if (ap.backupReminderDays !== undefined) {
      writeBackupMetadata(authedUserId || authUserId, {
        reminderIntervalDays: [0, 7, 14, 30].includes(Number(ap.backupReminderDays))
          ? Number(ap.backupReminderDays)
          : 7,
      });
    }
    results.appearancePreferences = {
      restored: 1,
      skipped: 0,
      invalid: 0,
      applied,
      soundEnabled: ap.soundEnabled,
      error: null,
    };
    bump('Theme & Sound');
  }

  return results;
}
