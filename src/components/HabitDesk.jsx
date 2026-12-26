import React, { useState, useEffect, useMemo } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  MoreHorizontal,
  Download,
  Upload,
  RefreshCw,
  Pencil,
  Flame,
  BarChart3,
  CalendarDays,
  CheckSquare,
} from 'lucide-react';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import Tabs from './ui/Tabs';
import ProgressBar from './ui/ProgressBar';
import DropdownMenu from './ui/DropdownMenu';
import EmptyState from './ui/EmptyState';
import HabitModal from './HabitModal';
import ImportDropModal from './ImportDropModal';
import { sound } from '../utils/audio';
import { supabase } from '../utils/storage';
import { requireAuthenticatedUser } from '../utils/authGuard';
import { analyzeBackupArchive, executeBackupRestore } from '../utils/backup';
import {
  HABIT_CATEGORIES,
  addDaysLocal,
  buildLogKey,
  buildSampleHabitsAndLogs,
  cacheHabitsState,
  computeMonthlyAnalytics,
  getMonthDays,
  getTodayDateStr,
  getWeekDays,
  loadHabitsAndLogs,
  persistDeleteHabit,
  persistHabitLogToggle,
  persistNewHabit,
  persistUpdatedHabit,
} from '../utils/habits';
import './HabitDesk.css';

const MONTH_NAMES = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
];

function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const mon = MONTH_NAMES[dt.getMonth()]?.slice(0, 3) || '';
  return `${mon} ${String(d).padStart(2, '0')}`;
}

