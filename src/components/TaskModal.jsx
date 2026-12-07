import React, { useState, useEffect } from 'react';
import RetroWindow from './RetroWindow';
import { sound } from '../utils/audio';
import Modal from './ui/Modal';
import RetroButton from './ui/RetroButton';

const TAG_OPTIONS = ['WORK', 'DEV', 'LIFE', 'HEALTH', 'RETRO', 'URGENT'];

export default function TaskModal({
  isOpen,
  onClose,
  task,
  onSave,
  defaultDate,
  defaultTime,
}) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [priority, setPriority] = useState('MEDIUM');
  const [tag, setTag] = useState('WORK');
  const [notes, setNotes] = useState('');
  const [reminder, setReminder] = useState('15m');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    setSaveError('');
    if (task) {
      setTitle(task.title || '');
      setDate(task.date || '');
      setTime(task.time || '10:00');
      setPriority(task.priority || 'MEDIUM');
      setTag(task.tag || 'WORK');
      setNotes(task.notes || '');
      setReminder(task.reminder || 'none');
    } else {
      setTitle('');
      setDate(defaultDate || new Date().toISOString().split('T')[0]);
      setTime(defaultTime || '10:00');
      setPriority('MEDIUM');
      setTag('WORK');
      setNotes('');
      setReminder('15m');
    }
  }, [task, defaultDate, defaultTime, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSave({
        title: title.trim(),
        date,
        time,
        priority,
        tag,
        notes: notes.trim(),
        reminder,
      });
      sound.playAdd();
      onClose();
    } catch (error) {
      setSaveError(error.message || 'Unable to save task. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={saving ? () => {} : onClose} maxWidth="max-w-lg" fullScreenMobile>
      <RetroWindow
        title={task ? 'EDIT TASK' : 'NEW TASK'}
        subtitle="TASK RECORD"
        onClose={saving ? () => {} : onClose}
        icon="📝"
        className="h-full md:h-auto rounded-none md:rounded-[var(--kairo-radius)] border-0 md:border-2"
      >
        <form onSubmit={handleSubmit} className="space-y-3.5 font-mono text-xs">
          <div>
            <label className="block font-semibold mb-1 text-[11px]">Task Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Complete module 3 review"
              className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-sm bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] outline-none"
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-[11px]">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                required
              />
            </div>

            <div>
              <label className="block font-semibold mb-1 text-[11px]">Time</label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 text-base md:text-xs bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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

          {saveError && <p role="alert" className="text-sm text-[var(--kairo-fg)] border border-[var(--kairo-border-strong)] p-2">{saveError}</p>}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
            <RetroButton type="button" variant="secondary" size="sm" disabled={saving} onClick={onClose}>
              Cancel
            </RetroButton>
            <RetroButton type="submit" variant="accent" size="sm" disabled={saving}>
              {saving ? 'Saving…' : task ? 'Save Changes' : 'Create Task'}
            </RetroButton>
          </div>
        </form>
      </RetroWindow>
    </Modal>
  );
}
