import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Trash2,
  Edit3,
  Search,
  Download,
  CheckSquare,
  FileUp,
  Filter,
  MoreHorizontal,
  ChevronRight,
  ChevronDown,
  Plus,
  Tag,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { sound } from './utils/audio';
import { storage, supabase } from './utils/storage';
import ProgressBar from './components/ui/ProgressBar';
import DropdownMenu from './components/ui/DropdownMenu';
import EmptyState from './components/ui/EmptyState';
import RetroButton from './components/ui/RetroButton';
import Tabs from './components/ui/Tabs';

export const normalizeTag = (t) =>
  t ? (t.startsWith('#') ? t.toUpperCase() : `#${t.toUpperCase()}`) : '#WORK';

const TAG_OPTIONS = ['#WORK', '#DEV', '#LIFE', '#HEALTH', '#RETRO', '#URGENT', '#CSV'];

const PRIORITY_ORDER = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export default function TaskDesk({
  tasks: initialTasks = [],
  onImportTasks,
  onUpdateTask,
  onDeleteTask,
  onClearCompleted,
  onEditTask,
  onOpenEdit,
  onNewTask,
  selectedCategory,
  onSelectCategory,
  currentFilter: propCurrentFilter,
  selectedTag: propSelectedTag,
  activeFilter: propActiveFilter,
  onSelectFilter,
  onSelectTag,
}) {
  const editHandler = onEditTask || onOpenEdit;

  const [tasks, setTasks] = useState(initialTasks || []);
  useEffect(() => {
    setTasks(initialTasks || []);
  }, [initialTasks]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState(() => {
    const init = propSelectedTag || propCurrentFilter || propActiveFilter || selectedCategory;
    return init ? (init === 'ALL' || init === '#ALL' ? '#ALL' : normalizeTag(init)) : '#ALL';
  });

  useEffect(() => {
    const incoming = propSelectedTag || propCurrentFilter || propActiveFilter || selectedCategory;
    if (incoming !== undefined) {
      setSelectedTag(incoming === 'ALL' || incoming === '#ALL' ? '#ALL' : normalizeTag(incoming));
    }
  }, [propSelectedTag, propCurrentFilter, propActiveFilter, selectedCategory]);

  const [viewFilter, setViewFilter] = useState('all'); // 'all' | 'today' | 'upcoming' | 'overdue'
  const [showCompleted, setShowCompleted] = useState(false); // Collapsed by default
  const [authUser, setAuthUser] = useState(null);
  const [csvStatusMessage, setCsvStatusMessage] = useState('');
  const fileInputRef = useRef(null);

  const allAvailableTags = useMemo(() => {
    const customTags = tasks.map((t) => normalizeTag(t.tag)).filter(Boolean);
    const presetTags = TAG_OPTIONS.map((t) => normalizeTag(t));
    return Array.from(new Set([...presetTags, ...customTags]));
  }, [tasks]);

  const fetchTasks = async (userId) => {
    if (!supabase) return;
    try {
      let uid = userId || authUser?.id;
      if (!uid) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        uid = session?.user?.id;
      }

      let query = supabase.from('tasks').select('*');
      if (uid) {
        query = query.eq('user_id', uid);
      }

      const { data, error } = await query.order('createdAt', { ascending: false });
      if (error) {
        console.error('Supabase fetch tasks error:', error);
        return;
      }

      const mappedTasks = (data || []).map((item) => ({
        ...item,
        title: item.title,
        tag: normalizeTag(item.tag),
      }));

      setTasks(mappedTasks);
      storage.saveTasks(mappedTasks);
    } catch (err) {
      console.error('Failed to fetch tasks from Supabase:', err);
    }
  };

  useEffect(() => {
    fetchTasks();
    if (!supabase) return;

    supabase.auth.getSession().then(({ data: { session } }) => {
      const currentUser = session?.user || null;
      setAuthUser(currentUser);
      if (currentUser?.id) fetchTasks(currentUser.id);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user || null;
      setAuthUser(currentUser);
      if (currentUser?.id) fetchTasks(currentUser.id);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  const handleTriggerCsvInput = () => {
    sound.playClick();
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileUpload = async (e) => {
    const file = e?.target?.files?.[0] || (e instanceof File ? e : null);
    if (!file) return;

    let userId = authUser?.id;
    if (supabase && !userId) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      userId = session?.user?.id;
    }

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
          setCsvStatusMessage('CSV file is empty.');
          return;
        }

        const todayStr = new Date().toISOString().split('T')[0];
        const newTasks = [];

        let headerColMap = null;
        if (lines.length > 0) {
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
                (c) => c.includes('cat') || c.includes('tag') || c.includes('course') || c.includes('subject')
              ),
            };
          }
        }

        const customFallbackCategory = normalizeTag(
          selectedTag && selectedTag !== '#ALL' ? selectedTag : 'WORK'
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

        if (newTasks.length > 0) {
          sound.playAdd();
          if (supabase && userId) {
            try {
              const { error } = await supabase.from('tasks').insert(newTasks);
              if (error) console.error('Supabase CSV insert error:', error);
            } catch (err) {
              console.error('Supabase CSV insert failed:', err);
            }
            await fetchTasks(userId);
          } else {
            setTasks((prev) => {
              const prevIds = new Set(prev.map((t) => t.id));
              const filteredNew = newTasks.filter((t) => !prevIds.has(t.id));
              const combined = [...filteredNew, ...prev];
              storage.saveTasks(combined);
              return combined;
            });
            onImportTasks?.(newTasks);
          }

          setCsvStatusMessage(`Imported ${newTasks.length} tasks (${newTasks[0].tag}).`);
          setTimeout(() => setCsvStatusMessage(''), 5000);
        } else {
          setCsvStatusMessage('No valid task rows found in CSV.');
        }
      } catch (err) {
        console.error('CSV parse error:', err);
        setCsvStatusMessage('Error parsing CSV file format.');
      }
    };

    reader.readAsText(file);
  };

  const handleRetagCsvTasks = async () => {
    const targetTag = prompt(
      'Enter category tag for #CSV tasks (e.g. PCECT303, STUDY, WORK):',
      selectedTag && selectedTag !== '#ALL' ? selectedTag : 'STUDY'
    );
    if (!targetTag || !targetTag.trim()) return;
    const cleanTag = normalizeTag(targetTag.trim());

    const tasksToRetag =
      selectedTag !== '#ALL' && selectedTag !== 'ALL'
        ? tasks.filter((t) => normalizeTag(t.tag) === normalizeTag(selectedTag))
        : tasks.filter((t) => normalizeTag(t.tag) === '#CSV');

    if (tasksToRetag.length === 0) {
      alert(`No tasks found with tag ${selectedTag !== '#ALL' ? selectedTag : '#CSV'}.`);
      return;
    }

    sound.playAdd();
    if (supabase) {
      try {
        const ids = tasksToRetag.map((t) => t.id);
        await supabase.from('tasks').update({ tag: cleanTag }).in('id', ids);
      } catch (e) {
        console.error('Failed to update tags in Supabase:', e);
      }
    }

    setTasks((prev) => {
      const updated = prev.map((t) =>
        tasksToRetag.some((r) => r.id === t.id) ? { ...t, tag: cleanTag } : t
      );
      storage.saveTasks(updated);
      return updated;
    });

    tasksToRetag.forEach((t) => onUpdateTask?.(t.id, { tag: cleanTag }));
    setSelectedTag(cleanTag);
    setCsvStatusMessage(`Retagged ${tasksToRetag.length} tasks to ${cleanTag}.`);
    setTimeout(() => setCsvStatusMessage(''), 5000);
  };

  const handleWipeTasks = async () => {
    const confirmed = window.confirm('Wipe all tasks? This action cannot be undone.');
    if (!confirmed) return;

    sound.playDelete();
    let userId = authUser?.id;
    if (supabase && !userId) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        userId = session?.user?.id;
      } catch {}
    }

    if (supabase && userId) {
      try {
        const { error } = await supabase.from('tasks').delete().eq('user_id', userId);
        if (error) {
          alert('Failed to wipe tasks from database: ' + error.message);
          return;
        }
      } catch {
        alert('Failed to wipe tasks from database.');
        return;
      }
    }

    setTasks([]);
    storage.saveTasks([]);
    onImportTasks?.([]);
    setCsvStatusMessage('All tasks wiped.');
    setTimeout(() => setCsvStatusMessage(''), 5000);
  };

  const handleToggle = async (task) => {
    const nextCompleted = !task.completed;
    if (nextCompleted) {
      sound.playComplete();
      const pendingOthers = tasks.filter((t) => t.id !== task.id && !t.completed);
      if (pendingOthers.length === 0) {
        sound.playCelebration();
        confetti({
          particleCount: 45,
          spread: 60,
          origin: { y: 0.8 },
          colors: ['#4B607F', '#F3701E', '#F7F0E8', '#1B1B1B'],
        });
      }
    } else {
      sound.playClick();
    }

    if (supabase) {
      try {
        await supabase.from('tasks').update({ completed: nextCompleted }).eq('id', task.id);
      } catch (err) {
        console.error('Supabase update failed:', err);
      }
    }

    onUpdateTask?.(task.id, { completed: nextCompleted });
  };

  const handleDelete = async (id, e) => {
    if (e) e.stopPropagation();
    const confirmed = window.confirm('Delete this task?');
    if (!confirmed) return;

    sound.playDelete();
    if (supabase) {
      try {
        await supabase.from('tasks').delete().eq('id', id);
      } catch (err) {
        console.error('Supabase delete failed:', err);
      }
    }
    onDeleteTask?.(id);
  };

  const handleExportJson = () => {
    sound.playClick();
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(tasks, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    const todayStr = new Date().toISOString().split('T')[0];
    downloadAnchor.setAttribute('download', `kairo_tasks_${todayStr}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleTagSelect = (tag) => {
    setSelectedTag(tag);
    onSelectFilter?.(tag);
    onSelectTag?.(tag);
    onSelectCategory?.(tag);
  };

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (selectedTag && selectedTag !== '#ALL' && selectedTag !== 'ALL') {
        if (normalizeTag(task.tag) !== normalizeTag(selectedTag)) return false;
      }

      if (viewFilter === 'today' && task.date !== todayStr) return false;
      if (viewFilter === 'upcoming' && task.date <= todayStr) return false;
      if (viewFilter === 'overdue' && (task.date >= todayStr || task.completed)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = (task.title || '').toLowerCase().includes(q);
        const matchNotes = (task.notes || '').toLowerCase().includes(q);
        const matchTag = (task.tag || '').toLowerCase().includes(q);
        if (!matchTitle && !matchNotes && !matchTag) return false;
      }
      return true;
    });
  }, [tasks, selectedTag, viewFilter, searchQuery, todayStr]);

  const sortedTasks = useMemo(() => {
    return [...filteredTasks].sort((a, b) => {
      const dateA = a.date || '';
      const dateB = b.date || '';
      if (dateA !== dateB) return dateA.localeCompare(dateB);

      const rankA = PRIORITY_ORDER[(a.priority || '').toUpperCase()] || 0;
      const rankB = PRIORITY_ORDER[(b.priority || '').toUpperCase()] || 0;
      if (rankA !== rankB) return rankB - rankA;

      return (a.time || '00:00').localeCompare(b.time || '00:00');
    });
  }, [filteredTasks]);

  const pendingTasks = useMemo(() => sortedTasks.filter((t) => !t.completed), [sortedTasks]);
  const completedTasks = useMemo(() => sortedTasks.filter((t) => t.completed), [sortedTasks]);

  const stats = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const pending = total - completed;
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, pending, percentage };
  }, [tasks]);

  const renderTaskCard = (task) => {
    const isToday = task.date === todayStr;
    const isOverdue = task.date < todayStr && !task.completed;
    const priorityUpper = (task.priority || 'MEDIUM').toUpperCase();

    const priorityStripe =
      priorityUpper === 'HIGH'
        ? 'border-l-4 border-l-[var(--kairo-accent)]'
        : priorityUpper === 'MEDIUM'
          ? 'border-l-4 border-l-[var(--kairo-primary)]'
          : 'border-l-4 border-l-[var(--kairo-border-subtle)]';

    const priorityDot =
      priorityUpper === 'HIGH'
        ? 'text-[var(--kairo-accent)] font-bold'
        : priorityUpper === 'MEDIUM'
          ? 'text-[var(--kairo-primary)] font-semibold'
          : 'text-[var(--kairo-muted)]';

    const metaParts = [
      isToday ? 'Today' : isOverdue ? `Overdue (${task.date})` : task.date || 'No date',
      task.time || null,
      task.tag ? (task.tag.startsWith('#') ? task.tag : `#${task.tag}`) : null,
      priorityUpper,
    ].filter(Boolean);

    return (
      <div
        key={task.id}
        className={`border border-[var(--kairo-border-subtle)] ${priorityStripe} bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 flex items-start gap-3 transition-colors duration-150 hover:border-[var(--kairo-border-strong)] ${
          task.completed ? 'opacity-65' : ''
        }`}
      >
        {/* Accessible Checkbox */}
        <button
          type="button"
          onClick={() => handleToggle(task)}
          className={`mt-0.5 w-4 h-4 border-[1.5px] rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer transition-colors duration-150 ${
            task.completed
              ? 'bg-[var(--kairo-primary)] border-[var(--kairo-border-strong)] text-[var(--kairo-primary-fg)]'
              : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-strong)] hover:bg-[var(--kairo-bg)]'
          }`}
          aria-label={task.completed ? `Mark "${task.title}" pending` : `Complete "${task.title}"`}
        >
          {task.completed && <span className="text-[10px] font-bold leading-none">✓</span>}
        </button>

        {/* Readable Title + Single Compact Metadata Line */}
        <div className="flex-1 min-w-0">
          <div
            className={`text-sm font-mono font-semibold leading-snug break-words ${
              task.completed ? 'line-through text-[var(--kairo-muted)]' : 'text-[var(--kairo-fg)]'
            }`}
          >
            {task.title}
          </div>

          <div className="mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-mono text-[var(--kairo-muted)]">
            <span className={isOverdue ? 'text-[var(--kairo-accent)] font-bold' : isToday ? 'text-[var(--kairo-fg)] font-semibold' : ''}>
              {metaParts[0]}
            </span>
            {metaParts.slice(1, -1).map((part, i) => (
              <React.Fragment key={i}>
                <span aria-hidden="true">·</span>
                <span>{part}</span>
              </React.Fragment>
            ))}
            <span aria-hidden="true">·</span>
            <span className={priorityDot}>{priorityUpper}</span>
          </div>

          {task.notes && (
            <p className="mt-1 text-[11px] font-mono text-[var(--kairo-muted)] truncate">
              {task.notes}
            </p>
          )}
        </div>

        {/* Overflow Action Menu (Edit / Delete) */}
        <DropdownMenu
          align="right"
          widthClass="w-40"
          trigger={({ toggle, isOpen }) => (
            <button
              type="button"
              onClick={toggle}
              aria-label={`Task actions for ${task.title}`}
              aria-expanded={isOpen}
              className="p-1 border border-transparent hover:border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer shrink-0"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          )}
        >
          {({ close }) => (
            <>
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  close();
                  editHandler?.(task);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Task</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  close();
                  handleDelete(task.id, e);
                }}
                className="w-full text-left px-3 py-1.5 text-[var(--kairo-danger)] hover:bg-[var(--kairo-danger)] hover:text-white flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </>
          )}
        </DropdownMenu>
      </div>
    );
  };

  return (
    <div className="space-y-4 font-mono">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        onChange={handleFileUpload}
        className="hidden"
      />

      {csvStatusMessage && (
        <div className="px-3 py-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-xs font-semibold flex items-center justify-between gap-2">
          <span>{csvStatusMessage}</span>
          <button
            type="button"
            onClick={() => setCsvStatusMessage('')}
            className="text-[11px] text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Clean Progress Summary */}
      <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3">
        <ProgressBar
          value={stats.percentage}
          tone="primary"
          label={`${stats.percentage}% complete`}
          meta={`${stats.completed}/${stats.total} done · ${stats.pending} pending`}
        />
      </div>

      {/* Simplified Status Tabs + Filter Popover + Search + Data Menu */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            size="sm"
            value={viewFilter}
            onChange={setViewFilter}
            items={[
              { id: 'all', label: 'All' },
              { id: 'today', label: 'Today' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'overdue', label: 'Overdue' },
            ]}
          />

          <div className="flex items-center gap-1.5">
            {/* Category / Tag Filter Popover */}
            <DropdownMenu
              align="right"
              widthClass="w-52"
              trigger={({ toggle, isOpen }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={isOpen}
                  className={`h-8 px-2.5 border rounded-[var(--kairo-radius)] text-xs font-mono font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 ${
                    selectedTag !== '#ALL'
                      ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                      : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>{selectedTag === '#ALL' ? 'Tag: All' : selectedTag}</span>
                  <ChevronDown className="w-3 h-3 opacity-75" />
                </button>
              )}
            >
              {({ close }) => (
                <div className="max-h-64 overflow-y-auto">
                  <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                    Filter by tag
                  </div>
                  {['#ALL', ...allAvailableTags].map((tag) => {
                    const normalized = tag === '#ALL' ? '#ALL' : normalizeTag(tag);
                    const isSelected = selectedTag === normalized;
                    return (
                      <button
                        key={normalized}
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          handleTagSelect(normalized);
                          close();
                        }}
                        className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] cursor-pointer ${
                          isSelected ? 'font-bold' : ''
                        }`}
                      >
                        <span>{normalized === '#ALL' ? 'All Tags' : normalized}</span>
                        <span>{isSelected ? '✓' : ''}</span>
                      </button>
                    );
                  })}

                  {tasks.some((t) => normalizeTag(t.tag) === '#CSV') && (
                    <>
                      <div className="border-t border-[var(--kairo-border-subtle)] my-1" />
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          handleRetagCsvTasks();
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-accent)] hover:text-[var(--kairo-accent-fg)] flex items-center gap-1.5 font-semibold cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span>Retag #CSV tasks…</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </DropdownMenu>

            {/* Task Desk Data Overflow Menu (CSV / JSON / Wipe) */}
            <DropdownMenu
              align="right"
              widthClass="w-52"
              trigger={({ toggle, isOpen }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-label="Task data actions"
                  aria-expanded={isOpen}
                  className="h-8 w-8 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer"
                  title="Import CSV, Export JSON, or Wipe Data"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      handleTriggerCsvInput();
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    <span>Import CSV…</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      handleExportJson();
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON</span>
                  </button>
                  {stats.completed > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        sound.playDelete();
                        close();
                        onClearCompleted?.();
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Clear Completed ({stats.completed})</span>
                    </button>
                  )}
                  <div className="border-t border-[var(--kairo-border-subtle)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      handleWipeTasks();
                    }}
                    className="w-full text-left px-3 py-1.5 text-[var(--kairo-danger)] hover:bg-[var(--kairo-danger)] hover:text-white flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Wipe All Tasks…</span>
                  </button>
                </>
              )}
            </DropdownMenu>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--kairo-muted)]" />
          <input
            type="text"
            placeholder="Search tasks by title, tag, or notes…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search tasks"
            className="w-full border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] pl-8 pr-3 py-1.5 text-xs sm:text-sm bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] outline-none placeholder:text-[var(--kairo-muted)]"
          />
        </div>
      </div>

      {/* Pending Task List */}
      <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
        {pendingTasks.length === 0 && completedTasks.length === 0 ? (
          <EmptyState
            icon={<CheckSquare className="w-8 h-8" />}
            title="No tasks match this view"
            description="Create a task to plan your day, or import an existing schedule from CSV via the actions menu."
            actions={
              onNewTask && (
                <RetroButton variant="accent" size="sm" onClick={onNewTask}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Task</span>
                </RetroButton>
              )
            }
          />
        ) : pendingTasks.length === 0 ? (
          <div className="p-4 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-center text-xs text-[var(--kairo-muted)]">
            All matching tasks are completed. Expand completed tasks below to review.
          </div>
        ) : (
          pendingTasks.map(renderTaskCard)
        )}

        {/* Collapsible Completed Tasks Section (collapsed by default) */}
        {completedTasks.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setShowCompleted((prev) => !prev);
              }}
              aria-expanded={showCompleted}
              className="w-full flex items-center justify-between px-3 py-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-xs font-semibold text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                {showCompleted ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Completed ({completedTasks.length})</span>
              </span>
              <span className="text-[10px] font-mono">
                {showCompleted ? 'Hide' : 'Show'}
              </span>
            </button>

            {showCompleted && <div className="mt-2 space-y-2">{completedTasks.map(renderTaskCard)}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
