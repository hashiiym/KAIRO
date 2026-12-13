import React, { useState, useEffect } from 'react';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import { HABIT_CATEGORIES } from '../utils/habits';
import { Trash2 } from 'lucide-react';

export default function HabitModal({ isOpen, onClose, habit, onSave, onDelete }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('FOCUS');
  const [targetPerMonth, setTargetPerMonth] = useState(25);

  useEffect(() => {
    if (!isOpen) return;
    if (habit) {
      setName(habit.name || '');
      setCategory((habit.category || 'FOCUS').toUpperCase());
      setTargetPerMonth(Number(habit.target_per_month) || 25);
    } else {
      setName('');
      setCategory('FOCUS');
      setTargetPerMonth(25);
    }
  }, [habit, isOpen]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave?.({
      name: name.trim(),
      category,
      target_per_month: Math.max(1, Math.min(31, Number(targetPerMonth) || 25)),
    });
    onClose?.();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-md" fullScreenMobile>
      <RetroWindow
        title={habit ? 'EDIT HABIT' : 'NEW HABIT'}
        subtitle="DAILY CONSISTENCY"
        onClose={onClose}
        className="h-full md:h-auto flex flex-col"
        bodyClassName="flex-1 overflow-y-auto"
      >
        <form onSubmit={handleSubmit} className="space-y-4 font-mono text-xs text-[var(--kairo-fg)]">
          <div>
            <label
              htmlFor="kairo-habit-name"
              className="block text-[11px] font-semibold text-[var(--kairo-muted)] mb-1"
            >
              Habit Name
            </label>
            <input
              id="kairo-habit-name"
              type="text"
              required
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Deep Study (90m)"
              className="w-full min-h-[44px] md:min-h-0 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-3 py-2 text-base md:text-xs bg-[var(--kairo-surface)] text-[var(--kairo-fg)] outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="kairo-habit-category"
                className="block text-[11px] font-semibold text-[var(--kairo-muted)] mb-1"
              >
                Category
              </label>
              <select
                id="kairo-habit-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] md:min-h-0 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-2 text-base md:text-xs bg-[var(--kairo-surface)] text-[var(--kairo-fg)] outline-none"
              >
                {HABIT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="kairo-habit-target"
                className="block text-[11px] font-semibold text-[var(--kairo-muted)] mb-1"
              >
                Monthly Target (Days)
              </label>
              <input
                id="kairo-habit-target"
                type="number"
                min={1}
                max={31}
                value={targetPerMonth}
                onChange={(e) => setTargetPerMonth(e.target.value)}
                className="w-full min-h-[44px] md:min-h-0 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-2 text-base md:text-xs bg-[var(--kairo-surface)] text-[var(--kairo-fg)] outline-none"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--kairo-border-subtle)] flex flex-wrap items-center justify-between gap-2">
            {habit && onDelete ? (
              <RetroButton
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  onDelete(habit.id);
                  onClose?.();
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </RetroButton>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <RetroButton type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </RetroButton>
              <RetroButton type="submit" variant="accent" size="sm">
                {habit ? 'Save Changes' : 'Create Habit'}
              </RetroButton>
            </div>
          </div>
        </form>
      </RetroWindow>
    </Modal>
  );
}