function DailyTrendSvgChart({ dailySeries = [], totalHabits = 0 }) {
  const daysCount = Math.max(1, dailySeries.length);
  const svgW = 620;
  const svgH = 148;
  const padL = 28;
  const padR = 10;
  const padT = 14;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const step = plotW / daysCount;
  const barW = Math.max(6, Math.floor(step * 0.68));

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="img"
        aria-label="Monthly daily habit completion chart"
        className="w-full h-auto block select-none"
      >
        {[0, 50, 100].map((tick) => {
          const y = padT + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padL}
                y1={y}
                x2={svgW - padR}
                y2={y}
                stroke="var(--kairo-border-subtle)"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text
                x={padL - 4}
                y={y + 3}
                textAnchor="end"
                fill="var(--kairo-muted)"
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {dailySeries.map((d, idx) => {
          const barH = d.pct > 0 ? Math.max(3, (d.pct / 100) * plotH) : 2;
          const x = padL + idx * step + (step - barW) / 2;
          const y = padT + plotH - barH;
          const showLabel = d.day === 1 || d.day % 5 === 0 || d.day === daysCount || d.isToday;
          return (
            <g key={d.dateStr}>
              <title>{`${d.dateStr}: ${d.count}/${totalHabits} (${d.pct}%)`}</title>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="1"
                fill={
                  d.isToday
                    ? 'var(--kairo-accent)'
                    : d.pct > 0
                      ? 'var(--kairo-primary)'
                      : 'var(--kairo-border-subtle)'
                }
                opacity={d.pct > 0 || d.isToday ? 1 : 0.4}
              />
              {showLabel && (
                <text
                  x={x + barW / 2}
                  y={svgH - 6}
                  textAnchor="middle"
                  fill={d.isToday ? 'var(--kairo-accent)' : 'var(--kairo-muted)'}
                  fontWeight={d.isToday ? '700' : '400'}
                  fontSize="9"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {d.day}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function HabitDesk({ onClose, authUserId = 'anon' }) {
  const todayStr = getTodayDateStr();
  const [habits, setHabits] = useState([]);
  const [logs, setLogs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [cloudSynced, setCloudSynced] = useState(false);

  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [mobileTab, setMobileTab] = useState('today'); // 'today' | 'matrix' | 'analytics'
  const [weekAnchorDate, setWeekAnchorDate] = useState(todayStr);
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importStatusBanner, setImportStatusBanner] = useState('');

  useEffect(() => {
    let active = true;
    const refreshHabits = () => {
      setIsLoading(true);
      loadHabitsAndLogs().then((res) => {
        if (!active) return;
        setHabits(res.habits);
        setLogs(res.logs);
        setCloudSynced(res.cloudSynced);
        setIsLoading(false);
      });
    };
    refreshHabits();
    window.addEventListener('retrocal_habits_updated', refreshHabits);
    return () => {
      active = false;
      window.removeEventListener('retrocal_habits_updated', refreshHabits);
    };
  }, [authUserId]);

  const activeHabits = useMemo(() => {
    const base = habits.filter((h) => !h.is_archived);
    if (categoryFilter === 'ALL') return base;
    return base.filter((h) => (h.category || 'FOCUS').toUpperCase() === categoryFilter);
  }, [habits, categoryFilter]);

  const monthDays = useMemo(() => getMonthDays(viewYear, viewMonth), [viewYear, viewMonth]);
  const weekDays = useMemo(() => getWeekDays(weekAnchorDate), [weekAnchorDate]);

  const analytics = useMemo(
    () => computeMonthlyAnalytics(activeHabits, logs, viewYear, viewMonth, todayStr),
    [activeHabits, logs, viewYear, viewMonth, todayStr]
  );

  const monthLabel = `${MONTH_NAMES[viewMonth]} ${viewYear}`;
  const weekRangeLabel =
    weekDays.length === 7
      ? `${formatShortDate(weekDays[0].dateStr)} – ${formatShortDate(weekDays[6].dateStr)}`
      : '';

  const shiftMonth = (delta) => {
    sound.playClick();
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const resetToCurrentMonth = () => {
    sound.playClick();
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setWeekAnchorDate(getTodayDateStr());
  };

  const handleToggleCell = async (habitId, dateStr) => {
    try {
      await requireAuthenticatedUser(supabase, 'track habit check-ins');
    } catch (err) {
      setImportStatusBanner(err?.message || 'Sign in required to track habits.');
      return;
    }

    const key = buildLogKey(habitId, dateStr);
    const currentlyCompleted = analytics.logKeySet.has(key);
    const nextCompleted = !currentlyCompleted;

    if (nextCompleted) sound.playComplete();
    else sound.playClick();

    setLogs((prev) => {
      const next = nextCompleted
        ? [
            ...prev.filter((l) => buildLogKey(l.habit_id, l.completed_date) !== key),
            { id: `log-${habitId}-${dateStr}`, habit_id: habitId, completed_date: dateStr },
          ]
        : prev.filter((l) => buildLogKey(l.habit_id, l.completed_date) !== key);
      cacheHabitsState(habits, next);
      return next;
    });

    try {
      const saved = await persistHabitLogToggle(habitId, dateStr, nextCompleted);
      if (saved && nextCompleted) {
        setLogs((prev) => {
          const next = [
            ...prev.filter((l) => buildLogKey(l.habit_id, l.completed_date) !== key),
            saved,
          ];
          cacheHabitsState(habits, next);
          return next;
        });
      }
    } catch (err) {
      setImportStatusBanner(err?.message || 'Could not sync habit completion.');
    }
  };

  const handleSaveHabit = async (formData) => {
    if (editingHabit) {
      const updates = await persistUpdatedHabit(editingHabit.id, formData);
      setHabits((prev) => {
        const next = prev.map((h) => (h.id === editingHabit.id ? { ...h, ...updates } : h));
        cacheHabitsState(next, logs);
        return next;
      });
      sound.playComplete();
    } else {
      const { habit } = await persistNewHabit(formData, habits);
      setHabits((prev) => {
        const next = [...prev, habit];
        cacheHabitsState(next, logs);
        return next;
      });
      sound.playAdd();
    }
  };

  const handleDeleteHabit = async (habitId) => {
    sound.playDelete();
    const nextHabits = habits.filter((h) => h.id !== habitId);
    const nextLogs = logs.filter((l) => l.habit_id !== habitId);
    setHabits(nextHabits);
    setLogs(nextLogs);
    cacheHabitsState(nextHabits, nextLogs);
    await persistDeleteHabit(habitId);
  };

  const handleLoadSampleHabits = async () => {
    try {
      await requireAuthenticatedUser(supabase, 'load sample habits into your account');
    } catch (err) {
      setImportStatusBanner(err?.message || 'Sign in required to save sample habits.');
      return;
    }
    sound.playClick();
    const seeded = buildSampleHabitsAndLogs(todayStr);
    try {
      const created = [];
      for (const h of seeded.habits) {
        const res = await persistNewHabit(h, created);
        created.push(res.habit);
      }
      setHabits(created);
      setLogs([]);
      cacheHabitsState(created, []);
    } catch (err) {
      setImportStatusBanner(err?.message || 'Unable to load sample habits.');
    }
  };

  const handleExportJson = () => {
    sound.playClick();
    const blob = new Blob([JSON.stringify({ habits, logs }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kairo_habits_${todayStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const renderAnalyticsCards = (compact = false) => (
    <div className="space-y-3">
      {/* KPI Stat Cards */}
      <div className={`grid ${compact ? 'grid-cols-2 gap-2' : 'grid-cols-2 lg:grid-cols-4 gap-3'}`}>
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 sm:p-3 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] font-mono text-[var(--kairo-muted)] uppercase">
            Monthly Rate
          </div>
          <div className="font-pixel text-base sm:text-lg font-bold text-[var(--kairo-primary)] mt-1">
            {analytics.overallRatePct}%
          </div>
        </div>

        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 sm:p-3 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] font-mono text-[var(--kairo-muted)] uppercase">
            Check-Ins
          </div>
          <div className="font-pixel text-base sm:text-lg font-bold text-[var(--kairo-fg)] mt-1">
            {analytics.totalCompleted}
          </div>
        </div>

        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 sm:p-3 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] font-mono text-[var(--kairo-muted)] uppercase">
            Best Streak
          </div>
          <div className="font-pixel text-base sm:text-lg font-bold text-[var(--kairo-accent)] mt-1">
            {analytics.bestActiveStreak}d
          </div>
        </div>

        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 sm:p-3 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] font-mono text-[var(--kairo-muted)] uppercase">
            Targets Met
          </div>
          <div className="font-pixel text-base sm:text-lg font-bold text-[var(--kairo-fg)] mt-1">
            {analytics.targetsMetCount}/{activeHabits.length}
          </div>
        </div>
      </div>

      {/* Chart + Per-Habit Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 shadow-[var(--kairo-shadow-sm)] space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
              DAILY COMPLETION · {monthLabel}
            </span>
            <span className="text-[10px] font-mono text-[var(--kairo-muted)]">
              Highlighted = Today
            </span>
          </div>
          <DailyTrendSvgChart
            dailySeries={analytics.dailySeries}
            totalHabits={activeHabits.length}
          />
        </div>

        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 shadow-[var(--kairo-shadow-sm)] space-y-2.5 min-w-0">
          <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
            HABIT CONSISTENCY &amp; GOALS
          </div>
          <div className="space-y-2.5">
            {analytics.perHabitStats.map(({ habit, doneCount, target, targetPct, currentStreak }) => (
              <ProgressBar
                key={habit.id}
                value={targetPct}
                tone={targetPct >= 100 ? 'accent' : 'primary'}
                height="h-2"
                label={`${habit.name}`}
                meta={`${doneCount}/${target} · ${currentStreak}d`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <RetroWindow
        title="HABIT DESK"
        subtitle={monthLabel}
        icon="☑"
        onClose={onClose}
        statusText={`${activeHabits.length} habits · Today ${analytics.todayDone}/${analytics.todayTotal} (${analytics.todayPct}%) · ${
          cloudSynced ? 'cloud synced' : 'local cache ready'
        }`}
        headerActions={
          <div className="flex items-center gap-1.5">
            <RetroButton
              variant="accent"
              size="xs"
              onClick={async () => {
                try {
                  await requireAuthenticatedUser(supabase, 'create a new habit');
                  setEditingHabit(null);
                  setIsModalOpen(true);
                } catch {}
              }}
            >
              <Plus className="w-3 h-3" />
              <span>New Habit</span>
            </RetroButton>

            <DropdownMenu
              align="right"
              widthClass="w-48"
              trigger={({ toggle, isOpen: menuOpen }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={menuOpen}
                  aria-label="Habit Desk actions"
                  className="h-7 px-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] flex items-center gap-1 cursor-pointer text-[11px]"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      handleLoadSampleHabits();
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Load Sample Habits</span>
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
                    <span>Export Habits JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      sound.playClick();
                      close();
                      try {
                        await requireAuthenticatedUser(supabase, 'restore habits backup');
                        setIsImportModalOpen(true);
                      } catch {}
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore Habits Backup…</span>
                  </button>
                </>
              )}
            </DropdownMenu>
          </div>
        }
      >
        <div className="font-mono text-xs text-[var(--kairo-fg)] min-w-0 space-y-4">
          {importStatusBanner && (
            <div
              role="status"
              className="px-3 py-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-xs flex items-center justify-between gap-2"
            >
              <span>{importStatusBanner}</span>
              <button
                type="button"
                onClick={() => setImportStatusBanner('')}
                className="underline text-[10px] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
          {isLoading ? (
            <div className="p-8 text-center text-xs text-[var(--kairo-muted)]">
              Loading habits…
            </div>
          ) : habits.length === 0 ? (
            <EmptyState
              icon={<Flame className="w-8 h-8" />}
              title="No habits tracked yet"
              description="Add a daily habit to build streaks across the monthly matrix, or load sample habits."
              actions={
                <>
                  <RetroButton
                    variant="accent"
                    size="sm"
                    onClick={() => {
                      setEditingHabit(null);
                      setIsModalOpen(true);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Habit</span>
                  </RetroButton>
                  <RetroButton variant="secondary" size="sm" onClick={handleLoadSampleHabits}>
                    Load Sample Habits
                  </RetroButton>
                  <RetroButton
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      sound.playClick();
                      setIsImportModalOpen(true);
                    }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore Habits JSON</span>
                  </RetroButton>
                </>
              }
            />
          ) : (
            <>
              {/* ── MOBILE LAYOUT (< 768px): Today (Default) | Matrix (7-Day) | Analytics ── */}
              <div className="md:hidden space-y-3 min-w-0">
                <Tabs
                  size="sm"
                  value={mobileTab}
                  onChange={setMobileTab}
                  className="w-full !grid grid-cols-3 [&>button]:px-1.5 [&>button]:gap-1"
                  items={[
                    {
                      id: 'today',
                      label: 'Today',
                      icon: <CheckSquare className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: 'matrix',
                      label: 'Matrix',
                      icon: <CalendarDays className="w-3.5 h-3.5 shrink-0" />,
                    },
                    {
                      id: 'analytics',
                      label: 'Analytics',
                      icon: <BarChart3 className="w-3.5 h-3.5 shrink-0" />,
                    },
                  ]}
                />

                {/* Mobile View 1: Today Checklist (Default) */}
                {mobileTab === 'today' && (
                  <div className="space-y-3 min-w-0">
                    <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 shadow-[var(--kairo-shadow-sm)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
                          TODAY · {formatShortDate(todayStr)}
                        </span>
                        <span className="px-1.5 py-0.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px] text-[10px] font-bold">
                          {analytics.todayDone}/{analytics.todayTotal}
                        </span>
                      </div>
                      <ProgressBar
                        value={analytics.todayPct}
                        tone="accent"
                        height="h-2.5"
                      />
                    </div>

                    <div className="space-y-2">
                      {analytics.perHabitStats.map(({ habit, currentStreak, doneCount, target }) => {
                        const isDoneToday = analytics.logKeySet.has(buildLogKey(habit.id, todayStr));
                        return (
                          <div
                            key={habit.id}
                            className={`border-[1.5px] rounded-[var(--kairo-radius)] p-2 flex items-center gap-2 transition-colors duration-150 ${
                              isDoneToday
                                ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)]'
                                : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] shadow-[var(--kairo-shadow-sm)]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleCell(habit.id, todayStr)}
                              aria-pressed={isDoneToday}
                              aria-label={`Mark ${habit.name} completed today`}
                              className={`min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 border-[1.5px] border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                                isDoneToday
                                  ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                                  : 'bg-[var(--kairo-surface)] text-transparent hover:border-[var(--kairo-accent)]'
                              }`}
                            >
                              <Check className="w-5 h-5" strokeWidth={2.75} />
                            </button>

                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-xs font-semibold leading-snug break-words ${
                                  isDoneToday ? 'line-through text-[var(--kairo-muted)]' : 'text-[var(--kairo-fg)]'
                                }`}
                              >
                                {habit.name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                                <span className="px-1.5 py-0.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-bg)] rounded-[2px] text-[var(--kairo-muted)] font-semibold">
                                  {habit.category || 'FOCUS'}
                                </span>
                                <span className="text-[var(--kairo-primary)] font-bold">
                                  {currentStreak}d streak
                                </span>
                                <span className="text-[var(--kairo-muted)]">
                                  · {doneCount}/{target}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                sound.playClick();
                                setEditingHabit(habit);
                                setIsModalOpen(true);
                              }}
                              aria-label={`Edit ${habit.name}`}
                              className="min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] flex items-center justify-center text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Mobile View 2: 7-Day Matrix with Prev / Next Week Navigation */}
                {mobileTab === 'matrix' && (
                  <div className="space-y-2.5 min-w-0">
                    <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          setWeekAnchorDate((curr) => addDaysLocal(curr, -7));
                        }}
                        aria-label="Previous week"
                        className="min-w-[44px] min-h-[44px] w-11 h-11 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="min-w-0 flex-1 text-center">
                        <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] truncate">
                          {weekRangeLabel}
                        </div>
                        <button
                          type="button"
                          onClick={resetToCurrentMonth}
                          className="text-[10px] underline text-[var(--kairo-primary)] font-semibold cursor-pointer mt-0.5"
                        >
                          Jump to Today
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          setWeekAnchorDate((curr) => addDaysLocal(curr, 7));
                        }}
                        aria-label="Next week"
                        className="min-w-[44px] min-h-[44px] w-11 h-11 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {analytics.perHabitStats.map(({ habit, currentStreak }) => (
                        <div
                          key={habit.id}
                          className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-2 shadow-[var(--kairo-shadow-sm)]"
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span className="text-xs font-semibold truncate text-[var(--kairo-fg)]">
                              {habit.name}
                            </span>
                            <span className="text-[10px] font-bold text-[var(--kairo-primary)] shrink-0">
                              {currentStreak}d
                            </span>
                          </div>

                          <div className="grid grid-cols-7 gap-1">
                            {weekDays.map((dayObj) => {
                              const isToday = dayObj.dateStr === todayStr;
                              const isDone = analytics.logKeySet.has(
                                buildLogKey(habit.id, dayObj.dateStr)
                              );
                              return (
                                <button
                                  key={dayObj.dateStr}
                                  type="button"
                                  onClick={() => handleToggleCell(habit.id, dayObj.dateStr)}
                                  aria-pressed={isDone}
                                  aria-label={`Toggle ${habit.name} on ${dayObj.dateStr}`}
                                  className={`min-h-[44px] px-0.5 py-1 border rounded-[var(--kairo-radius)] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors duration-150 ${
                                    isDone
                                      ? isToday
                                        ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                                        : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                                      : isToday
                                        ? 'border-[var(--kairo-accent)] bg-[var(--kairo-today-bg)] text-[var(--kairo-fg)]'
                                        : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)]'
                                  }`}
                                >
                                  <span className="text-[9px] leading-none opacity-80">
                                    {dayObj.weekdayShort}
                                  </span>
                                  <span className="text-[10px] font-bold leading-none">
                                    {dayObj.day}
                                  </span>
                                  {isDone && <Check className="w-3 h-3 mt-0.5" strokeWidth={2.75} />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Mobile View 3: Monthly Analytics */}
                {mobileTab === 'analytics' && (
                  <div className="space-y-3 min-w-0">
                    <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => shiftMonth(-1)}
                        aria-label="Previous month"
                        className="min-w-[44px] min-h-[44px] w-11 h-11 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)] truncate">
                        {monthLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => shiftMonth(1)}
                        aria-label="Next month"
                        className="min-w-[44px] min-h-[44px] w-11 h-11 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                    {renderAnalyticsCards(true)}
                  </div>
                )}
              </div>

              {/* ── DESKTOP LAYOUT (>= 768px): Full 28–31 Day Monthly Matrix + Analytics Below ── */}
              <div className="hidden md:block space-y-5 min-w-0">
                {/* Month Navigator & Category Filter */}
                <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <RetroButton size="xs" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </RetroButton>
                    <RetroButton size="xs" onClick={resetToCurrentMonth}>
                      Today
                    </RetroButton>
                    <span className="font-pixel text-xs font-bold px-2 text-[var(--kairo-fg)]">
                      {monthLabel}
                    </span>
                    <RetroButton size="xs" onClick={() => shiftMonth(1)} aria-label="Next month">
                      <ChevronRight className="w-3.5 h-3.5" />
                    </RetroButton>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1">
                      {['ALL', ...HABIT_CATEGORIES].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            sound.playClick();
                            setCategoryFilter(cat);
                          }}
                          className={`px-2 py-1 text-[10px] font-semibold border rounded-[var(--kairo-radius)] cursor-pointer transition-colors duration-150 ${
                            categoryFilter === cat
                              ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                              : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <span className="px-2 py-1 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[var(--kairo-radius)] text-[11px] font-bold">
                      Today: {analytics.todayDone}/{analytics.todayTotal} ({analytics.todayPct}%)
                    </span>
                  </div>
                </div>

                {/* Complete Monthly Habit Matrix (28-31 columns, sticky habit column) */}
                <div className="kairo-habit-matrix-scroll border-[1.5px] border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] bg-[var(--kairo-elevated)] shadow-[var(--kairo-shadow-sm)]">
                  <table className="kairo-habit-table font-mono text-xs">
                    <thead>
                      <tr className="bg-[var(--kairo-surface)] border-b border-[var(--kairo-border-strong)]">
                        <th className="kairo-habit-sticky-hdr text-left px-3 py-2 min-w-[200px] max-w-[240px] border-b border-[var(--kairo-border-strong)]">
                          <span className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
                            HABIT
                          </span>
                        </th>
                        {monthDays.map((dayObj) => {
                          const isToday = dayObj.dateStr === todayStr;
                          return (
                            <th
                              key={dayObj.dateStr}
                              className={`px-1 py-1.5 text-center border-b border-r border-[var(--kairo-border-subtle)] min-w-[30px] select-none ${
                                isToday
                                  ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] font-bold'
                                  : 'text-[var(--kairo-muted)]'
                              }`}
                              title={dayObj.dateStr}
                            >
                              <div className="text-[9px] leading-none opacity-85">
                                {dayObj.weekdayShort}
                              </div>
                              <div className="text-[10px] leading-tight mt-0.5">
                                {String(dayObj.day).padStart(2, '0')}
                              </div>
                            </th>
                          );
                        })}
                        <th className="px-2 py-2 text-center border-b border-l border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[10px] font-bold">
                          GOAL
                        </th>
                        <th className="px-2 py-2 text-center border-b border-l border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] text-[10px] font-bold">
                          STRK
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {analytics.perHabitStats.map(({ habit, doneCount, target, currentStreak }) => (
                        <tr
                          key={habit.id}
                          className="border-b border-[var(--kairo-border-subtle)] last:border-b-0 hover:bg-[var(--kairo-surface)] transition-colors duration-150"
                        >
                          <td className="kairo-habit-sticky-col px-3 py-2 border-b border-[var(--kairo-border-subtle)] min-w-[200px] max-w-[240px]">
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <div className="min-w-0">
                                <div className="font-semibold text-[var(--kairo-fg)] truncate">
                                  {habit.name}
                                </div>
                                <div className="text-[10px] text-[var(--kairo-muted)]">
                                  {habit.category || 'FOCUS'}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  sound.playClick();
                                  setEditingHabit(habit);
                                  setIsModalOpen(true);
                                }}
                                title={`Edit ${habit.name}`}
                                aria-label={`Edit ${habit.name}`}
                                className="p-1 text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer shrink-0"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            </div>
                          </td>

                          {monthDays.map((dayObj) => {
                            const isToday = dayObj.dateStr === todayStr;
                            const isDone = analytics.logKeySet.has(
                              buildLogKey(habit.id, dayObj.dateStr)
                            );
                            return (
                              <td
                                key={dayObj.dateStr}
                                className={`p-1 text-center border-b border-r border-[var(--kairo-border-subtle)] ${
                                  isToday ? 'kairo-habit-today-cell' : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleToggleCell(habit.id, dayObj.dateStr)}
                                  aria-pressed={isDone}
                                  aria-label={`Toggle ${habit.name} on ${dayObj.dateStr}`}
                                  className={`w-[20px] h-[20px] mx-auto border-[1.5px] rounded-[2px] flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                                    isDone
                                      ? isToday
                                        ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                                        : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                                      : isToday
                                        ? 'border-[var(--kairo-accent)] bg-[var(--kairo-surface)] text-transparent hover:border-[var(--kairo-border-strong)]'
                                        : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-transparent hover:border-[var(--kairo-accent)]'
                                  }`}
                                >
                                  <Check className="w-3 h-3" strokeWidth={2.75} />
                                </button>
                              </td>
                            );
                          })}

                          <td className="px-2 py-2 text-center border-b border-l border-[var(--kairo-border-strong)] text-[11px] font-semibold whitespace-nowrap">
                            {doneCount}/{target}
                          </td>
                          <td className="px-2 py-2 text-center border-b border-l border-[var(--kairo-border-subtle)] text-[11px] font-bold text-[var(--kairo-primary)] whitespace-nowrap">
                            {currentStreak}d
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Desktop Analytics Positioned Below Tracker */}
                {renderAnalyticsCards(false)}
              </div>
            </>
          )}
        </div>
      </RetroWindow>

      <HabitModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingHabit(null);
        }}
        habit={editingHabit}
        onSave={handleSaveHabit}
        onDelete={handleDeleteHabit}
      />

      <ImportDropModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        target="habit_json"
        onConfirmImport={async ({ file, text }) => {
          const existingSnap = { habits: { habits, logs } };
          const analysis = await analyzeBackupArchive(text, {
            filename: file.name,
            existingSnapshot: existingSnap,
          });
          if (!analysis.ok) {
            return { ok: false, error: analysis.error };
          }
          const hasHabits = analysis.categories.some((c) => c.id === 'habits');
          if (!hasHabits) {
            return {
              ok: false,
              error: 'This JSON file does not contain Habit records. Use File → Backup & Restore.',
            };
          }
          const results = await executeBackupRestore(analysis, {
            selectedCategoryIds: ['habits'],
            supabaseClient: supabase,
            authUserId,
            existingSnapshot: existingSnap,
          });
          if (results.habits?.error) {
            return { ok: false, error: results.habits.error };
          }
          const addedHabits = results.habits?.newHabits || [];
          const addedLogs = results.habits?.newLogs || [];
          const nextHabits = [...habits, ...addedHabits];
          const nextLogs = [...logs, ...addedLogs];
          setHabits(nextHabits);
          setLogs(nextLogs);
          cacheHabitsState(nextHabits, nextLogs);
          setImportStatusBanner(
            `Restored ${addedHabits.length} habit(s) and ${addedLogs.length} check-in log(s).`
          );
          setTimeout(() => setImportStatusBanner(''), 6000);
          return { ok: true };
        }}
      />
    </>
  );
}
