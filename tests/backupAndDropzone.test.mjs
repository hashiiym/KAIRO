import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_CATEGORIES,
  analyzeBackupArchive,
  createKairoBackup,
  executeBackupRestore,
  formatBackupFilename,
  isBackupReminderDue,
} from '../src/utils/backup.js';
import {
  classifyCsvText,
  validateFileForImportTarget,
} from '../src/utils/fileClassification.js';
import { isTaskCsv, parseCsv, parseSyllabusCsvRecords } from '../src/utils/csv.js';
import { importCurriculumCsvText } from '../src/utils/curriculumImport.js';

function makePaginatedSupabaseMock({
  userId = '11111111-1111-4111-8111-111111111111',
  tables = {},
  failTable = null,
} = {}) {
  const upserts = [];
  const state = structuredClone(tables);

  const buildQuery = (tableName) => {
    let eqFilters = [];
    let rangeStart = 0;
    let rangeEnd = 999;

    const api = {
      select() {
        return api;
      },
      eq(col, val) {
        eqFilters.push([col, val]);
        return api;
      },
      order() {
        return api;
      },
      limit(n) {
        rangeEnd = rangeStart + n - 1;
        return api;
      },
      range(from, to) {
        rangeStart = from;
        rangeEnd = to;
        return api;
      },
      maybeSingle() {
        if (failTable === tableName) {
          return Promise.resolve({ data: null, error: { message: `Forced failure on ${tableName}` } });
        }
        const rows = (state[tableName] || []).filter((r) =>
          eqFilters.every(([c, v]) => r[c] === v)
        );
        return Promise.resolve({ data: rows[0] || null, error: null });
      },
      then(resolve, reject) {
        if (failTable === tableName) {
          return Promise.resolve({
            data: null,
            error: { message: `Forced failure on ${tableName}` },
          }).then(resolve, reject);
        }
        const rows = (state[tableName] || []).filter((r) =>
          eqFilters.every(([c, v]) => r[c] === v)
        );
        const sliced = rows.slice(rangeStart, rangeEnd + 1);
        return Promise.resolve({ data: sliced, error: null }).then(resolve, reject);
      },
      upsert(rows) {
        upserts.push({ table: tableName, rows });
        state[tableName] = [...(state[tableName] || []), ...rows];
        return Promise.resolve({ data: rows, error: null });
      },
    };
    return api;
  };

  return {
    upserts,
    state,
    auth: {
      async getUser() {
        return { data: { user: userId ? { id: userId, email: 'student@kairo.test' } : null }, error: null };
      },
    },
    from(tableName) {
      return buildQuery(tableName);
    },
  };
}

test('formatBackupFilename matches KAIRO_BACKUP_YYYY-MM-DD_HH-MM.json', () => {
  const dt = new Date(2026, 11, 26, 14, 5, 0);
  assert.equal(formatBackupFilename(dt), 'KAIRO_BACKUP_2026-12-26_14-05.json');
});

