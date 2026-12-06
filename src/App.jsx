import React, { useState, useEffect, useRef } from 'react';
import RetroMenuBar from './components/RetroMenuBar';
import RetroWindow from './components/RetroWindow';
import TaskDesk from './components/TaskDesk';
import CalendarDesk from './components/CalendarDesk';
import TaskModal from './components/TaskModal';
import AuthModal from './components/AuthModal';
import GoogleSyncModal from './components/GoogleSyncModal';
import ApiGuideModal from './components/ApiGuideModal';
import RetroAlertModal from './components/RetroAlertModal';
import HelpModal from './components/HelpModal';
import RetroPomodoro from './RetroPomodoro';
import SyllabusDesk, { INITIAL_SYLLABUS } from './SyllabusDesk';
import ChatDesk from './ChatDesk';
import PowerNapOverlay from './PowerNapOverlay';
import CourseDesk from './CourseDesk';
import Tabs from './components/ui/Tabs';
import RetroButton from './components/ui/RetroButton';
import { storage, supabase } from './utils/storage';
import { notifications } from './utils/notifications';
import { googleCalendar } from './utils/googleCalendar';
import { sound } from './utils/audio';
import {
  getSavedTheme,
  getSavedDensity,
  applyThemePreferences,
} from './utils/theme';
import {
  LayoutGrid,
  CheckSquare,
  Calendar as CalendarIcon,
  Tv,
  BookOpen,
  Terminal,
  Plus,
} from 'lucide-react';

const TAB_META = {
  workspace: { title: 'Workspace', subtitle: 'Tasks & calendar in synchronized split view.' },
  tasks: { title: 'Tasks', subtitle: 'Priorities, deadlines, and focused execution.' },
  calendar: { title: 'Calendar', subtitle: 'Schedule, study sessions, and Google Calendar.' },
  classroom: { title: 'Classroom', subtitle: 'Structured lectures with fetch-once caching.' },
  syllabus: { title: 'Syllabus', subtitle: 'Two-step learned & revised topic mastery.' },
};

