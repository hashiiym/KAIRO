// Calendar integration for the independent syllabus and classroom tables.
function normalizedTopicKey(row) {
  const normalize = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return JSON.stringify([normalize(row?.subject), normalize(row?.module_name), normalize(row?.topic)]);
}

function scheduledDate(row) {
  const date = String(row?.scheduled_date ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

function sameTopic(a,b) {
  return Boolean(a?.subject && a?.module_name && a?.topic && b?.subject && b?.module_name && b?.topic)
    && (!a.user_id || !b.user_id || a.user_id === b.user_id)
    && normalizedTopicKey(a) === normalizedTopicKey(b);
}

export function findMatchingClassroomTopic(item, classroomItems = []) {
  const matches = classroomItems.filter(row => sameTopic(item, row));
  if (matches.length === 1) return matches[0];
  const sameDay = matches.filter(row => scheduledDate(row) === scheduledDate(item));
  return sameDay.length === 1 ? sameDay[0] : null;
}

export function mergeScheduledStudyItems(classroomItems = [], syllabusItems = []) {
  const classes = classroomItems.filter(row => scheduledDate(row));
  const result = classes.map(row => ({ ...row, calendarSource: 'classroom', calendarKey: `classroom:${row.id}` }));
  const includedSyllabus = [];
  for (const row of syllabusItems) {
    const date = scheduledDate(row);
    if (!date) continue;
    // Keep separate dates: a lecture and a study/revision appointment can legitimately differ.
    const duplicate = classes.some(other => scheduledDate(other) === date && sameTopic(row, other))
      || includedSyllabus.some(other => scheduledDate(other) === date && sameTopic(row, other));
    if (duplicate) continue;
    includedSyllabus.push(row);
    result.push({ ...row, calendarSource: 'syllabus', calendarKey: `syllabus:${row.id}` });
  }
  return result;
}

export async function saveSyllabusSchedule(client, itemId, nextDate) {
  const { data: { user } = {}, error: authError } = await client.auth.getUser();
  if (authError || !user?.id) throw new Error('Sign in to save your study schedule.');
  const { data, error } = await client.from('syllabus')
    .update({ scheduled_date: nextDate })
    .eq('id', itemId)
    .eq('user_id', user.id)
    .select('id, scheduled_date')
    .single();
  if (error) throw new Error(error.message || 'Unable to save study date.');
  if (!data || data.id !== itemId || (data.scheduled_date ?? null) !== nextDate) {
    throw new Error('The study date was not saved. Please try again.');
  }
  return data.scheduled_date ?? null;
}
