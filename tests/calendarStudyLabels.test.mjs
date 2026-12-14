import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudyTasks, studySourceLabel, studySourceKind, countStudySources } from '../src/utils/studySchedule.js';

const syllabus = { id: 's1', subject: 'LIC', module_name: 'Module 1', topic: 'Differential amplifier', scheduled_date: '2026-12-14', user_id: 'u1', is_learned: false };
const classroom = { ...syllabus, id: 'c1' };
const c = buildStudyTasks([classroom], [], 'u1')[0];
const s = buildStudyTasks([], [syllabus], 'u1')[0];
const both = buildStudyTasks([classroom], [syllabus], 'u1')[0];

test('calendar source labels are compact and accurate', () => {
  assert.equal(studySourceLabel(c), '[C]');
  assert.equal(studySourceLabel(s), '[S]');
  assert.equal(studySourceLabel(both), '[C] [S]');
  assert.equal(studySourceLabel({ calendarSource: 'syllabus' }), '[S]');
  assert.equal(studySourceKind({ tag: '#CLASS' }), null);
});

test('calendar counts shared events only once and distinguishes source types', () => {
  assert.equal(countStudySources([both]).total, 1);
  assert.equal(countStudySources([c]).suffix, 'C');
  assert.equal(countStudySources([s]).suffix, 'S');
  const mixed = countStudySources([c, s, both]);
  assert.equal(mixed.total, 3);
  assert.equal(mixed.suffix, 'C/S');
  assert.equal(countStudySources([{ isTask: true }, { isGCal: true }]).total, 0);
});
