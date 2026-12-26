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
import { requireAuthenticatedUser } from './utils/authGuard';
import { importTasksCsvFile, exportTasksToJson, wipeAllUserTasks } from './utils/taskActions';
import ProgressBar from './components/ui/ProgressBar';
import DropdownMenu from './components/ui/DropdownMenu';
import EmptyState from './components/ui/EmptyState';
import RetroButton from './components/ui/RetroButton';
import Tabs from './components/ui/Tabs';
import TaskPlansView from './components/TaskPlansView';
import ImportDropModal from './components/ImportDropModal';
import ConfirmDestructiveModal from './components/ConfirmDestructiveModal';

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
  taskSeries = [],
  onTaskSeriesChange,
  onNewPlan,
  onRequestImportCsv = null,
  onRequestWipeTasks = null,
  authUserId = 'anon',
  studyTasks = [],
  onToggleStudyTask,
  onOpenStudyTask,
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
  focusedPlanTarget = null,
  weakConcepts = [],
  onAskKaiAboutPlan = null,
}) {
  const editHandler = onEditTask || onOpenEdit;

  // Study rows are derived views only; never send them to ordinary task storage.
  const [regularTasks, setTasks] = useState(initialTasks || []);
  const [deskSection, setDeskSection] = useState(() =>
    focusedPlanTarget?.seriesId ? 'plans' : 'tasks'
  );
  useEffect(() => {
    if (focusedPlanTarget?.seriesId) {
      setDeskSection('plans');
    }
  }, [focusedPlanTarget?.seriesId, focusedPlanTarget?.nonce]);
  useEffect(() => {
    setTasks(initialTasks || []);
  }, [initialTasks]);
  const tasks = useMemo(() => [...regularTasks, ...studyTasks], [regularTasks, studyTasks]);
  const pendingStudyRef = useRef(new Set());
  const [pendingStudyIds, setPendingStudyIds] = useState(() => new Set());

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
  const [csvStatusMessage, setCsvStatusMessage] = useState('');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isWipeConfirmOpen, setIsWipeConfirmOpen] = useState(false);
  const fileInputRef = useRef(null);

  const allAvailableTags = useMemo(() => {
    const customTags = tasks.flatMap(t => t.isStudyTask ? t.studySources.map(source => source.table === 'classroom' ? '#CLASS' : '#SYLLABUS') : [normalizeTag(t.tag)]).filter(Boolean);
    const presetTags = TAG_OPTIONS.map((t) => normalizeTag(t));
    return Array.from(new Set([...presetTags, ...customTags]));
  }, [tasks]);

  // Task state comes from the shared storage manager via App props.
  const handleTriggerCsvInput = () => {
    sound.playClick();
    if (onRequestImportCsv) {
      onRequestImportCsv();
      return;
    }
    setIsImportModalOpen(true);
  };

  const handleFileUpload = (e) => {
    const file = e?.target?.files?.[0] || (e instanceof File ? e : null);
    if (!file) return;

    importTasksCsvFile(file, {
      fallbackTag: selectedTag,
      onComplete: (newTasks, combined) => {
        setTasks(combined);
        setCsvStatusMessage(`Imported ${newTasks.length} tasks (${newTasks[0].tag}).`);
        setTimeout(() => setCsvStatusMessage(''), 5000);
      },
      onError: (msg) => setCsvStatusMessage(msg),
    });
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
        ? regularTasks.filter((t) => normalizeTag(t.tag) === normalizeTag(selectedTag))
        : regularTasks.filter((t) => normalizeTag(t.tag) === '#CSV');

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

  const handleWipeTasks = () => {
    if (onRequestWipeTasks) {
      onRequestWipeTasks();
      return;
    }
    setIsWipeConfirmOpen(true);
  };

  const executeStandaloneWipeTasks = async () => {
    const wiped = await wipeAllUserTasks({ skipConfirm: true });
    if (!wiped) return false;

    setTasks([]);
    onImportTasks?.([]);
    setCsvStatusMessage('All tasks wiped.');
    setTimeout(() => setCsvStatusMessage(''), 5000);
    return true;
  };

  const handleToggle = async (task) => {
    const nextCompleted = !task.completed;
    if (task.isStudyTask) {
      if (pendingStudyRef.current.has(task.id)) return;
      pendingStudyRef.current.add(task.id);
      setPendingStudyIds(new Set(pendingStudyRef.current));
      try {
        if (await onToggleStudyTask?.(task, nextCompleted)) {
          if (nextCompleted) sound.playComplete(); else sound.playClick();
        }
      } finally {
        pendingStudyRef.current.delete(task.id);
        setPendingStudyIds(new Set(pendingStudyRef.current));
      }
      return;
    }

    try {
      await requireAuthenticatedUser(supabase, 'update task status');
    } catch {
      return;
    }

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

    await onUpdateTask?.(task.id, { completed: nextCompleted });
  };

  const handleDelete = async (id, e) => {
    if (e) e.stopPropagation();
    try {
      await requireAuthenticatedUser(supabase, 'delete tasks');
    } catch {
      return;
    }
    const confirmed = window.confirm('Delete this task?');
    if (!confirmed) return;

    sound.playDelete();
    onDeleteTask?.(id);
  };

  const handleExportJson = () => exportTasksToJson(regularTasks);

  const handleTagSelect = (tag) => {
    setSelectedTag(tag);
    onSelectFilter?.(tag);
    onSelectTag?.(tag);
    onSelectCategory?.(tag);
  };

  const now = new Date();
  const todayStr = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (selectedTag && selectedTag !== '#ALL' && selectedTag !== 'ALL') {
        const matches = task.isStudyTask
          ? task.studySources.some(source => normalizeTag(source.table === 'classroom' ? '#CLASS' : '#SYLLABUS') === normalizeTag(selectedTag))
          : normalizeTag(task.tag) === normalizeTag(selectedTag);
        if (!matches) return false;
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
        {/* Accessible Checkbox (40px touch area on mobile, crisp 16px square visual) */}
        <button
          type="button"
          onClick={() => handleToggle(task)}
          disabled={pendingStudyIds.has(task.id)}
          aria-busy={pendingStudyIds.has(task.id)}
          className="min-w-[40px] min-h-[40px] -m-2.5 md:m-0 md:min-w-0 md:min-h-0 md:mt-0.5 md:w-4 md:h-4 flex items-center justify-center shrink-0 cursor-pointer group"
          aria-label={task.completed ? `Mark "${task.title}" pending` : `Complete "${task.title}"`}
        >
          <span
            className={`w-5 h-5 md:w-4 md:h-4 border-[1.5px] rounded-[2px] flex items-center justify-center transition-colors duration-150 ${
              task.completed
                ? 'bg-[var(--kairo-primary)] border-[var(--kairo-border-strong)] text-[var(--kairo-primary-fg)]'
                : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-strong)] group-hover:bg-[var(--kairo-bg)]'
            }`}
          >
            {task.completed && <span className="text-[10px] font-bold leading-none">✓</span>}
          </span>
        </button>

        {/* Readable Title + Single Compact Metadata Line */}
        <div className="flex-1 min-w-0">
          <div
            className={`text-sm font-mono font-semibold leading-snug break-words ${
              task.completed ? 'line-through text-[var(--kairo-muted)]' : 'text-[var(--kairo-fg)]'
            }`}
          >
            {task.isStudyTask && (
              <span className="inline-block align-middle mr-1.5 px-1 py-0.5 text-[9px] leading-none font-bold bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[2px]">
                {task.studySources.some(source => source.table === 'classroom') && '[CLASS]'}
                {task.studySources.some(source => source.table === 'classroom') && task.studySources.some(source => source.table === 'syllabus') && ' '}
                {task.studySources.some(source => source.table === 'syllabus') && '[SYLLABUS]'}
              </span>
            )}
            {task.title}
          </div>

          <div className="mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-mono text-[var(--kairo-muted)]">
            <span className={isOverdue ? 'text-[var(--kairo-accent)] font-bold' : isToday ? 'text-[var(--kairo-fg)] font-semibold' : ''}>
              {metaParts[0]}
            </span>
            {!task.isStudyTask && metaParts.slice(1, -1).map((part, i) => (
              <React.Fragment key={i}>
                <span aria-hidden="true">·</span>
                <span>{part}</span>
              </React.Fragment>
            ))}
            {!task.isStudyTask && <>
              <span aria-hidden="true">·</span>
              <span className={priorityDot}>{priorityUpper}</span>
            </>}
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
              className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 p-1 flex items-center justify-center border border-transparent hover:border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer shrink-0"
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
                  if (task.isStudyTask) onOpenStudyTask?.(task);
                  else editHandler?.(task);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{task.isStudyTask ? 'Open Study Topic' : 'Edit Task'}</span>
              </button>
              {!task.isStudyTask && <button
                type="button"
                onClick={(e) => {
                  close();
                  handleDelete(task.id, e);
                }}
                className="w-full text-left px-3 py-1.5 text-[var(--kairo-danger)] hover:bg-[var(--kairo-danger)] hover:text-white flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>}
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

      {/* Subtle Section Toggle between Task List & Task Plans */}
      <div className="flex items-center justify-between gap-2">
        <Tabs
          size="sm"
          value={deskSection}
          onChange={setDeskSection}
          items={[
            { id: 'tasks', label: `Task List (${stats.pending})` },
            { id: 'plans', label: `Task Plans (${taskSeries.length})` },
          ]}
        />
      </div>

      {deskSection === 'plans' ? (
        <TaskPlansView
          plans={taskSeries}
          tasks={regularTasks}
          authUserId={authUserId}
          onPlansChange={onTaskSeriesChange}
          onToggleTask={handleToggle}
          onEditTask={editHandler}
          onNewPlan={onNewPlan}
          initialPlanTarget={focusedPlanTarget}
          weakConcepts={weakConcepts}
          onAskKaiAboutPlan={onAskKaiAboutPlan}
        />
      ) : (
        <>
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
                  className={`min-h-[40px] md:min-h-0 h-8 px-2.5 border rounded-[var(--kairo-radius)] text-xs font-mono font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 ${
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
                  className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 h-8 w-8 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer"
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
                  {regularTasks.some(t => t.completed) && (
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
                      <span>Clear Completed ({regularTasks.filter(t => t.completed).length})</span>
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
                    <span>{studyTasks.length ? 'Wipe Regular Tasks…' : 'Wipe All Tasks…'}</span>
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
            className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] pl-8 pr-3 py-1.5 text-base md:text-xs sm:text-sm bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] outline-none placeholder:text-[var(--kairo-muted)]"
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
              className="w-full min-h-[40px] md:min-h-0 flex items-center justify-between px-3 py-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-xs font-semibold text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer"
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
        </>
      )}

      <ImportDropModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        target="tasks_csv"
        onConfirmImport={({ file }) =>
          new Promise((resolve) => {
            importTasksCsvFile(file, {
              fallbackTag: selectedTag,
              onComplete: (newTasks, combined) => {
                setTasks(combined);
                setCsvStatusMessage(`Imported ${newTasks.length} tasks (${newTasks[0].tag}).`);
                setTimeout(() => setCsvStatusMessage(''), 5000);
                resolve({ ok: true });
              },
              onError: (msg, recommendation) => resolve({ ok: false, error: msg, recommendation }),
            });
          })
        }
      />

      <ConfirmDestructiveModal
        isOpen={isWipeConfirmOpen}
        onClose={() => setIsWipeConfirmOpen(false)}
        title="WIPE ALL TASKS"
        description="Permanently delete every task in Task Desk? Save a quick backup first if needed."
        backupCategories={['tasks', 'taskSeries']}
        supabaseClient={supabase}
        authUserId={authUserId}
        localStateSnapshot={{ tasks: regularTasks, taskSeries }}
        confirmButtonLabel="Wipe All Tasks"
        onConfirmDelete={executeStandaloneWipeTasks}
      />
    </div>
  );
}
