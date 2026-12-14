import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudyTasks, mergeScheduledStudyItems, saveStudyCompletion, applyStudyCompletion } from '../src/utils/studySchedule.js';

const syllabus = { id: 's1', subject: 'LIC', module_name: 'Module 1', topic: 'Differential amplifier', user_id: 'u1', scheduled_date: '2026-12-14', is_learned: false, is_revised: true };
const classroom = { ...syllabus, id: 'c1' };

test('both curriculum sources are shown with their labels and dates', () => {
  const s = buildStudyTasks([], [syllabus], 'u1')[0];
  const c = buildStudyTasks([classroom], [], 'u1')[0];
  assert.equal(s.tag, '#SYLLABUS');
  assert.equal(c.tag, '#CLASS');
  assert.equal(s.date, syllabus.scheduled_date);
  assert.equal(s.id, 'study:syllabus:s1');
  assert.equal(s.completed, false);
});

test('same-date match is one task with two source records', () => {
  const rows = buildStudyTasks([classroom], [syllabus], 'u1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].studySources.length, 2);
  assert.equal(rows[0].completed, false);
  assert.equal(buildStudyTasks([classroom], [{ ...syllabus, is_learned: true }], 'u1')[0].completed, false);
  assert.equal(buildStudyTasks([{ ...classroom, is_learned: true }], [{ ...syllabus, is_learned: true }], 'u1')[0].completed, true);
  assert.equal(mergeScheduledStudyItems([classroom], [syllabus]).length, 1);
});

test('different dates stay separate; clearing removes a task', () => {
  assert.equal(buildStudyTasks([classroom], [{ ...syllabus, scheduled_date: '2026-12-15' }], 'u1').length, 2);
  assert.deepEqual(buildStudyTasks([], [{ ...syllabus, scheduled_date: null }], 'u1'), []);
});

test('only rows owned by the current user can be projected', () => {
  assert.equal(buildStudyTasks([classroom], [{ ...syllabus, user_id: 'u2' }], 'u1')[0].studySources.length, 1);
  assert.deepEqual(buildStudyTasks([classroom], [syllabus], 'anon'), []);
  assert.deepEqual(buildStudyTasks([], [syllabus], 'u2'), []);
});

function fakeClient(response, calls = [], user = { id: 'u1' }) {
  const query = {
    update(v) { calls.push(['update', v]); return this; },
    eq(k, v) { calls.push([k, v]); return this; },
    select(v) { calls.push(['select', v]); return this; },
    single() { return Promise.resolve(response); },
  };
  return { auth: { getUser: async () => ({ data: { user } }) }, from(v) { calls.push(['table', v]); return query; } };
}

test('completion and undo are verified by database result and scoped to source, owner, date', async () => {
  const source = buildStudyTasks([], [syllabus], 'u1')[0].studySources[0];
  const calls = [];
  const row = { id: 's1', user_id: 'u1', scheduled_date: syllabus.scheduled_date };
  const saved = await saveStudyCompletion(fakeClient({ data: { ...row, is_learned: true } }, calls), source, true);
  assert.ok(calls.some(([k, v]) => k === 'table' && v === 'syllabus'));
  assert.ok(calls.some(([k, v]) => k === 'user_id' && v === 'u1'));
  assert.ok(calls.some(([k, v]) => k === 'scheduled_date' && v === syllabus.scheduled_date));
  const [updated] = applyStudyCompletion([syllabus], saved);
  assert.equal(updated.is_learned, true);
  assert.equal(updated.is_revised, true);
  assert.equal(updated.scheduled_date, syllabus.scheduled_date);
  const undone = await saveStudyCompletion(fakeClient({ data: { ...row, is_learned: false } }), source, false);
  assert.equal(applyStudyCompletion([updated], undone)[0].is_learned, false);
  assert.equal(applyStudyCompletion([{ ...syllabus, scheduled_date: '2026-12-15' }], saved)[0].is_learned, false);
});

test('unauthorized, stale, and failed writes are rejected', async () => {
  const source = buildStudyTasks([], [syllabus], 'u1')[0].studySources[0];
  await assert.rejects(saveStudyCompletion(fakeClient({ error: { message: 'RLS denied' } }), source, true));
  await assert.rejects(saveStudyCompletion(fakeClient({ data: null }), source, true));
  await assert.rejects(saveStudyCompletion(fakeClient({}, [], { id: 'u2' }), source, true));
  await assert.rejects(saveStudyCompletion(fakeClient({}), { ...source, table: 'tasks' }, true));
});
