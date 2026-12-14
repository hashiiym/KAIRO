import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeScheduledStudyItems,
  findMatchingClassroomTopic,
  saveSyllabusSchedule,
} from '../src/utils/studySchedule.js';

const base = {
  subject: 'Linear Integrated Circuits',
  module_name: 'Module 1',
  topic: 'Differential amplifier configurations using BJT',
  user_id: 'user-a',
  scheduled_date: '2026-12-14',
};
const syllabus = { ...base, id: 's1' };
const classroom = { ...base, id: 'c1' };

test('syllabus-only and classroom-only dates are visible', () => {
  assert.equal(mergeScheduledStudyItems([], [syllabus])[0].id, 's1');
  assert.equal(mergeScheduledStudyItems([classroom], [])[0].id, 'c1');
});
test('matching topics on the same date use one classroom event', () => {
  const merged = mergeScheduledStudyItems([classroom], [syllabus]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'c1');
});
test('different dates and modules are preserved', () => {
  assert.equal(mergeScheduledStudyItems([classroom], [{ ...syllabus, scheduled_date: '2026-12-15' }]).length, 2);
  assert.equal(mergeScheduledStudyItems([classroom], [{ ...syllabus, module_name: 'Module 2' }]).length, 2);
});
test('clearing a syllabus date removes the event', () => {
  assert.deepEqual(mergeScheduledStudyItems([], [{ ...syllabus, scheduled_date: null }]), []);
});
test('matching classroom navigation works with normalized labels and unscheduled lectures', () => {
  assert.equal(findMatchingClassroomTopic({ ...syllabus, subject: '  LINEAR integrated circuits ' }, [{ ...classroom, scheduled_date: null }]).id, 'c1');
  assert.equal(findMatchingClassroomTopic({ ...syllabus, topic: 'CMRR' }, [classroom]), null);
});
test('different owners are never merged or matched', () => {
  const other = { ...syllabus, user_id: 'user-b' };
  assert.equal(mergeScheduledStudyItems([classroom], [other]).length, 2);
  assert.equal(findMatchingClassroomTopic(other, [classroom]), null);
});
test('equal row IDs from separate tables do not collide', () => {
  const merged = mergeScheduledStudyItems([{ ...classroom, id: 'same' }], [{ ...syllabus, id: 'same', topic: 'CMRR' }]);
  assert.equal(new Set(merged.map(row => row.calendarKey)).size, 2);
});

function fakeClient(result, calls = [], user = { id: 'user-a' }) {
  const query = {
    update(value) { calls.push(['update', value]); return this; },
    eq(key, value) { calls.push([key, value]); return this; },
    select(value) { calls.push(['select', value]); return this; },
    single() { return Promise.resolve(result); },
  };
  return {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from(table) { calls.push(['table', table]); return query; },
  };
}
test('date is verified and updates are restricted to the authenticated owner', async () => {
  const calls = [];
  const client = fakeClient({ data: { id: 's1', scheduled_date: '2026-12-14' } }, calls);
  assert.equal(await saveSyllabusSchedule(client, 's1', '2026-12-14'), '2026-12-14');
  assert.ok(calls.some(([key, value]) => key === 'user_id' && value === 'user-a'));
  assert.ok(calls.some(([key, value]) => key === 'id' && value === 's1'));
});
test('clearing persists null', async () => {
  assert.equal(await saveSyllabusSchedule(fakeClient({ data: { id: 's1', scheduled_date: null } }), 's1', null), null);
});
test('database errors, missing rows and anonymous requests are rejected', async () => {
  await assert.rejects(saveSyllabusSchedule(fakeClient({ error: { message: 'RLS denied' } }), 's1', '2026-12-14'));
  await assert.rejects(saveSyllabusSchedule(fakeClient({ data: null }), 's1', '2026-12-14'));
  await assert.rejects(saveSyllabusSchedule(fakeClient({}, [], null), 's1', '2026-12-14'));
});