test('createKairoBackup paginates >500 cloud rows, creates SHA-256 checksum, and strips secrets/third-party data', async () => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const manyTasks = Array.from({ length: 540 }, (_, i) => ({
    id: `task-${i}`,
    user_id: uid,
    title: `Task ${i}`,
    date: '2026-12-27',
    completed: false,
    apiKey: 'secret-should-strip',
    access_token: 'tok-should-strip',
  }));

  const mockDb = makePaginatedSupabaseMock({
    userId: uid,
    tables: {
      tasks: manyTasks,
      task_series: [{ id: 'series-1', user_id: uid, name: 'Embedded C Roadmap', series_type: 'sequence' }],
      syllabus: [{ id: 'syl-1', user_id: uid, subject: 'EMBEDDED', module_name: 'Mod 1', topic: 'Pointers', sort_order: 1 }],
      classroom: [{ id: 'cls-1', user_id: uid, subject: 'EMBEDDED', module_name: 'Mod 1', topic: 'Timers', sort_order: 1 }],
      module_notes: [{ id: 'mn-1', user_id: uid, subject: 'EMBEDDED', module_name: 'Mod 1', notes_url: 'https://drive.google.com/file/d/abc/view' }],
      notes: [{ id: 'note-1', user_id: uid, title: 'GPIO notes', content: 'Pull-up config', source: 'manual' }],
      habits: [{ id: 'hab-1', user_id: uid, name: 'Revise 30m', category: 'STUDY', target_per_month: 25 }],
      habit_logs: [{ id: 'hl-1', user_id: uid, habit_id: 'hab-1', completed_date: '2026-12-26' }],
      skill_learning_profiles: [{ user_id: uid, subject: 'Embedded Systems', level: 'beginner', daily_minutes: 45, language: 'en' }],
      skill_quiz_attempts: [{ id: 'q-1', user_id: uid, subject: 'Embedded Systems', score: 4, max_score: 5 }],
      sarvam_budget_state: [{ remaining_credits: 400 }],
      echo_devices: [{ id: 'echo-1', credential_hash: 'hash-123' }],
    },
  });

  const result = await createKairoBackup({
    selectedCategoryIds: BACKUP_CATEGORIES.map((c) => c.id),
    supabaseClient: mockDb,
    authUserId: uid,
    localStateSnapshot: {
      kaiPreferences: { preset: 'midnight', sizePct: 110 },
      theme: 'midnight-retro',
      density: 'cozy',
      soundEnabled: false,
      googleEvents: [{ id: 'gcal-1' }],
      spotifyToken: 'spotify-secret',
    },
    now: new Date(2026, 11, 26, 9, 30),
  });

  assert.equal(result.filename, 'KAIRO_BACKUP_2026-12-26_09-30.json');
  assert.equal(result.archive.data.tasks.length, 540);
  assert.equal(result.archive.data.tasks[0].apiKey, undefined);
  assert.equal(result.archive.data.tasks[0].access_token, undefined);
  assert.equal(result.archive.data.sarvam_budget_state, undefined);
  assert.equal(result.archive.data.echo_devices, undefined);
  assert.equal(result.archive.data.googleEvents, undefined);
  assert.equal(result.archive.data.spotifyToken, undefined);
  assert.ok(
    typeof result.archive.integrity?.checksum === 'string' &&
      result.archive.integrity.checksum.length >= 12
  );

  // Analysis should pass checksum verification
  const analysis = await analyzeBackupArchive(result.jsonText, { filename: result.filename });
  assert.equal(analysis.ok, true);
  assert.equal(analysis.checksumVerified, true);
});

test('createKairoBackup fails loudly if any selected cloud table query errors (no silent partial backup)', async () => {
  const mockDb = makePaginatedSupabaseMock({
    failTable: 'notes',
    tables: { tasks: [{ id: 't-1', title: 'Ok' }] },
  });
  await assert.rejects(
    () =>
      createKairoBackup({
        selectedCategoryIds: ['tasks', 'notes'],
        supabaseClient: mockDb,
      }),
    /Backup read failed on "notes"/
  );
});

test('analyzeBackupArchive rejects tampered checksum and prototype pollution payloads', async () => {
  const uid = 'u1';
  const mockDb = makePaginatedSupabaseMock({
    userId: uid,
    tables: { tasks: [{ id: 't1', user_id: uid, title: 'Study', date: '2026-12-26' }] },
  });
  const { jsonText, filename } = await createKairoBackup({
    selectedCategoryIds: ['tasks'],
    supabaseClient: mockDb,
    authUserId: uid,
  });

  const tampered = jsonText.replace('"Study"', '"Hacked"');
  const tamperedRes = await analyzeBackupArchive(tampered, { filename });
  assert.equal(tamperedRes.ok, false);
  assert.match(tamperedRes.error, /integrity verification failed/i);

  const protoPayload = '{"format":"kairo-workspace-backup","__proto__":{"polluted":true},"data":{"tasks":[]}}';
  const protoRes = await analyzeBackupArchive(protoPayload, { filename: 'bad.json' });
  assert.equal(protoRes.ok, false);
  assert.match(protoRes.error, /unsafe/i);
});

