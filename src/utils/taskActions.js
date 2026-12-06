import { sound } from './audio';
import { storage, supabase, normalizeTag } from './storage';

/**
 * Parses a CSV File object and imports task rows into Supabase + local storage.
 */
export function importTasksCsvFile(file, { fallbackTag = '#WORK', onComplete, onError } = {}) {
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const text = event.target?.result;
      if (!text || typeof text !== 'string') return;

      const lines = text
        .split(/\r\n|\n|\r/)
        .map((line) => line.trim())
        .filter(Boolean);

      if (lines.length === 0) {
        onError?.('CSV file is empty.');
        return;
      }

      let userId = null;
      if (supabase) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          userId = session?.user?.id || null;
        } catch {}
      }

      const todayStr = new Date().toISOString().split('T')[0];
      const newTasks = [];

      let headerColMap = null;
      const firstLineCols = lines[0]
        .split(',')
        .map((c) => c.trim().toLowerCase().replace(/^["']|["']$/g, ''));
      if (firstLineCols.some((c) => c.includes('desc') || c.includes('title') || c.includes('task'))) {
        headerColMap = {
          desc: firstLineCols.findIndex(
            (c) => c.includes('desc') || c.includes('title') || c.includes('task')
          ),
          date: firstLineCols.findIndex((c) => c.includes('date')),
          time: firstLineCols.findIndex((c) => c.includes('time')),
          priority: firstLineCols.findIndex((c) => c.includes('prior')),
          category: firstLineCols.findIndex(
            (c) =>
              c.includes('cat') ||
              c.includes('tag') ||
              c.includes('course') ||
              c.includes('subject')
          ),
        };
      }

      const customFallbackCategory = normalizeTag(
        fallbackTag && fallbackTag !== '#ALL' ? fallbackTag : 'WORK'
      );

      lines.forEach((line, index) => {
        const [description, date, time, priority, category] = line
          .split(',')
          .map((col) => col.trim().replace(/^["']|["']$/g, ''));

        if (!description) return;
        if (
          index === 0 &&
          (description.toLowerCase().includes('description') ||
            description.toLowerCase().includes('title') ||
            description.toLowerCase().includes('task'))
        ) {
          return;
        }

        let rowCategory = category;
        if ((!rowCategory || !rowCategory.trim()) && headerColMap && headerColMap.category !== -1) {
          const rawCols = line.split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
          rowCategory = rawCols[headerColMap.category];
        }

        let formattedDate = date || todayStr;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(formattedDate)) {
          const parsed = new Date(formattedDate);
          formattedDate = !isNaN(parsed.getTime()) ? parsed.toISOString().split('T')[0] : todayStr;
        }

        let formattedTime = time || '10:00';
        if (!/^\d{1,2}:\d{2}$/.test(formattedTime)) formattedTime = '10:00';
        if (formattedTime.length === 4) formattedTime = '0' + formattedTime;

        const rawPriority = (priority || 'MEDIUM').toUpperCase();
        let formattedPriority = 'MEDIUM';
        if (rawPriority.includes('HIGH') || rawPriority.includes('1') || rawPriority.includes('!')) {
          formattedPriority = 'HIGH';
        } else if (rawPriority.includes('LOW') || rawPriority.includes('3')) {
          formattedPriority = 'LOW';
        }

        const appliedTag = normalizeTag(rowCategory || customFallbackCategory);

        newTasks.push({
          id: 'task-csv-' + Date.now() + '-' + index + '-' + Math.random().toString(36).substr(2, 4),
          title: description,
          tag: appliedTag,
          date: formattedDate,
          time: formattedTime,
          priority: formattedPriority,
          completed: false,
          user_id: userId || null,
          notes: 'Imported from CSV',
          reminder: '15m',
          createdAt: Date.now() + index,
        });
      });

      if (newTasks.length === 0) {
        onError?.('No valid task rows found in CSV.');
        return;
      }

      sound.playAdd();

      if (supabase && userId) {
        try {
          const { error } = await supabase.from('tasks').insert(newTasks);
          if (error) console.error('Supabase CSV insert error:', error);
        } catch (err) {
          console.error('Supabase CSV insert failed:', err);
        }
      }

      const existing = storage.getTasks() || [];
      const existingIds = new Set(existing.map((t) => t.id));
      const uniqueNew = newTasks.filter((t) => !existingIds.has(t.id));
      const combined = [...uniqueNew, ...existing];
      storage.saveTasks(combined);

      onComplete?.(newTasks, combined);
    } catch (err) {
      console.error('CSV parse error:', err);
      onError?.('Error parsing CSV file format.');
    }
  };

  reader.readAsText(file);
}

/**
 * Exports current tasks as a JSON download.
 */
export function exportTasksToJson(tasksList) {
  sound.playClick();
  const list = Array.isArray(tasksList) ? tasksList : storage.getTasks() || [];
  const dataStr =
    'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(list, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  const todayStr = new Date().toISOString().split('T')[0];
  downloadAnchor.setAttribute('download', `kairo_tasks_${todayStr}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

/**
 * Confirms and wipes all tasks from Supabase and local storage.
 */
export async function wipeAllUserTasks() {
  const confirmed = window.confirm('Wipe all tasks? This action cannot be undone.');
  if (!confirmed) return false;

  sound.playDelete();

  if (supabase) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (userId) {
        const { error } = await supabase.from('tasks').delete().eq('user_id', userId);
        if (error) {
          alert('Failed to wipe tasks from database: ' + error.message);
          return false;
        }
      }
    } catch {
      alert('Failed to wipe tasks from database.');
      return false;
    }
  }

  storage.saveTasks([]);
  return true;
}
