/**
 * RFC-4180 compliant CSV parser handling quoted fields with commas,
 * escaped quotes (""), embedded newlines, UTF-8 BOM, and surrounding whitespace.
 *
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsv(text) {
  if (!text || typeof text !== 'string') return [];

  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let wasQuoted = false;
  let atFieldStart = true;

  const finalizeCell = (raw, quoted) => {
    const trimmed = raw.trim();
    if (quoted) return trimmed;
    if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).trim();
    }
    return trimmed;
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === ',') {
      row.push(finalizeCell(field, wasQuoted));
      field = '';
      wasQuoted = false;
      atFieldStart = true;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(finalizeCell(field, wasQuoted));
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
      wasQuoted = false;
      atFieldStart = true;
    } else if (atFieldStart && (ch === ' ' || ch === '\t')) {
      continue;
    } else if (atFieldStart && ch === '"') {
      inQuotes = true;
      wasQuoted = true;
      atFieldStart = false;
    } else {
      field += ch;
      atFieldStart = false;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(finalizeCell(field, wasQuoted));
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

export function normalizeNullableCsvString(value) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  return trimmed;
}

export function parseCsvInt(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function parseCsvBoolean(value) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'y';
}

export function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function normalizeHeaderName(cell) {
  return String(cell ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/**
 * Distinguish ordinary task exports from curriculum data before positional
 * parsing can reinterpret a task title as a subject and its date as a module.
 * Keep legitimate Subject/Module/Title headers and headerless curricula valid.
 */
export function isTaskCsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const headers = rows[0].map(normalizeHeaderName);
  const hasSubject = headers.some(h => ['subject', 'subjects', 'course', 'course_name', 'subject_name'].includes(h));
  const hasModule = headers.some(h => ['module', 'modules', 'module_name', 'unit', 'chapter'].includes(h));
  const hasTopic = headers.some(h => ['topic', 'topics', 'topic_name', 'title', 'lesson'].includes(h));
  if (hasSubject && hasModule && hasTopic) return false;

  const hasTaskTitle = headers.some(h => ['title', 'description', 'task', 'task_title', 'task_name', 'task_description'].includes(h));
  const hasTaskFields = headers.some(h => ['date', 'due_date', 'time', 'due_time', 'priority', 'category', 'tag', 'completed', 'is_completed', 'reminder'].includes(h));
  if (hasTaskTitle && hasTaskFields) return true;

  // Also catch headerless task CSVs in the documented title,date,time layout.
  return rows.every(row =>
    row.length >= 3 &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(row[1] || '').trim()) &&
    /^\d{1,2}:\d{2}(?::\d{2})?$/.test(String(row[2] || '').trim())
  );
}

/**
 * Parses syllabus CSV text into Supabase-ready syllabus record objects.
 * Supports both minimal 3-column CSV (Subject, Module, Topic) and full
 * syllabus schemas with sort_order, is_learned, is_revised, scheduled_date, and video_id.
 */
export function parseSyllabusCsvRecords(text, { userId = null, startingOrder = 1 } = {}) {
  const rows = parseCsv(text);
  if (rows.length === 0 || isTaskCsv(rows)) return [];

  const firstHeaders = rows[0].map(normalizeHeaderName);
  const subjectHeaderTokens = new Set(['subject', 'subjects', 'course', 'course_name', 'subject_name']);
  const moduleHeaderTokens = new Set(['module', 'modules', 'module_name', 'unit', 'chapter']);
  const topicHeaderTokens = new Set(['topic', 'topics', 'topic_name', 'title', 'lesson']);
  const sortHeaderTokens = new Set(['sort_order', 'order', 'seq', 'sequence']);
  const learnedHeaderTokens = new Set(['is_learned', 'learned']);
  const revisedHeaderTokens = new Set(['is_revised', 'revised']);
  const dateHeaderTokens = new Set(['scheduled_date', 'schedule_date', 'schedule', 'date']);
  const videoHeaderTokens = new Set(['video_id', 'video', 'youtube_id', 'yt_id', 'video_url', 'youtube_url']);

  const hasHeader = firstHeaders.some(
    (h) => subjectHeaderTokens.has(h) || moduleHeaderTokens.has(h) || topicHeaderTokens.has(h)
  );

  let subjectIdx = 0;
  let moduleIdx = 1;
  let topicIdx = 2;
  let sortOrderIdx = -1;
  let learnedIdx = -1;
  let revisedIdx = -1;
  let scheduledDateIdx = -1;
  let videoIdIdx = -1;

  if (hasHeader) {
    const findIdx = (tokenSet) => firstHeaders.findIndex((h) => tokenSet.has(h));
    const sIdx = findIdx(subjectHeaderTokens);
    const mIdx = findIdx(moduleHeaderTokens);
    const tIdx = findIdx(topicHeaderTokens);
    if (sIdx !== -1) subjectIdx = sIdx;
    if (mIdx !== -1) moduleIdx = mIdx;
    if (tIdx !== -1) topicIdx = tIdx;

    sortOrderIdx = findIdx(sortHeaderTokens);
    learnedIdx = findIdx(learnedHeaderTokens);
    revisedIdx = findIdx(revisedHeaderTokens);
    scheduledDateIdx = findIdx(dateHeaderTokens);
    videoIdIdx = findIdx(videoHeaderTokens);
  }

  const records = [];
  const startIndex = hasHeader ? 1 : 0;

  for (let i = startIndex; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.length < 2) continue;

    const rawSubject = cols[subjectIdx] || 'GENERAL STUDIES';
    const rawModule = cols[moduleIdx] || 'Module 1: Fundamentals';
    const rawTopic = cols[topicIdx] || (cols.length > 2 ? cols[2] : cols[1]);
    if (!rawTopic || !rawTopic.trim()) continue;

    const rowSortIdx = !hasHeader && cols.length >= 4 ? 3 : sortOrderIdx;
    const rowLearnedIdx = !hasHeader && cols.length >= 5 ? 4 : learnedIdx;
    const rowRevisedIdx = !hasHeader && cols.length >= 6 ? 5 : revisedIdx;
    const rowDateIdx = !hasHeader && cols.length >= 7 ? 6 : scheduledDateIdx;
    const rowVideoIdx = !hasHeader && cols.length >= 8 ? 7 : videoIdIdx;

    const fallbackOrder = startingOrder + records.length;
    const sortOrder =
      rowSortIdx !== -1 ? parseCsvInt(cols[rowSortIdx], fallbackOrder) : fallbackOrder;
    const isLearned = rowLearnedIdx !== -1 ? parseCsvBoolean(cols[rowLearnedIdx]) : false;
    const isRevised = rowRevisedIdx !== -1 ? parseCsvBoolean(cols[rowRevisedIdx]) : false;
    const scheduledDate =
      rowDateIdx !== -1 ? normalizeNullableCsvString(cols[rowDateIdx]) : null;
    const videoId = rowVideoIdx !== -1 ? normalizeNullableCsvString(cols[rowVideoIdx]) : null;

    records.push({
      id: generateUuid(),
      user_id: userId || null,
      subject: rawSubject.trim().toUpperCase(),
      module_name: rawModule.trim(),
      topic: rawTopic.trim(),
      sort_order: sortOrder,
      is_learned: isLearned,
      is_revised: isRevised,
      scheduled_date: scheduledDate,
      video_id: videoId,
    });
  }

  return records;
}