test('executeBackupRestore respects Wave 1 -> Wave 2 order, non-destructive newer-record protection, read-only quizzes, and ownership transfer', async () => {
  const ownerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ownerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const sourceDb = makePaginatedSupabaseMock({
    userId: ownerA,
    tables: {
      task_series: [{ id: 'ser-1', user_id: ownerA, name: 'RTOS Plan', series_type: 'sequence' }],
      notes: [{ id: 'note-1', user_id: ownerA, title: 'ISR rule', content: 'Keep short', updated_at: '2026-12-20T10:00:00.000Z', source: 'echo' }],
      tasks: [
        { id: 't-parented', user_id: ownerA, series_id: 'ser-1', source_note_id: 'note-1', title: 'RTOS Lab 1', date: '2026-12-27' },
        { id: 't-newer-Conflict', user_id: ownerA, title: 'Existing Newer Task', date: '2026-12-28', updatedAt: 1000 },
      ],
      skill_quiz_attempts: [{ id: 'q-forged', user_id: ownerA, subject: 'RTOS', score: 10, max_score: 10 }],
    },
  });

  const { jsonText } = await createKairoBackup({
    selectedCategoryIds: ['taskSeries', 'notes', 'tasks', 'quizHistory'],
    supabaseClient: sourceDb,
    authUserId: ownerA,
  });

  const existingSnapshotB = {
    taskSeries: [],
    notes: [],
    tasks: [
      { id: 't-newer-Conflict', title: 'Existing Newer Task', date: '2026-12-28', updatedAt: 999999 },
    ],
  };

  const analysis = await analyzeBackupArchive(jsonText, { existingSnapshot: existingSnapshotB });
  assert.equal(analysis.ok, true);
  const quizCat = analysis.categories.find((c) => c.id === 'quizHistory');
  assert.equal(quizCat.readOnly, true);
  assert.equal(quizCat.toRestore, 0);

  const destDb = makePaginatedSupabaseMock({ userId: ownerB });
  const restoreResults = await executeBackupRestore(analysis, {
    selectedCategoryIds: ['taskSeries', 'notes', 'tasks', 'quizHistory'],
    supabaseClient: destDb,
    authUserId: ownerB,
    existingSnapshot: existingSnapshotB,
  });

  // Order check: task_series & notes must be inserted BEFORE tasks
  const tableOrder = destDb.upserts.map((u) => u.table);
  assert.ok(tableOrder.indexOf('task_series') !== -1);
  assert.ok(tableOrder.indexOf('notes') !== -1);
  assert.ok(tableOrder.indexOf('tasks') > tableOrder.indexOf('task_series'));
  assert.ok(tableOrder.indexOf('tasks') > tableOrder.indexOf('notes'));

  // Never writes forged quiz attempts!
  assert.equal(tableOrder.includes('skill_quiz_attempts'), false);
  assert.equal(restoreResults.quizHistory.readOnlySkipped, true);
  assert.equal(restoreResults.quizHistory.restored, 0);

  // Ownership stamped with ownerB and newer conflict preserved!
  const insertedTasks = destDb.upserts.find((u) => u.table === 'tasks').rows;
  assert.equal(insertedTasks.length, 1);
  assert.equal(insertedTasks[0].id, 't-parented');
  assert.equal(insertedTasks[0].user_id, ownerB);
  assert.equal(insertedTasks[0].series_id, 'ser-1');
  assert.equal(insertedTasks[0].source_note_id, 'note-1');
  assert.equal(restoreResults.tasks.skipped, 1);
});

test('Standalone Habit JSON analyze + restore handles habits and habit_logs cleanly', async () => {
  const habitJson = JSON.stringify({
    habits: [{ id: 'h-1', name: 'Read 20 pages', category: 'STUDY', target_per_month: 20 }],
    logs: [{ id: 'l-1', habit_id: 'h-1', completed_date: '2026-12-26' }],
  });

  const targetCheck = validateFileForImportTarget({
    fileName: 'kairo_habits_2026-12-26.json',
    mimeType: 'application/json',
    sizeBytes: habitJson.length,
    textContent: habitJson,
    expectedTarget: 'habit_json',
  });
  assert.equal(targetCheck.ok, true);

  const analysis = await analyzeBackupArchive(habitJson, {
    filename: 'kairo_habits_2026-12-26.json',
    existingSnapshot: { habits: { habits: [], logs: [] } },
  });
  assert.equal(analysis.ok, true);
  assert.equal(analysis.isStandaloneHabitExport, true);

  const uid = '22222222-2222-4222-8222-222222222222';
  const mockDb = makePaginatedSupabaseMock({ userId: uid });
  const results = await executeBackupRestore(analysis, {
    selectedCategoryIds: ['habits'],
    supabaseClient: mockDb,
    authUserId: uid,
    existingSnapshot: { habits: { habits: [], logs: [] } },
  });
  assert.equal(results.habits.newHabits.length, 1);
  assert.equal(results.habits.newLogs.length, 1);
  assert.equal(results.habits.newHabits[0].user_id, uid);
});

