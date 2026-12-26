import React, { useState, useMemo, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  format,
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  isSameMonth,
  isSameDay,
  parseISO,
  addWeeks,
  subWeeks,
} from 'date-fns';
import { sound } from '../utils/audio';
import { supabase } from '../utils/storage';
import { mergeScheduledStudyItems, studySourceLabel, countStudySources } from '../utils/studySchedule';
import Tabs from './ui/Tabs';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';

// Priority weights for sorting: HIGH > [C] > MEDIUM > LOW
export const PRIORITY_WEIGHTS = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export default function CalendarDesk({
  tasks,
  googleEvents = [],
  googleSyncStatus = null,
  classroomItems = null,
  syllabusItems = [],
  studyTasks = null,
  onOpenClassroomTopic,
  activeView,
  setActiveView,
  selectedDate,
  onSelectDate,
  onQuickAddTaskOnDate,
  onOpenGoogleSync,
  onToggleTask,
  onEditTask,
}) {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDayObj, setSelectedDayObj] = useState(new Date());
  const [overflowModalDate, setOverflowModalDate] = useState(null);
  const [fetchedClassroomItems, setFetchedClassroomItems] = useState(null);
  const hasClassroomProps = Array.isArray(classroomItems) || Array.isArray(studyTasks);

  useEffect(() => {
    // App owns and refreshes both curriculum collections. Do not overwrite fresh props
    // with a separate fetch that can finish after a schedule update.
    if (hasClassroomProps) return;
    let isMounted = true;

    const loadScheduledClassroom = async () => {
      if (!supabase) return;
      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (!isMounted) return;
        if (userError || !user?.id) {
          setFetchedClassroomItems(null);
          return;
        }

        const { data, error } = await supabase
          .from('classroom')
          .select('*')
          .eq('user_id', user.id)
          .not('scheduled_date', 'is', null)
          .order('sort_order', { ascending: true });

        if (!error && Array.isArray(data) && isMounted) {
          setFetchedClassroomItems(data);
        } else if (error) {
          console.warn('CalendarDesk Supabase classroom fetch warning:', error.message);
        }
      } catch (err) {
        console.warn('CalendarDesk classroom fetch error:', err);
      }
    };

    loadScheduledClassroom();

    const handleClassroomUpdated = (e) => {
      if (Array.isArray(e?.detail)) {
        setFetchedClassroomItems(e.detail.filter((item) => item?.scheduled_date));
      } else {
        loadScheduledClassroom();
      }
    };
    window.addEventListener('retrocal_classroom_updated', handleClassroomUpdated);

    let authSubscription = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setFetchedClassroomItems(null);
        } else {
          loadScheduledClassroom();
        }
      });
      authSubscription = data?.subscription || null;
    }

    return () => {
      isMounted = false;
      window.removeEventListener('retrocal_classroom_updated', handleClassroomUpdated);
      authSubscription?.unsubscribe();
    };
  }, [hasClassroomProps]);

  const scheduledClassroomItems = useMemo(() => {
    // App supplies the same owner-scoped study rows used by Task Desk.
    if (Array.isArray(studyTasks)) return studyTasks;
    const classes = Array.isArray(classroomItems) ? classroomItems : fetchedClassroomItems ?? [];
    return mergeScheduledStudyItems(classes, syllabusItems);
  }, [studyTasks, fetchedClassroomItems, classroomItems, syllabusItems]);

  useEffect(() => {
    if (selectedDate) {
      try {
        const parsed = parseISO(selectedDate);
        if (!isNaN(parsed.getTime())) {
          setSelectedDayObj(parsed);
        }
      } catch {}
    }
  }, [selectedDate]);

  const handlePrev = () => {
    sound.playClick();
    if (activeView === 'month') {
      setCurrentMonth(subMonths(currentMonth, 1));
    } else if (activeView === 'week') {
      const nextDay = subWeeks(selectedDayObj, 1);
      setSelectedDayObj(nextDay);
      onSelectDate(format(nextDay, 'yyyy-MM-dd'));
    } else {
      const nextDay = addDays(selectedDayObj, -1);
      setSelectedDayObj(nextDay);
      onSelectDate(format(nextDay, 'yyyy-MM-dd'));
    }
  };

  const handleNext = () => {
    sound.playClick();
    if (activeView === 'month') {
      setCurrentMonth(addMonths(currentMonth, 1));
    } else if (activeView === 'week') {
      const nextDay = addWeeks(selectedDayObj, 1);
      setSelectedDayObj(nextDay);
      onSelectDate(format(nextDay, 'yyyy-MM-dd'));
    } else {
      const nextDay = addDays(selectedDayObj, 1);
      setSelectedDayObj(nextDay);
      onSelectDate(format(nextDay, 'yyyy-MM-dd'));
    }
  };

  const handleToday = () => {
    sound.playClick();
    const today = new Date();
    setCurrentMonth(today);
    setSelectedDayObj(today);
    onSelectDate(format(today, 'yyyy-MM-dd'));
  };

  const handleDayClick = (day) => {
    sound.playClick();
    setSelectedDayObj(day);
    onSelectDate(format(day, 'yyyy-MM-dd'));
  };

  // Combine tasks, scheduled classroom lectures & Google Events for a specific date string
  const getItemsForDate = (dateStr) => {
    const dayTasks = tasks
      .filter((t) => String(t.date ?? '').slice(0, 10) === dateStr)
      .map((t) => ({
        ...t,
        isTask: true,
        sortWeight: PRIORITY_WEIGHTS[(t.priority || '').toUpperCase()] || 0,
      }));

    const dayClasses = scheduledClassroomItems
      .filter((s) => s.scheduled_date && String(s.scheduled_date).slice(0, 10) === dateStr)
      .map((s) => ({
        ...s,
        isClass: true,
        title: s.topic,
        sortWeight: 2.5, // Prioritized above MEDIUM (2) and LOW (1), right below HIGH (3)
      }));

    const sortedCombined = [...dayTasks, ...dayClasses].sort((a, b) => {
      if (a.sortWeight !== b.sortWeight) {
        return b.sortWeight - a.sortWeight;
      }
      if (a.isClass && b.isClass) {
        const ordA = typeof a.sort_order === 'number' ? a.sort_order : Number.MAX_SAFE_INTEGER;
        const ordB = typeof b.sort_order === 'number' ? b.sort_order : Number.MAX_SAFE_INTEGER;
        if (ordA !== ordB) return ordA - ordB;
        return (a.topic || '').localeCompare(b.topic || '');
      }
      return (a.time || '00:00').localeCompare(b.time || '00:00');
    });

    const dayGCal = googleEvents
      .filter((e) => e.date === dateStr)
      .map((e) => ({ ...e, isGCal: true }));
    return [...sortedCombined, ...dayGCal];
  };

  const headerTitle = useMemo(() => {
    if (activeView === 'month') {
      return format(currentMonth, 'MMMM yyyy').toUpperCase();
    }
    if (activeView === 'week') {
      const weekStart = startOfWeek(selectedDayObj, { weekStartsOn: 0 });
      const weekEnd = endOfWeek(selectedDayObj, { weekStartsOn: 0 });
      return `${format(weekStart, 'MMM d')} - ${format(weekEnd, 'MMM d, yyyy')}`.toUpperCase();
    }
    return format(selectedDayObj, 'EEEE, MMMM d, yyyy').toUpperCase();
  }, [activeView, currentMonth, selectedDayObj]);

  const monthDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart, { weekStartsOn: 0 });
    const endDate = endOfWeek(monthEnd, { weekStartsOn: 0 });

    const days = [];
    let day = startDate;
    while (day <= endDate) {
      days.push(day);
      day = addDays(day, 1);
    }
    return days;
  }, [currentMonth]);

  const weekDays = useMemo(() => {
    const weekStart = startOfWeek(selectedDayObj, { weekStartsOn: 0 });
    const days = [];
    for (let i = 0; i < 7; i++) {
      days.push(addDays(weekStart, i));
    }
    return days;
  }, [selectedDayObj]);

  const dayHours = useMemo(() => {
    const hours = [];
    for (let i = 8; i <= 21; i++) {
      hours.push(String(i).padStart(2, '0') + ':00');
    }
    return hours;
  }, []);

  const overflowItems = useMemo(() => {
    if (!overflowModalDate) return [];
    return getItemsForDate(overflowModalDate);
  }, [overflowModalDate, tasks, scheduledClassroomItems, googleEvents]);

  return (
    <div className="space-y-3 font-mono">
      {/* Simplified Calendar Header */}
      <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <Tabs
          size="sm"
          value={activeView}
          onChange={setActiveView}
          items={[
            { id: 'month', label: 'Month' },
            { id: 'week', label: 'Week' },
            { id: 'day', label: 'Day' },
          ]}
        />

        {/* Center Navigation */}
        <div className="flex items-center gap-1.5 w-full md:w-auto justify-between md:justify-center">
          <button
            type="button"
            onClick={handlePrev}
            className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 w-7 h-7 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer transition-colors duration-150 shrink-0"
            title="Previous period"
            aria-label="Previous period"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleToday}
            className="min-h-[40px] md:min-h-0 px-2.5 h-7 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:bg-[var(--kairo-accent)] hover:text-[var(--kairo-accent-fg)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] font-semibold text-[11px] cursor-pointer transition-colors duration-150 shrink-0"
          >
            Today
          </button>

          <span className="font-pixel font-bold text-[11px] md:text-xs px-1.5 md:px-2 text-center min-w-0 flex-1 md:flex-none md:min-w-[175px] truncate text-[var(--kairo-fg)]">
            {headerTitle}
          </span>

          <button
            type="button"
            onClick={handleNext}
            className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 w-7 h-7 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center cursor-pointer transition-colors duration-150 shrink-0"
            title="Next period"
            aria-label="Next period"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Google Calendar Status Indicator */}
        <button
          type="button"
          onClick={() => {
            sound.playClick();
            onOpenGoogleSync();
          }}
          className="min-h-[40px] md:min-h-0 px-2.5 h-7 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-[11px] font-mono flex items-center gap-1.5 cursor-pointer transition-colors duration-150"
          title={
            googleSyncStatus?.lastSyncedAt
              ? `Last synced ${new Date(googleSyncStatus.lastSyncedAt).toLocaleTimeString()}`
              : 'Configure Google Calendar Sync'
          }
        >
          <span
            className={`w-2 h-2 rounded-full ${
              googleSyncStatus?.conflicts?.length > 0
                ? 'bg-[var(--kairo-danger)]'
                : googleSyncStatus?.status === 'reconnect_required'
                  ? 'bg-[#F3701E]'
                  : googleSyncStatus?.status === 'connected'
                    ? 'bg-emerald-500'
                    : googleEvents.length > 0
                      ? 'bg-[var(--kairo-primary)]'
                      : 'bg-[var(--kairo-muted)]'
            }`}
          />
          <span>
            {googleSyncStatus?.conflicts?.length > 0
              ? `G-Cal: ${googleSyncStatus.conflicts.length} conflict`
              : googleSyncStatus?.status === 'reconnect_required'
                ? 'G-Cal: Reconnect'
                : googleSyncStatus?.status === 'connected'
                  ? `G-Cal: ${googleEvents.length} synced`
                  : `G-Cal: ${googleEvents.length}`}
          </span>
        </button>
      </div>

      {/* VIEW 1: MONTHLY MATRIX */}
      {activeView === 'month' && (
        <div className="space-y-3">
          <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] overflow-hidden">
            <div className="grid grid-cols-7 border-b border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] text-center font-pixel text-[10px] py-1.5 font-bold">
              {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((lbl) => (
                <div key={lbl}>
                  <span className="md:hidden">{lbl[0]}</span>
                  <span className="hidden md:inline">{lbl}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--kairo-border-subtle)]">
              {monthDays.map((day, idx) => {
                const dateStr = format(day, 'yyyy-MM-dd');
                const isCurrentMonth = isSameMonth(day, currentMonth);
                const isSelected = isSameDay(day, selectedDayObj);
                const isToday = isSameDay(day, new Date());
                const items = getItemsForDate(dateStr);
                const taskCount = items.filter((i) => i.isTask).length;
                const studyCounts = countStudySources(items.filter((i) => i.isClass));
                const gcalCount = items.filter((i) => i.isGCal).length;
                const hasHighPriority = items.some(
                  (i) => i.isTask && !i.completed && (i.priority || '').toUpperCase() === 'HIGH'
                );

                return (
                  <div
                    key={idx}
                    onClick={() => handleDayClick(day)}
                    style={isToday ? { backgroundColor: 'var(--kairo-today-bg)' } : undefined}
                    className={`group min-w-0 min-h-[54px] md:min-h-[96px] p-1 md:p-1.5 flex flex-col justify-between cursor-pointer transition-colors duration-150 ${
                      isSelected
                        ? 'ring-2 ring-[var(--kairo-primary)] ring-inset bg-[var(--kairo-surface)]'
                        : 'hover:bg-[var(--kairo-surface)]'
                    } ${!isCurrentMonth ? 'opacity-40' : ''}`}
                  >
                    {/* Date Header */}
                    <div className="flex items-center justify-center md:justify-between text-[11px] gap-1">
                      <span
                        className={`shrink-0 w-6 h-6 md:w-5 md:h-5 rounded-[var(--kairo-radius)] flex items-center justify-center font-mono font-bold ${
                          isToday
                            ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border border-[var(--kairo-border-strong)]'
                            : 'text-[var(--kairo-fg)]'
                        }`}
                      >
                        {format(day, 'd')}
                      </span>

                      <div className="hidden md:flex min-w-0 flex-wrap justify-end items-center gap-0.5">
                        {studyCounts.total > 0 && (
                          <span
                            className="text-[9px] font-mono font-bold bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1 rounded-[2px] leading-tight"
                            title={`${studyCounts.total} scheduled study topics · ${studyCounts.title}`}
                          >
                            {studyCounts.total}{studyCounts.suffix}
                          </span>
                        )}
                        {taskCount > 0 && (
                          <span
                            className="text-[9px] font-mono font-bold border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)] px-1 rounded-[2px] leading-tight"
                            title={`${taskCount} tasks`}
                          >
                            {taskCount}T
                          </span>
                        )}
                        {gcalCount > 0 && (
                          <span
                            className="text-[9px] font-mono border border-[var(--kairo-border-subtle)] text-[var(--kairo-muted)] px-1 rounded-[2px] leading-tight"
                            title={`${gcalCount} Google events`}
                          >
                            G
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Mobile Dot Indicators (< 768px) */}
                    {items.length > 0 && (
                      <div className="flex md:hidden items-center justify-center gap-1 py-0.5">
                        {(hasHighPriority || isToday) && taskCount > 0 && (
                          <span className="w-2 h-2 rounded-full bg-[var(--kairo-accent)] border border-[var(--kairo-border-strong)]" />
                        )}
                        {(studyCounts.total > 0 || gcalCount > 0) && (
                          <span className="w-2 h-2 rounded-full bg-[var(--kairo-primary)] border border-[var(--kairo-border-strong)]" />
                        )}
                        {taskCount > 0 && !hasHighPriority && !isToday && (
                          <span className="w-2 h-2 rounded-full bg-[var(--kairo-fg)] opacity-75" />
                        )}
                      </div>
                    )}

                    {/* Desktop Preview Items (hidden on mobile < 768px) */}
                    <div className="hidden md:block space-y-1 mt-1 overflow-hidden flex-1">
                      {items.slice(0, 2).map((item, i) => {
                        if (item.isClass) {
                          return (
                            <button
                              key={item.calendarKey || item.id || i}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                sound.playClick();
                                onOpenClassroomTopic?.(item);
                              }}
                              style={{ backgroundColor: 'var(--kairo-class-bg)' }}
                              className={`w-full min-w-0 flex items-center gap-1 text-left text-[10px] px-1 py-0.5 border border-[var(--kairo-primary)] rounded-[2px] font-mono leading-tight cursor-pointer transition-colors duration-150 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] ${
                                item.is_learned
                                  ? 'line-through opacity-65 text-[var(--kairo-muted)]'
                                  : 'text-[var(--kairo-fg)] font-semibold'
                              }`}
                              title={`${studySourceLabel(item)} ${item.subject}: ${item.topic} (Click to open scheduled topic)`}
                            >
                              <span className="shrink-0 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1 text-[8px] font-bold rounded-[1px]" title={studySourceLabel(item)}>
                                {studySourceLabel(item)}
                              </span>
                              <span className="min-w-0 truncate">{item.topic}</span>
                            </button>
                          );
                        }

                        const isHighPriority = (item.priority || '').toUpperCase() === 'HIGH';

                        if (item.isGCal) {
                          return (
                            <div
                              key={i}
                              style={{ backgroundColor: 'var(--kairo-gcal-bg)' }}
                              className="text-[10px] truncate px-1 py-0.5 border border-dashed border-[var(--kairo-primary)] rounded-[2px] font-mono leading-tight text-[var(--kairo-fg)]"
                              title={`[G-Cal] ${item.title}`}
                            >
                              [G] {item.title}
                            </div>
                          );
                        }

                        return (
                          <div
                            key={item.calendarKey || item.id || i}
                            className={`text-[10px] truncate px-1 py-0.5 border rounded-[2px] font-mono leading-tight ${
                              item.completed
                                ? 'line-through text-[var(--kairo-muted)] bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)] opacity-60'
                                : isHighPriority
                                  ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] font-bold'
                                  : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)]'
                            }`}
                            title={item.title}
                          >
                            {isHighPriority ? `! ${item.title}` : `• ${item.title}`}
                          </div>
                        );
                      })}

                      {items.length > 2 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            sound.playClick();
                            setOverflowModalDate(dateStr);
                          }}
                          className="text-[10px] font-mono font-bold text-[var(--kairo-primary)] hover:underline pl-0.5 cursor-pointer block text-left"
                          title={`View all ${items.length} events on ${dateStr}`}
                        >
                          +{items.length - 2} more
                        </button>
                      )}
                    </div>

                    {/* Desktop Quick Add Task button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        sound.playClick();
                        onQuickAddTaskOnDate(dateStr);
                      }}
                      className="hidden md:inline-block self-end text-[10px] font-mono font-bold border border-[var(--kairo-border-subtle)] px-1 rounded-[2px] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] cursor-pointer transition-opacity duration-150"
                      title={`Add task on ${dateStr}`}
                      aria-label={`Add task on ${dateStr}`}
                    >
                      +
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}

      {/* VIEW 2: WEEKLY VIEW */}
      {activeView === 'week' && (
        <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] overflow-x-auto">
          <div className="grid grid-cols-7 min-w-[700px] divide-x divide-[var(--kairo-border-subtle)]">
            {weekDays.map((day, idx) => {
              const dateStr = format(day, 'yyyy-MM-dd');
              const isToday = isSameDay(day, new Date());
              const isSelected = isSameDay(day, selectedDayObj);
              const items = getItemsForDate(dateStr);

              return (
                <div key={idx} className="flex flex-col min-h-[340px]">
                  <div
                    onClick={() => handleDayClick(day)}
                    className={`p-2 border-b border-[var(--kairo-border-subtle)] text-center cursor-pointer transition-colors duration-150 ${
                      isToday
                        ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                        : isSelected
                          ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                          : 'bg-[var(--kairo-surface)] hover:bg-[var(--kairo-bg)]'
                    }`}
                  >
                    <div className="text-[10px] font-pixel uppercase">{format(day, 'EEE')}</div>
                    <div className="text-base font-mono font-bold">{format(day, 'd')}</div>
                  </div>

                  <div className="p-1.5 space-y-1.5 flex-1 overflow-y-auto bg-[var(--kairo-elevated)]">
                    {items.length === 0 ? (
                      <div className="text-center text-[11px] text-[var(--kairo-muted)] py-6 italic">
                        Free
                      </div>
                    ) : (
                      items.map((item, i) => {
                        if (item.isClass) {
                          return (
                            <button
                              key={item.calendarKey || item.id || i}
                              type="button"
                              onClick={() => {
                                sound.playClick();
                                onOpenClassroomTopic?.(item);
                              }}
                              style={{ backgroundColor: 'var(--kairo-class-bg)' }}
                              className={`w-full text-left p-2 border border-[var(--kairo-primary)] rounded-[var(--kairo-radius)] text-xs font-mono cursor-pointer hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] group transition-colors duration-150 ${
                                item.is_learned ? 'opacity-70' : ''
                              }`}
                              title={`${studySourceLabel(item)} ${item.subject}: ${item.topic}`}
                            >
                              <div className="flex items-center flex-wrap justify-between gap-1 mb-0.5">
                                <span className="text-[9px] font-bold bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1 rounded-[2px] group-hover:bg-[var(--kairo-elevated)] group-hover:text-[var(--kairo-fg)]">
                                  {studySourceLabel(item)}
                                </span>
                                {item.is_learned && (
                                  <span className="text-[9px] border border-current px-1 rounded-[2px]">
                                    [LRN]
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] opacity-75 truncate">{item.subject}</div>
                              <div
                                className={`font-semibold text-[11px] leading-tight break-words ${
                                  item.is_learned ? 'line-through' : ''
                                }`}
                              >
                                {item.topic}
                              </div>
                            </button>
                          );
                        }

                        const isHighPriority = (item.priority || '').toUpperCase() === 'HIGH';

                        return (
                          <div
                            key={item.calendarKey || item.id || i}
                            style={
                              item.isGCal ? { backgroundColor: 'var(--kairo-gcal-bg)' } : undefined
                            }
                            className={`p-2 border rounded-[var(--kairo-radius)] text-xs font-mono ${
                              item.isGCal
                                ? 'border-dashed border-[var(--kairo-primary)]'
                                : item.completed
                                  ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)] opacity-60 line-through'
                                  : isHighPriority
                                    ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-strong)] border-l-4 border-l-[var(--kairo-accent)]'
                                    : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] text-[var(--kairo-muted)] mb-0.5">
                              <span className="font-bold">
                                {item.isGCal ? '[G] G-CAL' : item.time || 'All Day'}
                              </span>
                              {isHighPriority && !item.completed && (
                                <span className="text-[var(--kairo-accent)] font-bold">! HIGH</span>
                              )}
                              {item.isGCal && <span>{item.startTime}</span>}
                            </div>

                            <div className="font-semibold text-[11px] leading-tight break-words">
                              {item.title}
                            </div>

                            {item.isTask && (
                              <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-[var(--kairo-border-subtle)]">
                                <button
                                  type="button"
                                  onClick={() => onToggleTask(item)}
                                  className="text-[10px] font-semibold underline hover:text-[var(--kairo-primary)] cursor-pointer"
                                >
                                  {item.completed ? 'Done' : 'Complete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditTask(item)}
                                  className="text-[10px] hover:text-[var(--kairo-primary)] cursor-pointer"
                                >
                                  Edit
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="p-1.5 border-t border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] text-center">
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        onQuickAddTaskOnDate(dateStr);
                      }}
                      className="w-full text-[10px] font-semibold border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] py-1 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] cursor-pointer transition-colors duration-150"
                    >
                      + Add
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 3: DAILY VIEW */}
      {activeView === 'day' && (
        <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] overflow-hidden">
          <div className="bg-[var(--kairo-surface)] border-b border-[var(--kairo-border-subtle)] p-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-pixel text-xs sm:text-sm font-bold text-[var(--kairo-fg)]">
                {format(selectedDayObj, 'EEEE, MMMM d, yyyy').toUpperCase()}
              </h3>
              <p className="text-xs font-mono text-[var(--kairo-muted)] mt-0.5">
                {getItemsForDate(format(selectedDayObj, 'yyyy-MM-dd')).length} scheduled items
              </p>
            </div>
            <RetroButton
              variant="accent"
              size="sm"
              onClick={() => onQuickAddTaskOnDate(format(selectedDayObj, 'yyyy-MM-dd'))}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Schedule Task</span>
            </RetroButton>
          </div>

          {/* Scheduled [C] Study Topics */}
          {(() => {
            const dayClasses = getItemsForDate(format(selectedDayObj, 'yyyy-MM-dd')).filter(
              (item) => item.isClass
            );
            if (dayClasses.length === 0) return null;
            return (
              <div className="border-b border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] p-3 space-y-2">
                <div className="font-pixel text-[10px] font-bold text-[var(--kairo-primary)]">
                  SCHEDULED STUDY TOPICS ({dayClasses.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {dayClasses.map((clsItem, idx) => (
                    <button
                      key={clsItem.calendarKey || clsItem.id || idx}
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        onOpenClassroomTopic?.(clsItem);
                      }}
                      style={{ backgroundColor: 'var(--kairo-class-bg)' }}
                      className="text-left p-2.5 border border-[var(--kairo-primary)] rounded-[var(--kairo-radius)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] cursor-pointer flex items-center justify-between gap-2 group transition-colors duration-150"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                          <span className="font-mono text-[9px] font-bold bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1 rounded-[2px] group-hover:bg-[var(--kairo-elevated)] group-hover:text-[var(--kairo-fg)]">
                            {studySourceLabel(clsItem)}
                          </span>
                          <span className="text-[10px] opacity-80 truncate">{clsItem.subject}</span>
                        </div>
                        <div
                          className={`text-xs font-semibold truncate ${
                            clsItem.is_learned ? 'line-through opacity-60' : ''
                          }`}
                        >
                          {clsItem.topic}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] font-bold shrink-0">Open →</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Hourly Timeline */}
          <div className="divide-y divide-[var(--kairo-border-subtle)] max-h-[480px] overflow-y-auto">
            {dayHours.map((hourStr, idx) => {
              const dateStr = format(selectedDayObj, 'yyyy-MM-dd');
              const allDayItems = getItemsForDate(dateStr);
              const hourItems = allDayItems.filter((item) => {
                if (item.isClass) return false;
                const itemTime = item.isGCal ? item.startTime : item.time;
                if (!itemTime) return false;
                return itemTime.split(':')[0] === hourStr.split(':')[0];
              });

              return (
                <div
                  key={idx}
                  className="flex min-h-[48px] group hover:bg-[var(--kairo-surface)] transition-colors"
                >
                  <div className="w-16 sm:w-20 border-r border-[var(--kairo-border-subtle)] p-2 font-mono text-xs font-semibold bg-[var(--kairo-surface)] text-[var(--kairo-muted)] flex items-start justify-center shrink-0 select-none">
                    {hourStr}
                  </div>

                  <div className="flex-1 p-2 space-y-1.5">
                    {hourItems.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onQuickAddTaskOnDate(dateStr, hourStr)}
                        className="min-h-[40px] md:min-h-0 opacity-75 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 text-[11px] font-mono text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] border border-dashed border-[var(--kairo-border-subtle)] px-2 py-1 w-full text-left rounded-[var(--kairo-radius)] cursor-pointer transition-opacity duration-150"
                      >
                        + Schedule at {hourStr}
                      </button>
                    ) : (
                      hourItems.map((item, i) => {
                        const isHigh = (item.priority || '').toUpperCase() === 'HIGH';
                        return (
                          <div
                            key={item.calendarKey || item.id || i}
                            style={
                              item.isGCal ? { backgroundColor: 'var(--kairo-gcal-bg)' } : undefined
                            }
                            className={`p-2 border rounded-[var(--kairo-radius)] flex items-start justify-between gap-2 ${
                              item.isGCal
                                ? 'border-dashed border-[var(--kairo-primary)]'
                                : item.completed
                                  ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)] opacity-60 line-through'
                                  : isHigh
                                    ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-strong)] border-l-4 border-l-[var(--kairo-accent)]'
                                    : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                            }`}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 text-[11px]">
                                <span
                                  className={`px-1.5 py-0.5 rounded-[2px] text-[9px] font-bold ${
                                    item.isGCal
                                      ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                                      : isHigh
                                        ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                                        : 'bg-[var(--kairo-bg)] text-[var(--kairo-fg)]'
                                  }`}
                                >
                                  {item.isGCal ? '[G] GOOGLE CAL' : isHigh ? '! HIGH' : 'TASK'}
                                </span>
                                <span className="font-semibold text-[var(--kairo-muted)]">
                                  {item.isGCal ? `${item.startTime} - ${item.endTime}` : item.time}
                                </span>
                              </div>
                              <div className="font-semibold text-sm mt-1">{item.title}</div>
                            </div>

                            {item.isTask && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onToggleTask(item)}
                                  className="px-2 py-1 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-[11px] bg-[var(--kairo-elevated)] cursor-pointer"
                                >
                                  {item.completed ? 'Undo' : 'Done'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditTask(item)}
                                  className="px-2 py-1 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-[11px] bg-[var(--kairo-elevated)] cursor-pointer"
                                >
                                  Edit
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Full selected-day agenda for every view and screen size. */}
      {(() => {
        const selectedDateStr = format(selectedDayObj, 'yyyy-MM-dd');
        const selectedDayItems = getItemsForDate(selectedDateStr);
        return (
          <div role="region" aria-label="Selected day agenda" className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--kairo-border-subtle)]">
              <div className="min-w-0">
                <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)] truncate">
                  AGENDA · {format(selectedDayObj, 'EEE, MMM d, yyyy').toUpperCase()}
                </div>
                <div className="text-[11px] text-[var(--kairo-muted)]">
                  {selectedDayItems.length}{' '}
                  {selectedDayItems.length === 1 ? 'scheduled item' : 'scheduled items'}
                </div>
              </div>
              <RetroButton
                variant="accent"
                size="sm"
                onClick={() => onQuickAddTaskOnDate(selectedDateStr)}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </RetroButton>
            </div>

            {selectedDayItems.length === 0 ? (
              <div className="text-xs text-[var(--kairo-muted)] py-3 text-center">
                Nothing scheduled for this day.
              </div>
            ) : (
              <div className="space-y-2">
                {selectedDayItems.map((item, idx) => {
                  if (item.isClass) {
                    return (
                      <button
                        key={item.calendarKey || item.id || idx}
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          onOpenClassroomTopic?.(item);
                        }}
                        style={{ backgroundColor: 'var(--kairo-class-bg)' }}
                        className="w-full min-h-[44px] text-left p-2.5 border border-[var(--kairo-primary)] rounded-[var(--kairo-radius)] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                            <span className="bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1.5 py-0.5 rounded-[2px] font-bold">
                              {studySourceLabel(item)}
                            </span>
                            <span className="text-[var(--kairo-muted)] truncate">{item.subject}</span>
                          </div>
                          <div className={`text-xs font-semibold text-[var(--kairo-fg)] mt-1 break-words ${item.is_learned ? 'line-through opacity-65' : ''}`}>
                            {item.topic}
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-[var(--kairo-primary)] shrink-0">
                          Open →
                        </span>
                      </button>
                    );
                  }

                  if (item.isGCal) {
                    return (
                      <div
                        key={idx}
                        style={{ backgroundColor: 'var(--kairo-gcal-bg)' }}
                        className="p-2.5 border border-dashed border-[var(--kairo-primary)] rounded-[var(--kairo-radius)] text-xs"
                      >
                        <div className="text-[10px] text-[var(--kairo-primary)] font-bold">
                          [G] {item.startTime || 'All Day'}
                        </div>
                        <div className="font-semibold text-[var(--kairo-fg)] mt-0.5">
                          {item.title}
                        </div>
                      </div>
                    );
                  }

                  const isHigh = (item.priority || '').toUpperCase() === 'HIGH';
                  return (
                    <div
                      key={item.calendarKey || item.id || idx}
                      className={`p-2.5 border rounded-[var(--kairo-radius)] flex items-center justify-between gap-2 ${
                        item.completed
                          ? 'opacity-60 line-through bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                          : isHigh
                            ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-strong)] border-l-4 border-l-[var(--kairo-accent)]'
                            : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-[var(--kairo-muted)] font-semibold">
                          {item.time || 'All Day'} · {item.priority || 'MEDIUM'} · {item.tag || '#WORK'}
                        </div>
                        <div className="text-xs font-semibold text-[var(--kairo-fg)] mt-0.5 break-words">
                          {item.title}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleTask(item)}
                          className="min-h-[40px] px-2.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-[11px] font-semibold cursor-pointer"
                        >
                          {item.completed ? 'Undo' : 'Done'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTask(item)}
                          className="min-h-[40px] px-2.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-[11px] cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Unified Legend Bar */}
      <div className="p-2.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] flex items-center justify-between flex-wrap gap-3 text-[11px] font-mono">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--kairo-accent)] border border-[var(--kairo-border-strong)] inline-block" />
            <span>Today / High Priority</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-1 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] text-[9px] font-bold rounded-[2px]">[C]</span>
            <span>Classroom</span>
            <span className="px-1 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] text-[9px] font-bold rounded-[2px]">[S]</span>
            <span>Syllabus</span>
            <span className="text-[10px] text-[var(--kairo-muted)]">[C] [S] = Shared topic</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="px-1 border border-dashed border-[var(--kairo-primary)] text-[9px] rounded-[2px]">
              [G]
            </span>
            <span>Google Event</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            sound.playClick();
            onOpenGoogleSync();
          }}
          className="underline font-semibold text-[var(--kairo-primary)] hover:text-[var(--kairo-accent)] cursor-pointer"
        >
          Manage Google Sync →
        </button>
      </div>

      {/* "+N more" Complete Daily Event List Modal */}
      <Modal
        isOpen={Boolean(overflowModalDate)}
        onClose={() => setOverflowModalDate(null)}
        maxWidth="max-w-lg"
      >
        <RetroWindow
          title={`AGENDA // ${overflowModalDate || ''}`}
          subtitle={`${overflowItems.length} ITEMS`}
          onClose={() => setOverflowModalDate(null)}
          headerActions={
            <RetroButton
              variant="accent"
              size="xs"
              onClick={() => {
                const target = overflowModalDate;
                setOverflowModalDate(null);
                onQuickAddTaskOnDate?.(target);
              }}
            >
              + Add Task
            </RetroButton>
          }
        >
          <div className="space-y-2 max-h-[60vh] overflow-y-auto font-mono text-xs">
            {overflowItems.map((item, idx) => {
              if (item.isClass) {
                return (
                  <button
                    key={item.calendarKey || item.id || idx}
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setOverflowModalDate(null);
                      onOpenClassroomTopic?.(item);
                    }}
                    style={{ backgroundColor: 'var(--kairo-class-bg)' }}
                    className="w-full text-left p-2.5 border border-[var(--kairo-primary)] rounded-[var(--kairo-radius)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] cursor-pointer flex items-center justify-between gap-2 group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                        <span className="text-[9px] font-bold bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1 rounded-[2px] group-hover:bg-[var(--kairo-elevated)] group-hover:text-[var(--kairo-fg)]">
                          {studySourceLabel(item)}
                        </span>
                        <span className="text-[10px] opacity-80 truncate">{item.subject}</span>
                      </div>
                      <div className={`font-semibold ${item.is_learned ? 'line-through opacity-60' : ''}`}>
                        {item.topic}
                      </div>
                    </div>
                    <span className="text-[11px] font-bold shrink-0">Open →</span>
                  </button>
                );
              }

              if (item.isGCal) {
                return (
                  <div
                    key={idx}
                    style={{ backgroundColor: 'var(--kairo-gcal-bg)' }}
                    className="p-2.5 border border-dashed border-[var(--kairo-primary)] rounded-[var(--kairo-radius)]"
                  >
                    <div className="text-[10px] font-bold text-[var(--kairo-primary)]">
                      [G] Google Calendar {item.startTime ? `· ${item.startTime}` : ''}
                    </div>
                    <div className="font-semibold mt-0.5">{item.title}</div>
                  </div>
                );
              }

              const isHigh = (item.priority || '').toUpperCase() === 'HIGH';
              return (
                <div
                  key={item.calendarKey || item.id || idx}
                  className={`p-2.5 border rounded-[var(--kairo-radius)] flex items-center justify-between gap-2 ${
                    item.completed
                      ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)] opacity-60'
                      : isHigh
                        ? 'bg-[var(--kairo-elevated)] border-[var(--kairo-border-strong)] border-l-4 border-l-[var(--kairo-accent)]'
                        : 'bg-[var(--kairo-elevated)] border-[var(--kairo-border-subtle)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`font-semibold ${item.completed ? 'line-through' : ''}`}>
                      {isHigh ? '! ' : ''}
                      {item.title}
                    </div>
                    <div className="text-[10px] text-[var(--kairo-muted)] mt-0.5">
                      {item.time || 'All day'} · {item.priority || 'MEDIUM'} · {item.tag || '#WORK'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleTask(item)}
                      className="px-2 py-1 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-[10px] cursor-pointer"
                    >
                      {item.completed ? 'Undo' : 'Done'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOverflowModalDate(null);
                        onEditTask(item);
                      }}
                      className="px-2 py-1 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-[10px] cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </RetroWindow>
      </Modal>
    </div>
  );
}
