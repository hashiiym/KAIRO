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
  // Attach each same-day source so one checklist entry can update both records.
  return result.map(row => {
    const sourceRows = row.calendarSource === 'classroom'
      ? [{ table: 'classroom', row }, ...syllabusItems.filter(other =>
          scheduledDate(other) === scheduledDate(row) && sameTopic(row, other)
        ).map(other => ({ table: 'syllabus', row: other }))]
      : syllabusItems.filter(other => scheduledDate(other) === scheduledDate(row) &&
          (other.id === row.id || sameTopic(row, other)))
        .map(other => ({ table: 'syllabus', row: other }));
    const studySources = sourceRows.map(({ table, row: source }) => ({
      table, id: source.id, user_id: source.user_id,
      date: scheduledDate(source), completed: Boolean(source.is_learned),
    }));
    return { ...row, studySources, is_learned: studySources.every(source => source.completed) };
  });
}

export function buildStudyTasks(classroomItems, syllabusItems, ownerId) {
  if (!ownerId || ownerId === 'anon') return [];
  const owned = rows => (rows || []).filter(row => row.user_id === ownerId);
  return mergeScheduledStudyItems(owned(classroomItems), owned(syllabusItems)).map(row => ({
    ...row,
    id: 'study:' + row.calendarKey,
    sourceId: row.id,
    title: row.topic,
    date: scheduledDate(row),
    tag: row.calendarSource === 'classroom' ? '#CLASS' : '#SYLLABUS',
    notes: [row.subject, row.module_name].filter(Boolean).join(' · '),
    completed: Boolean(row.is_learned),
    isStudyTask: true,
  }));
}

export async function saveStudyCompletion(client, source, completed) {
  if (!['syllabus', 'classroom'].includes(source?.table) ||
      !source.id || !source.user_id || !source.date || typeof completed !== 'boolean') {
    throw new Error('Invalid study completion request.');
  }
  const { data: { user } = {}, error: authError } = await client.auth.getUser();
  if (authError || !user?.id || user.id !== source.user_id) {
    throw new Error('Sign in to the owning account to update this topic.');
  }
  const { data, error } = await client.from(source.table)
    .update({ is_learned: completed })
    .eq('id', source.id)
    .eq('user_id', user.id)
    .eq('scheduled_date', source.date)
    .select('id, user_id, scheduled_date, is_learned')
    .single();
  if (error || !data || data.id !== source.id || data.user_id !== user.id ||
      data.scheduled_date !== source.date || data.is_learned !== completed) {
    throw new Error(error?.message || 'Topic changed or completion could not be verified.');
  }
  return { ...source, completed };
}

export function applyStudyCompletion(rows, source) {
  return rows.map(row => row.id === source.id && row.user_id === source.user_id &&
    scheduledDate(row) === source.date ? { ...row, is_learned: source.completed } : row);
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

/** Keep calendar source labels consistent with Task Desk, even for merged topics. */
export function studySourceKind(item) {
  const tables = Array.isArray(item?.studySources) && item.studySources.length
    ? item.studySources.map(source => source.table)
    : [item?.calendarSource];
  const classroom = tables.includes('classroom');
  const syllabus = tables.includes('syllabus');
  return classroom && syllabus ? 'both' : syllabus ? 'syllabus' : classroom ? 'classroom' : null;
}

export function studySourceLabel(item, compact = false) {
  const kind = studySourceKind(item);
  if (kind === 'both') return compact ? '[C/S]' : '[CLASS] [SYLLABUS]';
  if (kind === 'syllabus') return compact ? '[SYL]' : '[SYLLABUS]';
  return kind === 'classroom' ? '[CLASS]' : '[STUDY]';
}

export function countStudySources(items) {
  const counts = { classroom: 0, syllabus: 0, both: 0, total: 0 };
  for (const item of items) {
    const kind = studySourceKind(item);
    if (!kind) continue;
    counts[kind]++;
    counts.total++;
  }
  const suffix = counts.both || (counts.classroom && counts.syllabus)
    ? 'C/S' : counts.classroom ? 'C' : counts.syllabus ? 'S' : '';
  const title = [counts.classroom && `${counts.classroom} classroom`,
    counts.syllabus && `${counts.syllabus} syllabus`,
    counts.both && `${counts.both} shared`].filter(Boolean).join(' · ');
  return { ...counts, suffix, title };
}
