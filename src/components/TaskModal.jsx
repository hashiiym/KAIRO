import React, { useState, useEffect, useMemo } from 'react';
import { ArrowUp, ArrowDown, Plus, Trash2, AlertTriangle, RefreshCw } from 'lucide-react';
import RetroWindow from './RetroWindow';
import { sound } from '../utils/audio';
import Modal from './ui/Modal';
import RetroButton from './ui/RetroButton';
import Tabs from './ui/Tabs';
import {
  WEEKDAY_LABELS,
  generateRecurrenceOccurrences,
  generateSequentialPlanItems,
} from '../utils/taskScheduling';

const TAG_OPTIONS = ['WORK', 'DEV', 'LIFE', 'HEALTH', 'RETRO', 'URGENT', 'STUDY', 'PLAN'];

function parseLinesToSteps(rawText) {
  return String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+[\.\)\-:]\s*/, '').trim())
    .filter(Boolean);
}

export default function TaskModal({
  isOpen,
  onClose,
  task,
  onSave,
  defaultDate,
  defaultTime,
  existingTasks = [],
  prefill = null,
  isGoogleConnected = false,
}) {
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [mode, setMode] = useState('single'); // 'single' | 'recurring' | 'sequence'

  // Single & shared task fields
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [priority, setPriority] = useState('MEDIUM');
  const [tag, setTag] = useState('WORK');
  const [notes, setNotes] = useState('');
  const [reminder, setReminder] = useState('15m');
  const [syncToGoogle, setSyncToGoogle] = useState(false);
  const [editScope, setEditScope] = useState('single'); // 'single' | 'this_and_future' | 'all_unfinished'

  // Recurring mode fields
  const [frequency, setFrequency] = useState('weekdays');
  const [recInterval, setRecInterval] = useState(1);
  const [recWeekdays, setRecWeekdays] = useState([1, 3, 5]);
  const [recEndCondition, setRecEndCondition] = useState('count');
  const [recCount, setRecCount] = useState(10);
  const [recEndDate, setRecEndDate] = useState('');
  const [excludeWeekends, setExcludeWeekends] = useState(false);
  const [recOverrides, setRecOverrides] = useState({});
  const [removedRecIds, setRemovedRecIds] = useState({});

  // Sequential plan mode fields
  const [planName, setPlanName] = useState('');
  const [planDesc, setPlanDesc] = useState('');
  const [planIntervalDays, setPlanIntervalDays] = useState(1);
  const [planTasksPerDay, setPlanTasksPerDay] = useState(1);
  const [planWeekdays, setPlanWeekdays] = useState([1, 2, 3, 4, 5, 6, 0]);
  const [planDeadline, setPlanDeadline] = useState('');
  const [bulkStepsText, setBulkStepsText] = useState('');
  const [planSteps, setPlanSteps] = useState([]);
  const [newStepInput, setNewStepInput] = useState('');
  const [seqOverrides, setSeqOverrides] = useState({});

  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSaveError('');
    setEditScope('single');
    setShowPreview(false);
    setRecOverrides({});
    setRemovedRecIds({});
    setSeqOverrides({});

    if (task) {
      setMode('single');
      setTitle(task.title || '');
      setDate(task.date || '');
      setTime(task.time || '10:00');
      setPriority(task.priority || 'MEDIUM');
      setTag((task.tag || 'WORK').replace(/^#/, ''));
      setNotes(task.notes || '');
      setReminder(task.reminder || 'none');
      setSyncToGoogle(Boolean(task.sync_to_google));
    } else {
      const initMode = prefill?.initialMode || 'single';
      setMode(initMode);
      setTitle(prefill?.title || '');
      setDate(prefill?.date || defaultDate || todayStr);
      setTime(prefill?.time || defaultTime || '10:00');
      setPriority(prefill?.priority || 'MEDIUM');
      setTag((prefill?.tag || 'WORK').replace(/^#/, ''));
      setNotes(prefill?.notes || '');
      setReminder(prefill?.reminder || '15m');
      setSyncToGoogle(Boolean(isGoogleConnected));

      setFrequency('weekdays');
      setRecInterval(1);
      setRecWeekdays([1, 3, 5]);
      setRecEndCondition('count');
      setRecCount(10);
      setRecEndDate('');
      setExcludeWeekends(false);

      setPlanName(prefill?.planName || '');
      setPlanDesc(prefill?.planDesc || '');
      setPlanIntervalDays(1);
      setPlanTasksPerDay(1);
      setPlanWeekdays([1, 2, 3, 4, 5, 6, 0]);
      setPlanDeadline('');
      const seededSteps = Array.isArray(prefill?.steps)
        ? prefill.steps.map((s, idx) => ({
            tempId: `step-pre-${idx}`,
            title: String(s),
          }))
        : [];
      setPlanSteps(seededSteps);
      setBulkStepsText('');
      setNewStepInput('');
    }
  }, [task, defaultDate, defaultTime, isOpen, prefill, todayStr]);

  const generatedRecurrence = useMemo(() => {
    if (mode !== 'recurring' || task) return { occurrences: [], warnings: [], capped: false };
    return generateRecurrenceOccurrences({
      title,
      startDate: date || todayStr,
      endCondition: recEndCondition,
      occurrenceCount: recCount,
      endDate: recEndDate,
      time,
      frequency,
      interval: recInterval,
      weekdays: recWeekdays,
      excludeWeekends,
      priority,
      tag,
      reminder,
      notes,
    });
  }, [
    mode,
    task,
    title,
    date,
    todayStr,
    recEndCondition,
    recCount,
    recEndDate,
    time,
    frequency,
    recInterval,
    recWeekdays,
    excludeWeekends,
    priority,
    tag,
    reminder,
    notes,
  ]);

  const finalRecOccurrences = useMemo(() => {
    return generatedRecurrence.occurrences
      .filter((o) => !removedRecIds[o.sequence_order])
      .map((o) => {
        const ov = recOverrides[o.sequence_order];
        return ov
          ? {
              ...o,
              date: ov.date ?? o.date,
              time: ov.time ?? o.time,
              original_scheduled_at: `${ov.date ?? o.date}T${ov.time ?? o.time}`,
            }
          : o;
      });
  }, [generatedRecurrence.occurrences, removedRecIds, recOverrides]);

  const generatedSequence = useMemo(() => {
    if (mode !== 'sequence' || task) return { items: [], warnings: [], exceedsDeadline: false };
    return generateSequentialPlanItems(
      {
        startDate: date || todayStr,
        defaultTime: time,
        intervalDays: planIntervalDays,
        tasksPerDay: planTasksPerDay,
        preferredWeekdays: planWeekdays,
        deadline: planDeadline,
        priority,
        tag: tag === 'WORK' ? 'PLAN' : tag,
        reminder,
      },
      planSteps,
      existingTasks
    );
  }, [
    mode,
    task,
    date,
    todayStr,
    time,
    planIntervalDays,
    planTasksPerDay,
    planWeekdays,
    planDeadline,
    priority,
    tag,
    reminder,
    planSteps,
    existingTasks,
  ]);

  const finalSeqItems = useMemo(() => {
    return generatedSequence.items.map((item) => {
      const ov = seqOverrides[item.tempId];
      if (!ov) return item;
      const nextDate = ov.date ?? item.date;
      const nextTime = ov.time ?? item.time;
      return {
        ...item,
        date: nextDate,
        time: nextTime,
        original_scheduled_at: `${nextDate}T${nextTime}`,
      };
    });
  }, [generatedSequence.items, seqOverrides]);

  const toggleWeekdayIn = (setter, dayId) => {
    sound.playClick();
    setter((prev) =>
      prev.includes(dayId)
        ? prev.length > 1
          ? prev.filter((d) => d !== dayId)
          : prev
        : [...prev, dayId].sort((a, b) => a - b)
    );
  };

  const handleApplyBulkLines = () => {
    const parsed = parseLinesToSteps(bulkStepsText);
    if (parsed.length === 0) return;
    sound.playAdd();
    setPlanSteps((prev) => [
      ...prev,
      ...parsed.map((line, i) => ({
        tempId: `step-${Date.now()}-${i}`,
        title: line,
      })),
    ]);
    setBulkStepsText('');
  };

  const handleAddSingleStep = () => {
    if (!newStepInput.trim()) return;
    sound.playAdd();
    setPlanSteps((prev) => [
      ...prev,
      { tempId: `step-${Date.now()}`, title: newStepInput.trim() },
    ]);
    setNewStepInput('');
  };

  const handleMoveStep = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= planSteps.length) return;
    sound.playClick();
    setPlanSteps((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    if (mode === 'single') {
      if (!title.trim()) return;
      setSaving(true);
      setSaveError('');
      try {
        await onSave({
          mode: 'single',
          title: title.trim(),
          date,
          time,
          priority,
          tag,
          notes: notes.trim(),
          reminder,
          sync_to_google: Boolean(syncToGoogle),
          ...(prefill?.source_note_id ? { source_note_id: prefill.source_note_id } : {}),
          ...(task?.series_id ? { _editScope: editScope } : {}),
        });
        sound.playAdd();
        onClose();
      } catch (error) {
        setSaveError(error.message || 'Unable to save task. Please retry.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (mode === 'recurring') {
      if (!title.trim() || finalRecOccurrences.length === 0) {
        setSaveError('Enter a task title and ensure at least one recurrence occurrence exists.');
        return;
      }
      setSaving(true);
      setSaveError('');
      try {
        await onSave({
          mode: 'recurring',
          series: {
            name: title.trim(),
            description: notes.trim(),
            series_type: 'recurring',
            start_date: finalRecOccurrences[0].date,
            end_date: finalRecOccurrences[finalRecOccurrences.length - 1].date,
            scheduling_config: {
              frequency,
              interval: Number(recInterval) || 1,
              weekdays: recWeekdays,
              excludeWeekends,
              endCondition: recEndCondition,
              occurrenceCount: finalRecOccurrences.length,
              defaultTime: time,
              priority,
              tag,
              reminder,
              syncToGoogle: Boolean(syncToGoogle),
            },
          },
          occurrences: finalRecOccurrences.map((occ) => ({
            ...occ,
            sync_to_google: Boolean(syncToGoogle),
          })),
        });
        sound.playComplete();
        onClose();
      } catch (error) {
        setSaveError(error.message || 'Unable to save recurring tasks.');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (mode === 'sequence') {
      if (!planName.trim() || finalSeqItems.length === 0) {
        setSaveError('Enter a plan name and at least one milestone.');
        return;
      }
      setSaving(true);
      setSaveError('');
      try {
        await onSave({
          mode: 'sequence',
          series: {
            name: planName.trim(),
            description: planDesc.trim(),
            series_type: 'sequence',
            start_date: date || finalSeqItems[0].date,
            end_date: planDeadline || finalSeqItems[finalSeqItems.length - 1].date,
            scheduling_config: {
              intervalDays: Number(planIntervalDays) || 1,
              tasksPerDay: Number(planTasksPerDay) || 1,
              preferredWeekdays: planWeekdays,
              defaultTime: time,
              priority,
              tag: tag === 'WORK' ? 'PLAN' : tag,
              reminder,
              syncToGoogle: Boolean(syncToGoogle),
            },
          },
          occurrences: finalSeqItems.map((occ) => ({
            ...occ,
            sync_to_google: Boolean(syncToGoogle),
          })),
        });
        sound.playComplete();
        onClose();
      } catch (error) {
        setSaveError(error.message || 'Unable to create task plan.');
      } finally {
        setSaving(false);
      }
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      maxWidth={mode === 'single' ? 'max-w-lg' : 'max-w-2xl'}
      fullScreenMobile
    >
      <RetroWindow
        title={
          task
            ? 'EDIT TASK'
            : mode === 'recurring'
              ? 'NEW RECURRING TASK'
              : mode === 'sequence'
                ? 'NEW TASK PLAN'
                : 'NEW TASK'
        }
        subtitle={
          mode === 'sequence' ? 'SEQUENTIAL PLAN' : mode === 'recurring' ? 'RECURRENCE' : 'TASK RECORD'
        }
        onClose={saving ? () => {} : onClose}
        icon="📝"
        className="h-full md:h-auto md:max-h-[90vh] rounded-none md:rounded-[var(--kairo-radius)] border-0 md:border-2 flex flex-col"
      >
        <form onSubmit={handleSubmit} className="space-y-3.5 font-mono text-xs">
          {/* 3-Mode Switcher (Create Only; Single remains default) */}
          {!task && (
            <Tabs
              size="sm"
              value={mode}
              onChange={(nextMode) => {
                setMode(nextMode);
                setShowPreview(false);
                setSaveError('');
              }}
              className="w-full !grid grid-cols-3 [&>button]:px-1.5"
              items={[
                { id: 'single', label: 'Single Task' },
                { id: 'recurring', label: 'Recurring' },
                { id: 'sequence', label: 'Task Plan' },
              ]}
            />
          )}

          {/* Mode Header Fields */}
          {mode === 'sequence' ? (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1 text-[11px]">Plan Name</label>
                <input
                  type="text"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="e.g. Embedded Systems Roadmap"
                  className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-sm bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] outline-none"
                  required
                  autoFocus
                />
              </div>
              <div>
                <label className="block font-semibold mb-1 text-[11px]">
                  Goal Description (Optional)
                </label>
                <input
                  type="text"
                  value={planDesc}
                  onChange={(e) => setPlanDesc(e.target.value)}
                  placeholder="Short objective or syllabus context…"
                  className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] outline-none"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block font-semibold mb-1 text-[11px]">Task Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  mode === 'recurring'
                    ? 'e.g. Practice Embedded C'
                    : 'e.g. Complete module 3 review'
                }
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-sm bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] outline-none"
                required
                autoFocus
              />
            </div>
          )}

          {/* Shared Date / Time / Priority / Tag / Reminder */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-[11px]">
                {mode === 'single' ? 'Date' : 'Start Date'}
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                required
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-[11px]">
                {mode === 'sequence' ? 'Default Time' : 'Time'}
              </label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-[11px]">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH (CRITICAL)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1 text-[11px]">Tag / Category</label>
              <input
                type="text"
                list="task-modal-tags"
                value={tag}
                onChange={(e) => setTag(e.target.value.toUpperCase().replace(/^#/, ''))}
                placeholder="WORK, STUDY…"
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] uppercase"
              />
              <datalist id="task-modal-tags">
                {TAG_OPTIONS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block font-semibold mb-1 text-[11px]">Reminder Alert</label>
              <select
                value={reminder}
                onChange={(e) => setReminder(e.target.value)}
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
              >
                <option value="none">No Alert</option>
                <option value="at_time">At exact task time</option>
                <option value="5m">5 minutes before</option>
                <option value="15m">15 minutes before</option>
                <option value="30m">30 minutes before</option>
                <option value="1h">1 hour before</option>
              </select>
            </div>
          </div>

          {/* Series Edit Scope Selector when Editing Existing Plan/Recurring Task */}
          {task?.series_id && (
            <div className="p-2.5 border border-[var(--kairo-primary)] bg-[var(--kairo-class-bg)] rounded-[var(--kairo-radius)] space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--kairo-primary)]">
                Apply Changes To (Part of Task Series):
              </div>
              <select
                value={editScope}
                onChange={(e) => setEditScope(e.target.value)}
                className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 text-xs bg-[var(--kairo-elevated)]"
              >
                <option value="single">This occurrence only</option>
                <option value="this_and_future">This and future unfinished occurrences</option>
                <option value="all_unfinished">All unfinished occurrences in series</option>
              </select>
            </div>
          )}

          {/* MODE 1: Single Task Notes */}
          {mode === 'single' && (
            <div className="space-y-2.5">
              <div>
                <label className="block font-semibold mb-1 text-[11px]">Notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="Additional details or checklist…"
                  className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                />
              </div>
            </div>
          )}

          {/* MODE 2: Recurring Options + Editable Preview */}
          {mode === 'recurring' && !task && (
            <div className="space-y-3 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1 text-[10px]">Pattern</label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                  >
                    <option value="daily">Every day</option>
                    <option value="weekdays">Selected weekdays</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="interval_days">Every N days</option>
                    <option value="interval_weeks">Every N weeks</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-[10px]">End Condition</label>
                  <select
                    value={recEndCondition}
                    onChange={(e) => setRecEndCondition(e.target.value)}
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                  >
                    <option value="count">Occurrence count</option>
                    <option value="endDate">Until end date</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-[10px]">
                    {recEndCondition === 'count' ? 'Occurrences (Max 120)' : 'End Date'}
                  </label>
                  {recEndCondition === 'count' ? (
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={recCount}
                      onChange={(e) => setRecCount(e.target.value)}
                      className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                    />
                  ) : (
                    <input
                      type="date"
                      value={recEndDate}
                      onChange={(e) => setRecEndDate(e.target.value)}
                      className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                    />
                  )}
                </div>
              </div>

              {(frequency === 'interval_days' ||
                frequency === 'interval_weeks' ||
                frequency === 'custom') && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold">Repeat Every N:</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={recInterval}
                    onChange={(e) => setRecInterval(e.target.value)}
                    className="w-20 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1 bg-[var(--kairo-surface)]"
                  />
                  <span className="text-[11px] text-[var(--kairo-muted)]">
                    {frequency === 'interval_days' ? 'days' : 'weeks'}
                  </span>
                </div>
              )}

              {(frequency === 'weekdays' ||
                frequency === 'interval_weeks' ||
                frequency === 'custom') && (
                <div className="space-y-1">
                  <span className="block text-[10px] font-semibold">Weekdays</span>
                  <div className="grid grid-cols-7 gap-1">
                    {WEEKDAY_LABELS.map((wd) => {
                      const active = recWeekdays.includes(wd.id);
                      return (
                        <button
                          key={wd.id}
                          type="button"
                          onClick={() => toggleWeekdayIn(setRecWeekdays, wd.id)}
                          aria-pressed={active}
                          className={`py-1.5 border rounded-[2px] text-[10px] font-bold cursor-pointer ${
                            active
                              ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                              : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                          }`}
                        >
                          {wd.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={excludeWeekends}
                  onChange={(e) => setExcludeWeekends(e.target.checked)}
                />
                <span>Exclude weekends (Sat / Sun)</span>
              </label>

              {generatedRecurrence.warnings.length > 0 && (
                <p className="text-[11px] text-[var(--kairo-accent)] font-semibold">
                  {generatedRecurrence.warnings.join(' ')}
                </p>
              )}

              <div className="flex items-center justify-between pt-1 border-t border-[var(--kairo-border-subtle)]">
                <span className="text-[11px] font-semibold">
                  Generated: {finalRecOccurrences.length} occurrences
                </span>
                <RetroButton
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => setShowPreview((v) => !v)}
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{showPreview ? 'Hide Preview' : 'Edit Preview'}</span>
                </RetroButton>
              </div>

              {showPreview && (
                <div className="max-h-44 overflow-y-auto space-y-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] p-2 rounded-[var(--kairo-radius)]">
                  {finalRecOccurrences.map((occ) => (
                    <div key={occ.sequence_order} className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[var(--kairo-muted)] w-6 shrink-0">
                        #{occ.sequence_order}
                      </span>
                      <input
                        type="date"
                        value={occ.date}
                        onChange={(e) =>
                          setRecOverrides((prev) => ({
                            ...prev,
                            [occ.sequence_order]: {
                              ...prev[occ.sequence_order],
                              date: e.target.value,
                            },
                          }))
                        }
                        className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                      />
                      <input
                        type="time"
                        value={occ.time}
                        onChange={(e) =>
                          setRecOverrides((prev) => ({
                            ...prev,
                            [occ.sequence_order]: {
                              ...prev[occ.sequence_order],
                              time: e.target.value,
                            },
                          }))
                        }
                        className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRemovedRecIds((prev) => ({ ...prev, [occ.sequence_order]: true }))
                        }
                        aria-label={`Remove occurrence ${occ.sequence_order}`}
                        className="ml-auto p-1 text-[var(--kairo-danger)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MODE 3: Sequential Task Plan + Editable Preview */}
          {mode === 'sequence' && !task && (
            <div className="space-y-3 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1 text-[10px]">Interval (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={planIntervalDays}
                    onChange={(e) => setPlanIntervalDays(e.target.value)}
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[10px]">Tasks / Day</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={planTasksPerDay}
                    onChange={(e) => setPlanTasksPerDay(e.target.value)}
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[10px]">
                    Deadline (Optional)
                  </label>
                  <input
                    type="date"
                    value={planDeadline}
                    onChange={(e) => setPlanDeadline(e.target.value)}
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-[10px] font-semibold">Preferred Weekdays</span>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_LABELS.map((wd) => {
                    const active = planWeekdays.includes(wd.id);
                    return (
                      <button
                        key={wd.id}
                        type="button"
                        onClick={() => toggleWeekdayIn(setPlanWeekdays, wd.id)}
                        aria-pressed={active}
                        className={`py-1 border rounded-[2px] text-[10px] font-bold cursor-pointer ${
                          active
                            ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                            : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                        }`}
                      >
                        {wd.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bulk Paste One Per Line OR Individual Add */}
              <div className="space-y-1.5">
                <label className="block font-semibold text-[10px]">
                  Paste Milestones (one per line) or Add Individually
                </label>
                <div className="flex gap-1.5">
                  <textarea
                    rows={3}
                    value={bulkStepsText}
                    onChange={(e) => setBulkStepsText(e.target.value)}
                    placeholder={'1. Binary and hexadecimal\n2. C operators\n3. Pointers'}
                    className="flex-1 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-surface)] text-xs"
                  />
                  <RetroButton
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={handleApplyBulkLines}
                  >
                    + Add Lines
                  </RetroButton>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newStepInput}
                    onChange={(e) => setNewStepInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSingleStep();
                      }
                    }}
                    placeholder="Add single milestone step…"
                    className="flex-1 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1 bg-[var(--kairo-surface)] text-xs"
                  />
                  <RetroButton type="button" size="xs" variant="secondary" onClick={handleAddSingleStep}>
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </RetroButton>
                </div>
              </div>

              {planSteps.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] p-2 rounded-[var(--kairo-radius)]">
                  <div className="text-[10px] font-bold text-[var(--kairo-muted)]">
                    ORDERED STEPS ({planSteps.length})
                  </div>
                  {planSteps.map((st, idx) => (
                    <div key={st.tempId} className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[var(--kairo-muted)] w-5 shrink-0">{idx + 1}.</span>
                      <span className="flex-1 truncate font-medium">{st.title}</span>
                      <button
                        type="button"
                        onClick={() => handleMoveStep(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move step up"
                        className="p-0.5 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveStep(idx, 1)}
                        disabled={idx === planSteps.length - 1}
                        aria-label="Move step down"
                        className="p-0.5 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPlanSteps((prev) => prev.filter((p) => p.tempId !== st.tempId))
                        }
                        aria-label="Remove step"
                        className="p-0.5 text-[var(--kairo-danger)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {generatedSequence.warnings.length > 0 && (
                <div className="p-2 border border-[var(--kairo-accent)] bg-[var(--kairo-today-bg)] rounded-[var(--kairo-radius)] text-[11px] space-y-1">
                  {generatedSequence.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 text-[var(--kairo-accent)] shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {finalSeqItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold">
                      Schedule Preview ({finalSeqItems.length} milestones)
                    </span>
                    <RetroButton
                      type="button"
                      size="xs"
                      variant="secondary"
                      onClick={() => setShowPreview((v) => !v)}
                    >
                      <span>{showPreview ? 'Hide Dates' : 'Review & Edit Dates'}</span>
                    </RetroButton>
                  </div>

                  {showPreview && (
                    <div className="max-h-44 overflow-y-auto space-y-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] p-2 rounded-[var(--kairo-radius)]">
                      {finalSeqItems.map((item) => (
                        <div key={item.tempId} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="text-[var(--kairo-muted)] w-5 shrink-0">
                            {item.sequence_order}.
                          </span>
                          <span className="flex-1 min-w-[110px] truncate">{item.title}</span>
                          {item.hasConflict && (
                            <span
                              title={`Overlaps with "${item.conflictTitle}"`}
                              className="px-1 bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] text-[9px] font-bold rounded-[2px]"
                            >
                              Overlap
                            </span>
                          )}
                          <input
                            type="date"
                            value={item.date}
                            onChange={(e) =>
                              setSeqOverrides((prev) => ({
                                ...prev,
                                [item.tempId]: {
                                  ...prev[item.tempId],
                                  date: e.target.value,
                                },
                              }))
                            }
                            className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                          />
                          <input
                            type="time"
                            value={item.time}
                            onChange={(e) =>
                              setSeqOverrides((prev) => ({
                                ...prev,
                                [item.tempId]: {
                                  ...prev[item.tempId],
                                  time: e.target.value,
                                },
                              }))
                            }
                            className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-[11px] cursor-pointer select-none border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] px-2.5 py-2 rounded-[var(--kairo-radius)]">
            <input
              type="checkbox"
              checked={syncToGoogle}
              onChange={(e) => setSyncToGoogle(e.target.checked)}
              className="accent-[#F3701E]"
            />
            <span>
              Sync {mode === 'single' ? 'to Google Calendar' : 'all occurrences to Google Calendar'} (two-way)
              {!isGoogleConnected && (
                <span className="text-[10px] text-[var(--kairo-muted)] ml-1">
                  (connect in Calendar → Google Sync)
                </span>
              )}
            </span>
          </label>

          {saveError && (
            <p
              role="alert"
              className="text-xs text-[var(--kairo-danger)] border border-[var(--kairo-danger)] bg-[#FDECEC] p-2 rounded-[var(--kairo-radius)]"
            >
              {saveError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
            <RetroButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </RetroButton>
            <RetroButton type="submit" variant="accent" size="sm" disabled={saving}>
              {saving
                ? 'Saving…'
                : task
                  ? 'Save Changes'
                  : mode === 'recurring'
                    ? `Create ${finalRecOccurrences.length} Occurrences`
                    : mode === 'sequence'
                      ? `Create Plan (${finalSeqItems.length})`
                      : 'Create Task'}
            </RetroButton>
          </div>
        </form>
      </RetroWindow>
    </Modal>
  );
}
