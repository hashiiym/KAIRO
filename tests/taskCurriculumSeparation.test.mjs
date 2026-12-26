import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, isTaskCsv, parseSyllabusCsvRecords } from '../src/utils/csv.js';

test('task CSV cannot become syllabus subjects and date modules', () => {
  const csv = 'Title,Date,Time,Priority,Category\nComplete remaining projects data filling,2026-12-18,10:00,HIGH,WORK';
  assert.equal(isTaskCsv(parseCsv(csv)), true);
  assert.deepEqual(parseSyllabusCsvRecords(csv), []);
});

test('description-based and headerless task CSVs are rejected', () => {
  for (const csv of [
    'Description,Due Date,Time,Priority\nAdd journals,2026-12-18,12:00,MEDIUM',
    'Update the About Me section,2026-12-18,09:30,HIGH,WORK',
  ]) {
    assert.equal(isTaskCsv(parseCsv(csv)), true);
    assert.deepEqual(parseSyllabusCsvRecords(csv), []);
  }
});

test('explicit curriculum CSVs retain topic title aliases and scheduled dates', () => {
  const csv = 'Subject,Module,Title,Date\nEmbedded C,Pointers,Memory addresses,2026-12-26';
  assert.equal(isTaskCsv(parseCsv(csv)), false);
  const [row] = parseSyllabusCsvRecords(csv);
  assert.equal(row.subject, 'EMBEDDED C');
  assert.equal(row.module_name, 'Pointers');
  assert.equal(row.topic, 'Memory addresses');
  assert.equal(row.scheduled_date, '2026-12-26');
});

test('headerless curriculum CSV remains accepted', () => {
  const csv = 'Embedded C,Pointers,Memory addresses';
  assert.equal(isTaskCsv(parseCsv(csv)), false);
  assert.equal(parseSyllabusCsvRecords(csv).length, 1);
});