export default function App() {
  // Appearance & Density State
  const [theme, setTheme] = useState(() => getSavedTheme());
  const [density, setDensity] = useState(() => getSavedDensity());

  useEffect(() => {
    applyThemePreferences(theme, density);
  }, [theme, density]);

  // Application State
  const [tasks, setTasks] = useState(() => storage.getTasks());
  const [googleEvents, setGoogleEvents] = useState(() => googleCalendar.getEvents());
  const [user, setUser] = useState(() => storage.getUser());
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [activeCalendarView, setActiveCalendarView] = useState('month');
  const [activeDeskTab, setActiveDeskTab] = useState('workspace'); // 'workspace' | 'tasks' | 'calendar' | 'classroom' | 'syllabus'
  const [notificationPermission, setNotificationPermission] = useState(notifications.permission);

  // Resizable Workspace Split (default 35:65 Task/Calendar ratio)
  const [splitRatio, setSplitRatio] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('kairo_split_ratio'));
      if (saved >= 25 && saved <= 60) return saved;
    } catch {}
    return 35;
  });
  const splitContainerRef = useRef(null);
  const isResizingRef = useRef(false);

  // Modals state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [modalDefaultTime, setModalDefaultTime] = useState('10:00');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isGoogleSyncModalOpen, setIsGoogleSyncModalOpen] = useState(false);
  const [isApiGuideModalOpen, setIsApiGuideModalOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [currentAlert, setCurrentAlert] = useState(null);

  // Pomodoro Flip Clock state (kept mounted across tabs)
  const [isPomodoroOpen, setIsPomodoroOpen] = useState(false);
  const [pomodoroTimeStr, setPomodoroTimeStr] = useState('25:00');
  const [isPomodoroRunning, setIsPomodoroRunning] = useState(false);

  // KAIRO AI Terminal & Power Nap overlays
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isNapOpen, setIsNapOpen] = useState(false);

  // Shared Syllabus & Classroom Target state
  const [syllabusItems, setSyllabusItems] = useState(() => {
    try {
      const saved = localStorage.getItem('retrocal_syllabus_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_SYLLABUS;
  });
  const [classroomTarget, setClassroomTarget] = useState(null);

  const loadSyllabusData = async () => {
    try {
      if (supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const userId = session?.user?.id || null;

        let query = supabase
          .from('syllabus')
          .select('*')
          .order('sort_order', { ascending: true });
        if (userId) query = query.eq('user_id', userId);

        let { data, error } = await query;
        if (error) {
          let fallbackQuery = supabase
            .from('syllabus')
            .select('*')
            .order('subject', { ascending: true })
            .order('module_name', { ascending: true });
          if (userId) fallbackQuery = fallbackQuery.eq('user_id', userId);
          const fallbackRes = await fallbackQuery;
          data = fallbackRes.data;
          error = fallbackRes.error;
        }

        if (!error && Array.isArray(data) && data.length > 0) {
          setSyllabusItems(data);
          try {
            localStorage.setItem('retrocal_syllabus_v1', JSON.stringify(data));
          } catch {}
          return;
        }
      }

      const saved = localStorage.getItem('retrocal_syllabus_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSyllabusItems(parsed);
        }
      }
    } catch (err) {
      console.warn('App syllabus load error:', err);
    }
  };

  useEffect(() => {
    const unsubTasks = storage.subscribe((updatedTasks) => {
      setTasks(updatedTasks);
    });

    const unsubGCal = googleCalendar.subscribe((evts) => {
      setGoogleEvents(evts);
    });

    const unsubAlerts = notifications.onAlert((alertObj) => {
      setCurrentAlert(alertObj);
    });

    notifications.startTaskReminderCheck(() => storage.getTasks());
    loadSyllabusData();

    const handleSyllabusUpdated = (e) => {
      if (Array.isArray(e?.detail)) {
        setSyllabusItems(e.detail);
      } else {
        loadSyllabusData();
      }
    };
    window.addEventListener('retrocal_syllabus_updated', handleSyllabusUpdated);

    let authSubscription = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange(() => {
        loadSyllabusData();
      });
      authSubscription = data?.subscription || null;
    }

    return () => {
      unsubTasks();
      unsubGCal();
      unsubAlerts();
      notifications.stopTaskReminderCheck();
      window.removeEventListener('retrocal_syllabus_updated', handleSyllabusUpdated);
      authSubscription?.unsubscribe();
    };
  }, []);

  // Resizable Splitter Pointer Events
  const handleStartResize = (e) => {
    e.preventDefault();
    isResizingRef.current = true;

    const onMove = (moveEvt) => {
      if (!isResizingRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((moveEvt.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(25, Math.min(60, Math.round(rawPct)));
      setSplitRatio(clamped);
      try {
        localStorage.setItem('kairo_split_ratio', String(clamped));
      } catch {}
    };

    const onUp = () => {
      isResizingRef.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleSyllabusChange = (nextItems) => {
    setSyllabusItems(nextItems);
    try {
      localStorage.setItem('retrocal_syllabus_v1', JSON.stringify(nextItems));
    } catch {}
  };

  const handleOpenClassroomTopic = (syllabusItem) => {
    if (!syllabusItem) return;
    setClassroomTarget({
      subject: syllabusItem.subject,
      topicId: syllabusItem.id,
      nonce: Date.now(),
    });
    setActiveDeskTab('classroom');
  };

  const handleSelectTab = (tabId) => {
    if (tabId === 'classroom') {
      setClassroomTarget(null);
    }
    setActiveDeskTab(tabId);
  };

  const handleRequestNotification = async () => {
    const result = await notifications.requestPermission();
    setNotificationPermission(result);
  };

  const handleUpdateTask = (id, updates) => storage.updateTask(id, updates);
  const handleDeleteTask = (id) => storage.deleteTask(id);
  const handleClearCompleted = () => storage.clearCompleted();
  const handleImportTasks = (newTasks) => storage.addTasks(newTasks);

  const handleOpenEditTask = (task) => {
    setEditingTask(task);
    setIsTaskModalOpen(true);
  };

  const handleOpenNewTask = () => {
    sound.playClick();
    setEditingTask(null);
    setModalDefaultTime('10:00');
    setIsTaskModalOpen(true);
  };

  const handleQuickAddTaskOnDate = (dateStr, timeStr = '10:00') => {
    setSelectedDate(dateStr);
    setModalDefaultTime(timeStr);
    setEditingTask(null);
    setIsTaskModalOpen(true);
  };

  const handleSaveModalTask = (taskData) => {
    if (editingTask) {
      storage.updateTask(editingTask.id, taskData);
    } else {
      storage.addTask(taskData);
    }
  };

  const activeMeta = TAB_META[activeDeskTab] || TAB_META.workspace;

  return (
    <div className="min-h-screen flex flex-col retro-desktop-bg overflow-x-hidden">
      {/* Compact Global System Bar */}
      <RetroMenuBar
        onOpenAuth={() => setIsAuthModalOpen(true)}
        onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
        onOpenApiGuide={() => setIsApiGuideModalOpen(true)}
        onOpenHelp={() => setIsHelpModalOpen(true)}
        activeView={activeCalendarView}
        setActiveView={setActiveCalendarView}
        activeDeskTab={activeDeskTab}
        onSelectDeskTab={handleSelectTab}
        notificationPermission={notificationPermission}
        onRequestNotification={handleRequestNotification}
        isPomodoroOpen={isPomodoroOpen}
        onTogglePomodoro={() => setIsPomodoroOpen(!isPomodoroOpen)}
        pomodoroTimeStr={pomodoroTimeStr}
        isPomodoroRunning={isPomodoroRunning}
        isNapOpen={isNapOpen}
        onToggleNap={() => setIsNapOpen(!isNapOpen)}
        theme={theme}
        onThemeChange={setTheme}
        density={density}
        onDensityChange={setDensity}
      />

      {/* Draggable Focus Pomodoro Timer */}
      <RetroPomodoro
        isOpen={isPomodoroOpen}
        onClose={() => setIsPomodoroOpen(false)}
        onTimerTick={(timeStr, running) => {
          setPomodoroTimeStr(timeStr);
          setIsPomodoroRunning(running);
        }}
      />

      {/* Main Workstation Container */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-[var(--kairo-desk-pad)] space-y-[var(--kairo-panel-gap)] min-w-0">
        {/* Compact Workstation Navigation & Contextual Action Bar */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] px-4 py-3 shadow-[var(--kairo-shadow)]">
          {/* Left: Contextual Page Title & Tagline */}
          <div className="flex items-center justify-between lg:justify-start gap-4 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-pixel text-base sm:text-lg font-bold text-[var(--kairo-fg)] tracking-wide">
                  {activeMeta.title}
                </h1>
                <span className="text-[10px] font-mono text-[var(--kairo-muted)] hidden xl:inline">
                  — Own your time.
                </span>
              </div>
              <p className="text-xs font-mono text-[var(--kairo-muted)] truncate">
                {activeMeta.subtitle}
              </p>
            </div>
          </div>

          {/* Center/Right: Main Navigation Tabs + Primary Action + KAIRO AI */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 min-w-0">
            <div className="max-w-full">
              <Tabs
                size="sm"
                wrapMobile
                value={activeDeskTab}
                onChange={handleSelectTab}
                items={[
                  { id: 'workspace', label: 'Workspace', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
                  { id: 'tasks', label: 'Tasks', icon: <CheckSquare className="w-3.5 h-3.5" /> },
                  { id: 'calendar', label: 'Calendar', icon: <CalendarIcon className="w-3.5 h-3.5" /> },
                  { id: 'classroom', label: 'Classroom', icon: <Tv className="w-3.5 h-3.5" /> },
                  { id: 'syllabus', label: 'Syllabus', icon: <BookOpen className="w-3.5 h-3.5" /> },
                ]}
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(activeDeskTab === 'workspace' || activeDeskTab === 'tasks') && (
                <RetroButton variant="accent" size="sm" onClick={handleOpenNewTask}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Task</span>
                </RetroButton>
              )}

              {activeDeskTab === 'calendar' && (
                <RetroButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsGoogleSyncModalOpen(true)}
                >
                  <CalendarIcon className="w-3.5 h-3.5" />
                  <span>Google Sync</span>
                </RetroButton>
              )}

              {/* Prominent KAIRO AI Utility on Right */}
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setIsChatOpen((prev) => !prev);
                }}
                className="h-8 px-3 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] hover:border-[var(--kairo-accent)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow-sm)] font-mono text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 shrink-0"
                title="Open KAIRO AI Dual-Engine Terminal"
              >
                <Terminal
                  className={`w-3.5 h-3.5 ${
                    theme === 'classic-mono' ? 'text-white' : 'text-[var(--kairo-accent)]'
                  }`}
                />
                <span>KAIRO AI</span>
              </button>
            </div>
          </div>
        </div>

        {/* Active View Content */}
        {activeDeskTab === 'workspace' && (
          <div
            ref={splitContainerRef}
            className="flex flex-col lg:flex-row items-start gap-[var(--kairo-panel-gap)] lg:gap-0 min-w-0"
          >
            {/* Left Panel: Task Desk (Initial 35%) */}
            <div
              className="w-full lg:w-auto lg:basis-[var(--kairo-split)] lg:shrink-0 min-w-0"
              style={{ '--kairo-split': `${splitRatio}%` }}
            >
              <div className="lg:pr-1">
                <RetroWindow
                  title="TASK DESK"
                  subtitle={`${tasks.filter((t) => !t.completed).length} PENDING`}
                  icon="☑"
                  statusText={`${tasks.length} tasks · cloud sync ready`}
                  headerActions={
                    <RetroButton variant="accent" size="xs" onClick={handleOpenNewTask}>
                      <Plus className="w-3 h-3" />
                      <span>New</span>
                    </RetroButton>
                  }
                >
                  <TaskDesk
                    tasks={tasks}
                    onImportTasks={handleImportTasks}
                    onUpdateTask={handleUpdateTask}
                    onDeleteTask={handleDeleteTask}
                    onClearCompleted={handleClearCompleted}
                    onEditTask={handleOpenEditTask}
                    onNewTask={handleOpenNewTask}
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                  />
                </RetroWindow>
              </div>
            </div>

            {/* Resizable Divider Handle (Desktop lg+) */}
            <div
              onPointerDown={handleStartResize}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize task and calendar panels"
              title="Drag to resize Workspace split"
              className="hidden lg:flex w-4 self-stretch cursor-col-resize items-center justify-center group select-none shrink-0"
            >
              <div className="w-1 h-16 rounded-full bg-[var(--kairo-border-subtle)] group-hover:bg-[var(--kairo-accent)] transition-colors duration-150" />
            </div>

            {/* Right Panel: Calendar Desk (Initial 65%) */}
            <div className="w-full lg:flex-1 min-w-0">
              <div className="lg:pl-1">
                <RetroWindow
                  title="CALENDAR DESK"
                  subtitle={activeCalendarView.toUpperCase()}
                  icon="📅"
                  statusText={`Selected: ${selectedDate} · G-Cal: ${googleEvents.length} events`}
                  headerActions={
                    <RetroButton
                      variant="secondary"
                      size="xs"
                      onClick={() => setIsGoogleSyncModalOpen(true)}
                    >
                      Google Sync
                    </RetroButton>
                  }
                >
                  <CalendarDesk
                    tasks={tasks}
                    googleEvents={googleEvents}
                    syllabusItems={syllabusItems}
                    onOpenClassroomTopic={handleOpenClassroomTopic}
                    activeView={activeCalendarView}
                    setActiveView={setActiveCalendarView}
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                    onQuickAddTaskOnDate={handleQuickAddTaskOnDate}
                    onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
                    onToggleTask={(task) => {
                      handleUpdateTask(task.id, { completed: !task.completed });
                    }}
                    onEditTask={handleOpenEditTask}
                  />
                </RetroWindow>
              </div>
            </div>
          </div>
        )}

        {activeDeskTab === 'tasks' && (
          <RetroWindow
            title="TASK DESK"
            subtitle={`${tasks.filter((t) => !t.completed).length} PENDING`}
            icon="☑"
            statusText={`${tasks.length} tasks · cloud sync ready`}
            headerActions={
              <RetroButton variant="accent" size="xs" onClick={handleOpenNewTask}>
                <Plus className="w-3 h-3" />
                <span>New Task</span>
              </RetroButton>
            }
          >
            <TaskDesk
              tasks={tasks}
              onImportTasks={handleImportTasks}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
              onClearCompleted={handleClearCompleted}
              onEditTask={handleOpenEditTask}
              onNewTask={handleOpenNewTask}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
            />
          </RetroWindow>
        )}

        {activeDeskTab === 'calendar' && (
          <RetroWindow
            title="CALENDAR DESK"
            subtitle={activeCalendarView.toUpperCase()}
            icon="📅"
            statusText={`Selected: ${selectedDate} · G-Cal: ${googleEvents.length} events`}
            headerActions={
              <RetroButton
                variant="secondary"
                size="xs"
                onClick={() => setIsGoogleSyncModalOpen(true)}
              >
                Google Sync
              </RetroButton>
            }
          >
            <CalendarDesk
              tasks={tasks}
              googleEvents={googleEvents}
              syllabusItems={syllabusItems}
              onOpenClassroomTopic={handleOpenClassroomTopic}
              activeView={activeCalendarView}
              setActiveView={setActiveCalendarView}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onQuickAddTaskOnDate={handleQuickAddTaskOnDate}
              onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
              onToggleTask={(task) => {
                handleUpdateTask(task.id, { completed: !task.completed });
              }}
              onEditTask={handleOpenEditTask}
            />
          </RetroWindow>
        )}

        {activeDeskTab === 'classroom' && (
          <CourseDesk
            onClose={() => setActiveDeskTab('workspace')}
            syllabusItems={syllabusItems}
            onSyllabusChange={handleSyllabusChange}
            targetTopic={classroomTarget}
          />
        )}

        {activeDeskTab === 'syllabus' && (
          <SyllabusDesk
            embedded
            syllabusItems={syllabusItems}
            onSyllabusChange={handleSyllabusChange}
            onOpenClassroom={handleOpenClassroomTopic}
            onClose={() => setActiveDeskTab('workspace')}
          />
        )}
      </main>

      {/* Restrained Brand Footer */}
      <footer className="max-w-[1600px] w-full mx-auto px-[var(--kairo-desk-pad)] pb-4 pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--kairo-muted)]">
        <span>KAIRO V2.0 — Own your time.</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setIsHelpModalOpen(true);
            }}
            className="hover:text-[var(--kairo-fg)] underline cursor-pointer"
          >
            About KAIRO
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setIsApiGuideModalOpen(true);
            }}
            className="hover:text-[var(--kairo-fg)] underline cursor-pointer"
          >
            System Info &amp; APIs
          </button>
        </div>
      </footer>

      {/* Modals & Overlays */}
      <TaskModal
        isOpen={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        task={editingTask}
        onSave={handleSaveModalTask}
        defaultDate={selectedDate}
        defaultTime={modalDefaultTime}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        user={user}
        onUpdateUser={setUser}
      />

      <GoogleSyncModal
        isOpen={isGoogleSyncModalOpen}
        onClose={() => setIsGoogleSyncModalOpen(false)}
        onRefresh={() => setGoogleEvents(googleCalendar.getEvents())}
      />

      <ApiGuideModal
        isOpen={isApiGuideModalOpen}
        onClose={() => setIsApiGuideModalOpen(false)}
      />

      <HelpModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        onOpenApiGuide={() => setIsApiGuideModalOpen(true)}
      />

      <RetroAlertModal
        alert={currentAlert}
        onClose={() => setCurrentAlert(null)}
        onCompleteTask={(taskId) => {
          handleUpdateTask(taskId, { completed: true });
        }}
      />

      <ChatDesk
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        setTasks={setTasks}
      />

      <PowerNapOverlay isOpen={isNapOpen} onClose={() => setIsNapOpen(false)} />
    </div>
  );
}
