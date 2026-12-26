import { isTaskCsv, parseCsv, parseSyllabusCsvRecords } from './csv.js';

function normalizeHdr(cell) {
  return String(cell ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

export function isModuleNotesCsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const headers = rows[0].map(normalizeHdr);
  const hasNotesUrlHeader = headers.some((h) =>
    ['notes_url', 'note_url', 'pdf_url', 'drive_url', 'url', 'link'].includes(h)
  );
  if (hasNotesUrlHeader) return true;

  // Headerless 3-column CSV where column 3 is an HTTPS URL
  return rows.every(
    (row) => row.length >= 3 && /^https?:\/\//i.test(String(row[2] || '').trim())
  );
}

export function isCurriculumCsv(rows, rawText = '') {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  if (isTaskCsv(rows) || isModuleNotesCsv(rows)) return false;

  const headers = rows[0].map(normalizeHdr);
  const hasSubject = headers.some((h) =>
    ['subject', 'subjects', 'course', 'course_name', 'subject_name'].includes(h)
  );
  const hasModule = headers.some((h) =>
    ['module', 'modules', 'module_name', 'unit', 'chapter'].includes(h)
  );
  const hasTopic = headers.some((h) =>
    ['topic', 'topics', 'topic_name', 'title', 'lesson'].includes(h)
  );
  if (hasSubject && (hasModule || hasTopic)) return true;

  const parsed = parseSyllabusCsvRecords(rawText || '');
  return parsed.length > 0;
}

export function classifyCsvText(rawText) {
  if (!rawText || typeof rawText !== 'string') return 'empty';
  const rows = parseCsv(rawText);
  if (rows.length === 0) return 'empty';
  if (isModuleNotesCsv(rows)) return 'module_notes_csv';
  if (isTaskCsv(rows)) return 'tasks_csv';
  if (isCurriculumCsv(rows, rawText)) return 'curriculum_csv';
  return 'unknown';
}

export function formatFileSize(bytes = 0) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Validates file type, signature/text content, and intended import destination.
 * Prevents silent misrouting across Tasks, Syllabus, Classroom, Module Notes, Backups, and PDFs.
 */
export function validateFileForImportTarget({
  fileName = '',
  mimeType = '',
  sizeBytes = null,
  textContent = '',
  headerBytes = null,
  expectedTarget = 'tasks_csv',
  maxBytes = 10 * 1024 * 1024,
} = {}) {
  const lowerName = String(fileName || '').toLowerCase();
  const lowerMime = String(mimeType || '').toLowerCase();
  const effectiveSize =
    sizeBytes === null || sizeBytes === undefined
      ? headerBytes?.length || textContent.length
      : Number(sizeBytes);

  if (!Number.isFinite(effectiveSize) || effectiveSize <= 0) {
    return { ok: false, error: 'Selected file is empty.', recommendation: null };
  }
  if (effectiveSize > maxBytes) {
    return {
      ok: false,
      error: `File exceeds the ${formatFileSize(maxBytes)} size limit.`,
      recommendation: null,
    };
  }

  // Binary PDF check
  const startsWithPdf =
    (headerBytes &&
      headerBytes.length >= 4 &&
      headerBytes[0] === 0x25 &&
      headerBytes[1] === 0x50 &&
      headerBytes[2] === 0x44 &&
      headerBytes[3] === 0x46) ||
    textContent.startsWith('%PDF-');

  if (expectedTarget === 'coach_pdf') {
    if (!lowerName.endsWith('.pdf') && !lowerMime.includes('pdf')) {
      if (lowerName.endsWith('.csv') || lowerName.endsWith('.json')) {
        return {
          ok: false,
          error: 'Only PDF documents are supported for Skill Coach syllabus extraction.',
          recommendation: {
            target: lowerName.endsWith('.json') ? 'backup_json' : 'syllabus_csv',
            label: lowerName.endsWith('.json')
              ? 'Use File → Backup & Restore for JSON'
              : 'Use File → Import Syllabus CSV',
          },
        };
      }
      return { ok: false, error: 'Please select a valid PDF document (.pdf).', recommendation: null };
    }
    if (headerBytes && !startsWithPdf) {
      return { ok: false, error: 'Invalid PDF header signature.', recommendation: null };
    }
    return { ok: true, detectedKind: 'coach_pdf', recommendation: null };
  }

  if (expectedTarget === 'backup_json' || expectedTarget === 'habit_json') {
    if (startsWithPdf || lowerName.endsWith('.pdf')) {
      return {
        ok: false,
        error: 'PDF files cannot be restored as backups. Upload a KAIRO .json archive.',
        recommendation: { target: 'coach_pdf', label: 'Attach PDF in KAIRO AI Skill Coach' },
      };
    }
    if (!lowerName.endsWith('.json') && !lowerMime.includes('json') && !textContent.trim().startsWith('{')) {
      return {
        ok: false,
        error: 'Expected a valid .json backup file.',
        recommendation: lowerName.endsWith('.csv')
          ? { target: 'tasks_csv', label: 'Import CSV via File → Import Tasks/Syllabus' }
          : null,
      };
    }
    try {
      const parsed = JSON.parse(textContent);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Invalid JSON backup structure.', recommendation: null };
      }
      if (expectedTarget === 'habit_json') {
        const hasHabits =
          Array.isArray(parsed.habits) ||
          Boolean(parsed.data && parsed.data.habits && Array.isArray(parsed.data.habits.habits));
        if (!hasHabits) {
          return {
            ok: false,
            error:
              parsed.format === 'kairo-workspace-backup'
                ? 'This KAIRO backup archive has no Habits category. Restore other items via File → Backup & Restore.'
                : 'Expected a Habit backup JSON containing a "habits" list.',
            recommendation:
              parsed.format === 'kairo-workspace-backup'
                ? { target: 'backup_json', label: 'Open File → Backup & Restore' }
                : null,
          };
        }
      }
      return { ok: true, detectedKind: expectedTarget, recommendation: null };
    } catch {
      return { ok: false, error: 'Corrupted or invalid JSON syntax.', recommendation: null };
    }
  }

  // CSV targets: tasks_csv | syllabus_csv | classroom_csv | module_notes_csv
  if (startsWithPdf || lowerName.endsWith('.pdf')) {
    return {
      ok: false,
      error: 'This is a PDF file, not a CSV.',
      recommendation: { target: 'coach_pdf', label: 'Open KAIRO AI → Upload PDF' },
    };
  }
  if (lowerName.endsWith('.json') || textContent.trim().startsWith('{')) {
    return {
      ok: false,
      error: 'JSON backups cannot be imported as CSV.',
      recommendation: { target: 'backup_json', label: 'Restore JSON via File → Backup & Restore' },
    };
  }

  const detected = classifyCsvText(textContent);
  if (detected === 'empty') {
    return { ok: false, error: 'CSV file is empty or contains no valid rows.', recommendation: null };
  }

  if (expectedTarget === 'tasks_csv') {
    if (detected === 'module_notes_csv') {
      return {
        ok: false,
        error: 'Module Notes CSV detected (`subject, module_name, notes_url`). Rejected to keep Tasks clean.',
        recommendation: {
          target: 'module_notes_csv',
          label: 'Use Syllabus → Import Notes CSV',
        },
      };
    }
    if (detected === 'curriculum_csv') {
      return {
        ok: false,
        error: 'Curriculum CSV detected (`Subject, Module, Topic`). Rejected so modules do not become tasks.',
        recommendation: {
          target: 'syllabus_csv',
          label: 'Switch to Import Syllabus CSV',
        },
      };
    }
    return { ok: true, detectedKind: 'tasks_csv', recommendation: null };
  }

  if (expectedTarget === 'syllabus_csv' || expectedTarget === 'classroom_csv') {
    if (detected === 'tasks_csv') {
      return {
        ok: false,
        error: 'Task CSV detected (`Title, Date, Time, Priority`). Import it into Task Desk instead.',
        recommendation: {
          target: 'tasks_csv',
          label: 'Switch to Import Tasks CSV',
        },
      };
    }
    if (detected === 'module_notes_csv') {
      return {
        ok: false,
        error: 'Module Notes CSV detected (`notes_url`). Import it via Syllabus → Import Notes CSV.',
        recommendation: {
          target: 'module_notes_csv',
          label: 'Switch to Import Notes CSV',
        },
      };
    }
    return { ok: true, detectedKind: 'curriculum_csv', recommendation: null };
  }

  if (expectedTarget === 'module_notes_csv') {
    if (detected === 'tasks_csv') {
      return {
        ok: false,
        error: 'Task CSV detected. Module Notes CSV requires `subject, module_name, notes_url`.',
        recommendation: { target: 'tasks_csv', label: 'Import as Tasks CSV' },
      };
    }
    if (detected === 'curriculum_csv') {
      return {
        ok: false,
        error: 'Curriculum topic CSV detected (`notes_url` missing). Import via Syllabus/Classroom CSV instead.',
        recommendation: { target: 'syllabus_csv', label: 'Import as Syllabus CSV' },
      };
    }
    return { ok: true, detectedKind: 'module_notes_csv', recommendation: null };
  }

  return { ok: true, detectedKind: detected, recommendation: null };
}