test('File classification blocks mismatched CSV/JSON/PDF drops with accurate recommendations', async () => {
  const taskCsv = 'Description,Date,Time,Priority,Category\n"Finish Lab",2026-12-28,09:00,HIGH,#STUDY';
  const syllabusCsv = 'Subject,Module,Topic\n"Physics","Mod 1","Waves & Optics"';
  const notesCsv = 'subject,module_name,notes_url\nPHYSICS,"Mod 1",https://drive.google.com/file/d/xyz/view';
  const classroomCsv = 'Subject,Module,Topic,Video ID,Scheduled Date\n"Physics","Mod 1","Optics",dQw4w9WgXcQ,2026-12-28';

  assert.equal(classifyCsvText(taskCsv), 'tasks_csv');
  assert.equal(classifyCsvText(syllabusCsv), 'curriculum_csv');
  assert.equal(classifyCsvText(notesCsv), 'module_notes_csv');
  assert.equal(classifyCsvText(classroomCsv), 'curriculum_csv');

  // Task CSV dropped into Syllabus & Classroom -> rejected + PR #21 rule preserved
  assert.equal(isTaskCsv(parseCsv(taskCsv)), true);
  const sylRej = validateFileForImportTarget({
    fileName: 'tasks.csv',
    textContent: taskCsv,
    expectedTarget: 'syllabus_csv',
  });
  assert.equal(sylRej.ok, false);
  assert.equal(sylRej.recommendation.target, 'tasks_csv');

  const curRes = await importCurriculumCsvText(taskCsv, { tableName: 'classroom' });
  assert.equal(curRes.ok, false);
  assert.match(curRes.error, /This is a task CSV/i);

  // Syllabus CSV dropped into Tasks -> rejected + recommends Syllabus or Classroom
  const taskRej = validateFileForImportTarget({
    fileName: 'syllabus.csv',
    textContent: syllabusCsv,
    expectedTarget: 'tasks_csv',
  });
  assert.equal(taskRej.ok, false);
  assert.ok(
    ['syllabus_csv', 'classroom_csv'].includes(taskRej.recommendation.target)
  );

  // Notes CSV dropped into Syllabus -> rejected + recommends Module Notes
  const notesRej = validateFileForImportTarget({
    fileName: 'notes.csv',
    textContent: notesCsv,
    expectedTarget: 'syllabus_csv',
  });
  assert.equal(notesRej.ok, false);
  assert.equal(notesRej.recommendation.target, 'module_notes_csv');

  // Fake PNG renamed to .pdf -> rejected by magic signature
  const fakePdfCheck = validateFileForImportTarget({
    fileName: 'syllabus.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1200,
    headerBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    expectedTarget: 'coach_pdf',
  });
  assert.equal(fakePdfCheck.ok, false);
  assert.match(fakePdfCheck.error, /Invalid PDF header signature/i);

  // Valid %PDF- header accepted
  const realPdfCheck = validateFileForImportTarget({
    fileName: 'syllabus.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1200,
    headerBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
    expectedTarget: 'coach_pdf',
  });
  assert.equal(realPdfCheck.ok, true);

  // Curriculum records parser still works cleanly (RFC-4180 quotes)
  const parsedRows = parseSyllabusCsvRecords(
    'Subject,Module,Topic\n"Math, I","Mod 1","Calculus, Limits"\n'
  );
  assert.equal(parsedRows.length, 1);
  assert.equal(parsedRows[0].subject, 'MATH, I');
  assert.equal(parsedRows[0].topic, 'Calculus, Limits');
});

test('isBackupReminderDue triggers only when interval elapsed and not recently dismissed', () => {
  const now = Date.parse('2026-12-26T12:00:00.000Z');
  assert.equal(isBackupReminderDue({ reminderIntervalDays: 0, lastBackupAt: null }, now), false);
  assert.equal(isBackupReminderDue({ reminderIntervalDays: 7, lastBackupAt: null }, now), true);
  assert.equal(
    isBackupReminderDue({ reminderIntervalDays: 7, lastBackupAt: '2026-12-24T12:00:00.000Z' }, now),
    false
  );
  assert.equal(
    isBackupReminderDue({ reminderIntervalDays: 7, lastBackupAt: '2026-12-10T12:00:00.000Z' }, now),
    true
  );
  assert.equal(
    isBackupReminderDue(
      {
        reminderIntervalDays: 7,
        lastBackupAt: '2026-12-10T12:00:00.000Z',
        lastReminderDismissedAt: '2026-12-26T10:00:00.000Z',
      },
      now
    ),
    false
  );
});
