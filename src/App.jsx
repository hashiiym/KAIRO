import React, { useState, useEffect, useRef, useMemo } from 'react';
import RetroMenuBar from './components/RetroMenuBar';
import RetroWindow from './components/RetroWindow';
import TaskDesk from './components/TaskDesk';
import CalendarDesk from './components/CalendarDesk';
import { findMatchingClassroomTopic, buildStudyTasks, saveStudyCompletion, applyStudyCompletion } from './utils/studySchedule';
import TaskModal from './components/TaskModal';
import AuthModal from './components/AuthModal';
import GoogleSyncModal from './components/GoogleSyncModal';
import ApiGuideModal from './components/ApiGuideModal';
import RetroAlertModal from './components/RetroAlertModal';
import HelpModal from './components/HelpModal';
import RetroPomodoro from './RetroPomodoro';
import SyllabusDesk, { INITIAL_SYLLABUS } from './SyllabusDesk';
import PowerNapOverlay from './PowerNapOverlay';
import SpotifyMiniPlayer from './components/SpotifyMiniPlayer';
import QuickNotesWindow from './components/QuickNotesWindow';
import KaiFloatingCompanion from './components/kai/KaiFloatingCompanion';
import { useSpotify } from './hooks/useSpotify';
import { useSharedKairoChat } from './utils/chatStore';
import { loadKaiPreferences, saveKaiPreferences } from './utils/kaiPreferences';
import { emitKaiAchievement } from './utils/kaiBehavior';
import RetroButton from './components/ui/RetroButton';
import { storage, supabase } from './utils/storage';
import { AUTH_REQUIRED_EVENT, requireAuthenticatedUser } from './utils/authGuard';
import { notifications } from './utils/notifications';
import { googleCalendar } from './utils/googleCalendar';
import { sound } from './utils/audio';
import {
  importTasksCsvFile,
  exportTasksToJson,
  wipeAllUserTasks,
} from './utils/taskActions';
import { importCurriculumCsvText } from './utils/curriculumImport';
import {
  readBackupMetadata,
  writeBackupMetadata,
  isBackupReminderDue,
} from './utils/backup';
import { HABITS_STORAGE_KEY, HABIT_LOGS_STORAGE_KEY } from './utils/habits';
import { readCachedNotes, NOTES_UPDATED_EVENT } from './utils/notes';
import {
  clearLocalModuleNotesCache,
  fetchModuleNotesFromSupabase,
  MODULE_NOTES_UPDATED_EVENT,
  readLocalModuleNotesCache,
} from './utils/moduleNotes';
import {
  getSavedTheme,
  getSavedDensity,
  applyThemePreferences,
} from './utils/theme';
import {
  loadTaskSeries,
  readCachedTaskSeries,
  createTaskSeriesWithTasks,
  applySeriesScopedEdit,
} from './utils/taskSeries';
import { buildTaskPrefillFromNote } from './utils/notes';
import {
  LayoutGrid,
  CheckSquare,
  Calendar as CalendarIcon,
  Tv,
  BookOpen,
  Flame,
  FileText,
  Terminal,
  Plus,
  ChevronDown,
  Check,
} from 'lucide-react';

const NotesDesk = React.lazy(() => import('./components/NotesDesk'));
const CourseDesk = React.lazy(() => import('./CourseDesk'));
const HabitDesk = React.lazy(() => import('./components/HabitDesk'));
const ChatDesk = React.lazy(() => import('./ChatDesk'));
const KaiStudioModal = React.lazy(() => import('./components/kai/KaiStudioModal'));
const BackupRestoreModal = React.lazy(() => import('./components/BackupRestoreModal'));
const ImportDropModal = React.lazy(() => import('./components/ImportDropModal'));
const ConfirmDestructiveModal = React.lazy(() => import('./components/ConfirmDestructiveModal'));

const WORKSPACE_VIEWS = [
  {
    id: 'workspace',
    label: 'Workspace',
    subtitle: 'Tasks & calendar in synchronized split view.',
    menuHint: 'Dual-split tasks & calendar',
    icon: LayoutGrid,
  },
  {
    id: 'tasks',
    label: 'Tasks',
    subtitle: 'Priorities, deadlines, and focused execution.',
    menuHint: 'Focused task list',
    icon: CheckSquare,
  },
  {
    id: 'calendar',
    label: 'Calendar',
    subtitle: 'Schedule, study sessions, and Google Calendar.',
    menuHint: 'Month, week & day agenda',
    icon: CalendarIcon,
  },
  {
    id: 'classroom',
    label: 'Classroom',
    subtitle: 'Learn at your own pace.',
    menuHint: 'Course lobby & video player',
    icon: Tv,
  },
  {
    id: 'syllabus',
    label: 'Syllabus',
    subtitle: 'Two-step learned & revised topic mastery.',
    menuHint: 'Academic progress tracker',
    icon: BookOpen,
  },
  {
    id: 'habits',
    label: 'Habits',
    subtitle: 'Build daily consistency and track streaks.',
    menuHint: 'Daily habits, matrix & streaks',
    icon: Flame,
  },
  {
    id: 'notes',
    label: 'Notes Desk',
    subtitle: 'Manual notes, Quick Notes & KAIRO Echo transcripts.',
    menuHint: 'Unified notes & Echo devices',
    icon: FileText,
  },
];

export default function App() {
  // Appearance & Density State
  const [theme, setTheme] = useState(() => getSavedTheme());
  const [density, setDensity] = useState(() => getSavedDensity());

  useEffect(() => {
    applyThemePreferences(theme, density);
  }, [theme, density]);

  // Single coordinated dropdown state ('file' | 'view' | 'workspace-nav' | null)
  const [activeMenu, setActiveMenu] = useState(null);
  const viewSelectorRef = useRef(null);

  // Application State
  const [tasks, setTasks] = useState(() => storage.getTasks());
  const [googleEvents, setGoogleEvents] = useState(() => googleCalendar.getEvents());
  const [googleSyncStatus, setGoogleSyncStatus] = useState(() => googleCalendar.getStatus());
  const [user, setUser] = useState(() => storage.getUser());
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [activeCalendarView, setActiveCalendarView] = useState('month');
  const [activeDeskTab, setActiveDeskTab] = useState('workspace');
  const [notificationPermission, setNotificationPermission] = useState(notifications.permission);
  const [globalStatusBanner, setGlobalStatusBanner] = useState('');

  // Resizable Workspace Split (default 35:65 Task/Calendar ratio)
  const [splitRatio, setSplitRatio] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('kairo_split_ratio'));
      if (saved >= 25 && saved <= 60) return saved;
    } catch {}
    return 35;
  });
  const [mobileWorkspacePane, setMobileWorkspacePane] = useState('tasks');
  const splitContainerRef = useRef(null);
  const isResizingRef = useRef(false);

  // Modals state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [taskModalPrefill, setTaskModalPrefill] = useState(null);
  const [modalDefaultTime, setModalDefaultTime] = useState('10:00');
  const [taskSeries, setTaskSeries] = useState(() => readCachedTaskSeries('anon'));
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authPromptReason, setAuthPromptReason] = useState('');
  const [isGoogleSyncModalOpen, setIsGoogleSyncModalOpen] = useState(false);
  const [isApiGuideModalOpen, setIsApiGuideModalOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [currentAlert, setCurrentAlert] = useState(null);
  const [focusedPlanTarget, setFocusedPlanTarget] = useState(null);

  // Pomodoro & Power Nap state (kept mounted across tabs)
  const [isPomodoroOpen, setIsPomodoroOpen] = useState(false);
  const [pomodoroTimeStr, setPomodoroTimeStr] = useState('25:00');
  const [isPomodoroRunning, setIsPomodoroRunning] = useState(false);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isNapOpen, setIsNapOpen] = useState(false);
  const [napStatus, setNapStatus] = useState({
    isActive: false,
    isRinging: false,
    timeStr: '10:00',
  });
  const [isMusicOpen, setIsMusicOpen] = useState(false);
  const [isMusicMinimized, setIsMusicMinimized] = useState(false);
  const [isQuickNotesOpen, setIsQuickNotesOpen] = useState(false);
  const [isQuickNotesMinimized, setIsQuickNotesMinimized] = useState(false);
  const [isKaiStudioOpen, setIsKaiStudioOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [backupModalTab, setBackupModalTab] = useState('backup');
  const [importModalTarget, setImportModalTarget] = useState(null);
  const [destructiveDialog, setDestructiveDialog] = useState(null);
  const [backupReminderDismissed, setBackupReminderDismissed] = useState(false);
  const [selectedNoteId, setSelectedNoteId] = useState(null);
  const [supabaseUserId, setSupabaseUserId] = useState('anon');
  const [isSupabaseAuthReady, setIsSupabaseAuthReady] = useState(() => !supabase);
  const [kaiPrefs, setKaiPrefs] = useState(() => loadKaiPreferences('anon'));

  useEffect(() => {
    setKaiPrefs(loadKaiPreferences(supabaseUserId));
  }, [supabaseUserId]);

  const updateKaiPrefs = (nextPrefsOrUpdater) => {
    setKaiPrefs((prev) => {
      const nextRaw =
        typeof nextPrefsOrUpdater === 'function' ? nextPrefsOrUpdater(prev) : nextPrefsOrUpdater;
      return saveKaiPreferences(supabaseUserId, nextRaw);
    });
  };
  const isKaiVisible = Boolean(kaiPrefs.visible);

  // Shared Syllabus (`syllabus` table) & Classroom (`classroom` table) state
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
  const [classroomItems, setClassroomItems] = useState(() => {
    try {
      const saved = localStorage.getItem('retrocal_classroom_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_SYLLABUS;
  });
  const [classroomTarget, setClassroomTarget] = useState(null);
  const [moduleNotes, setModuleNotes] = useState(() => readLocalModuleNotesCache());

  const studyTasks = useMemo(
    () => buildStudyTasks(classroomItems, syllabusItems, supabaseUserId),
    [classroomItems, syllabusItems, supabaseUserId]
  );
  const taskDeskCount = tasks.length + studyTasks.length;
  const taskDeskPending = tasks.filter(t => !t.completed).length +
    studyTasks.filter(t => !t.completed).length;
  const pendingStudyWrites = useRef(new Set());
  const currentStudyOwner = useRef(supabaseUserId);
  currentStudyOwner.current = supabaseUserId;

  const isViewSelectorOpen = activeMenu === 'workspace-nav';

  // Shared application-level chat store (consumed by ChatDesk in Phase 1 & KAI companion in Phase 6)
  const sharedChat = useSharedKairoChat({
    authUserId: supabaseUserId,
    activeDeskTab,
    selectedDate,
    classroomItems,
    syllabusItems,
    tasks,
    googleEvents,
    taskSeries,
    onTaskSeriesChange: setTaskSeries,
    onClassroomImported: (nextRows) => {
      handleClassroomChange(nextRows);
    },
    onOpenPlanInTaskDesk: (seriesId) => {
      setIsChatOpen(false);
      setActiveDeskTab('workspace');
      setMobileWorkspacePane('tasks');
      setFocusedPlanTarget({ seriesId, nonce: Date.now() });
    },
  });

  // Close workspace view selector on outside click, Escape, or arrow keys
  useEffect(() => {
    if (!isViewSelectorOpen) return;

    const handleOutside = (e) => {
      if (viewSelectorRef.current && !viewSelectorRef.current.contains(e.target)) {
        setActiveMenu(null);
      }
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setActiveMenu(null);
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && viewSelectorRef.current) {
        const items = Array.from(
          viewSelectorRef.current.querySelectorAll('[role="menuitem"]')
        );
        if (items.length === 0) return;
        const idx = items.indexOf(document.activeElement);
        e.preventDefault();
        if (e.key === 'ArrowDown') items[(idx + 1) % items.length]?.focus();
        else items[(idx - 1 + items.length) % items.length]?.focus();
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isViewSelectorOpen]);

  const loadCurriculumData = async (tableName, localKey, setter) => {
    try {
      if (supabase) {
        try {
          const {
            data: { user: authUser },
            error: userError,
          } = await supabase.auth.getUser();

          if (!userError && authUser?.id) {
            setSupabaseUserId(authUser.id);
            const { data, error } = await supabase
              .from(tableName)
              .select('*')
              .eq('user_id', authUser.id)
              .order('sort_order', { ascending: true });

            if (!error && Array.isArray(data)) {
              setter(data);
              try {
                localStorage.setItem(localKey, JSON.stringify(data));
              } catch {}
              return;
            }
            if (error) {
              console.warn(`Supabase ${tableName} load error:`, error.message);
            }
          } else {
            setSupabaseUserId('anon');
          }
        } finally {
          setIsSupabaseAuthReady(true);
        }
      } else {
        setIsSupabaseAuthReady(true);
      }

      const saved = localStorage.getItem(localKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setter(parsed);
          return;
        }
      }
      setter(INITIAL_SYLLABUS);
    } catch (err) {
      console.warn(`App ${tableName} load error:`, err);
    }
  };

  const loadModuleNotes = async () => {
    const res = await fetchModuleNotesFromSupabase();
    if (res.ok && Array.isArray(res.notes)) {
      setModuleNotes(res.notes);
    } else if (!res.ok) {
      console.warn('App module_notes load error:', res.error);
    }
  };

  const loadTaskSeriesList = async () => {
    const res = await loadTaskSeries();
    if (Array.isArray(res?.series)) {
      setTaskSeries(res.series);
    }
  };

  const loadAllCurriculum = () => {
    loadCurriculumData('syllabus', 'retrocal_syllabus_v1', setSyllabusItems);
    loadCurriculumData('classroom', 'retrocal_classroom_v1', setClassroomItems);
    loadModuleNotes();
    loadTaskSeriesList();
  };

  useEffect(() => {
    const unsubTasks = storage.subscribe((updatedTasks) => {
      setTasks(updatedTasks);
    });

    const unsubGCal = googleCalendar.subscribe((evts, nextStatus) => {
      setGoogleEvents(evts);
      if (nextStatus) setGoogleSyncStatus(nextStatus);
    });

    if (typeof window !== 'undefined' && window.location.search) {
      const qs = new URLSearchParams(window.location.search);
      const gcalState = qs.get('gcal');
      const gcalErr = qs.get('gcal_error');
      if (gcalState === 'connected' || gcalErr) {
        qs.delete('gcal');
        qs.delete('gcal_error');
        const nextUrl = `${window.location.pathname}${qs.toString() ? `?${qs}` : ''}${window.location.hash}`;
        window.history.replaceState({}, document.title, nextUrl);
        if (gcalErr) {
          setGlobalStatusBanner({ isError: true, message: `Google Calendar OAuth: ${gcalErr}` });
        } else {
          setGlobalStatusBanner({
            isError: false,
            message: 'Google Calendar two-way sync connected & initial sync complete.',
          });
          googleCalendar.refreshFromServer();
          storage.syncFromCloud?.();
        }
      }
    }

    const unsubAlerts = notifications.onAlert((alertObj) => {
      setCurrentAlert(alertObj);
    });

    notifications.startTaskReminderCheck(() => storage.getTasks());
    loadAllCurriculum();

    const handleSyllabusUpdated = (e) => {
      if (Array.isArray(e?.detail)) {
        setSyllabusItems(e.detail);
      } else {
        loadCurriculumData('syllabus', 'retrocal_syllabus_v1', setSyllabusItems);
      }
    };
    const handleClassroomUpdated = (e) => {
      if (Array.isArray(e?.detail)) {
        setClassroomItems(e.detail);
      } else {
        loadCurriculumData('classroom', 'retrocal_classroom_v1', setClassroomItems);
      }
    };
    const handleModuleNotesUpdated = (e) => {
      if (Array.isArray(e?.detail)) {
        setModuleNotes(e.detail);
      } else {
        loadModuleNotes();
      }
    };
    window.addEventListener('retrocal_syllabus_updated', handleSyllabusUpdated);
    window.addEventListener('retrocal_classroom_updated', handleClassroomUpdated);
    window.addEventListener(MODULE_NOTES_UPDATED_EVENT, handleModuleNotesUpdated);

    const handleAuthRequiredEvt = (e) => {
      setAuthPromptReason(e?.detail?.actionLabel || 'continue');
      setIsAuthModalOpen(true);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, handleAuthRequiredEvt);

    let authSubscription = null;
    if (supabase) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user?.id) {
          setUser({
            id: session.user.id,
            email: session.user.email,
            name:
              session.user.user_metadata?.full_name ||
              session.user.email?.split('@')[0] ||
              'KAIRO Operator',
            isDemo: false,
            lastSync: new Date().toLocaleTimeString(),
          });
        }
      });

      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || !session?.user?.id) {
          setSupabaseUserId('anon');
          setUser({
            id: 'guest-demo',
            email: 'guest@kairo.demo',
            name: 'Guest (Read-Only Demo)',
            isDemo: true,
            lastSync: null,
          });
          clearLocalModuleNotesCache();
          setModuleNotes([]);
          setTaskSeries([]);
          try {
            localStorage.removeItem('retrocal_syllabus_v1');
            localStorage.removeItem('retrocal_classroom_v1');
          } catch {}
        } else {
          setSupabaseUserId(session.user.id);
          setUser({
            id: session.user.id,
            email: session.user.email,
            name:
              session.user.user_metadata?.full_name ||
              session.user.email?.split('@')[0] ||
              'KAIRO Operator',
            isDemo: false,
            lastSync: new Date().toLocaleTimeString(),
          });
        }
        setIsSupabaseAuthReady(true);
        loadAllCurriculum();
      });
      authSubscription = data?.subscription || null;
    }

    return () => {
      unsubTasks();
      unsubGCal();
      unsubAlerts();
      notifications.stopTaskReminderCheck();
      window.removeEventListener('retrocal_syllabus_updated', handleSyllabusUpdated);
      window.removeEventListener('retrocal_classroom_updated', handleClassroomUpdated);
      window.removeEventListener(MODULE_NOTES_UPDATED_EVENT, handleModuleNotesUpdated);
      window.removeEventListener(AUTH_REQUIRED_EVENT, handleAuthRequiredEvt);
      authSubscription?.unsubscribe();
    };
  }, []);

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

  const handleClassroomChange = (nextItems) => {
    setClassroomItems(nextItems);
    try {
      localStorage.setItem('retrocal_classroom_v1', JSON.stringify(nextItems));
    } catch {}
  };

  const handleOpenClassroomTopic = (lectureItem) => {
    if (!lectureItem) return;
    if (lectureItem.calendarSource === 'syllabus') {
      // Syllabus and Classroom rows have independent IDs and may not both exist.
      const match = findMatchingClassroomTopic(lectureItem, classroomItems);
      if (!match) {
        setClassroomTarget(null);
        setActiveDeskTab('syllabus');
        return;
      }
      lectureItem = match;
    }
    setClassroomTarget({
      subject: lectureItem.subject,
      topicId: lectureItem.id,
      topicName: lectureItem.topic,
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

  const handleOpenStudyTask = (task) => {
    if (task.calendarSource === 'syllabus') {
      setClassroomTarget(null);
      setActiveDeskTab('syllabus');
    } else {
      handleOpenClassroomTopic({ ...task, id: task.sourceId });
    }
  };

  const handleToggleStudyTask = async (task, completed) => {
    if (!supabase || !task?.studySources?.length ||
        task.studySources.some(source => source.user_id !== currentStudyOwner.current)) {
      window.alert('Sign in to update your study schedule.');
      return false;
    }
    const owner = currentStudyOwner.current;
    const keys = task.studySources.map(source => source.table + ':' + source.id);
    if (keys.some(key => pendingStudyWrites.current.has(key))) return false;
    keys.forEach(key => pendingStudyWrites.current.add(key));
    try {
      const results = await Promise.allSettled(task.studySources.map(source =>
        saveStudyCompletion(supabase, source, completed)
      ));
      if (owner !== currentStudyOwner.current) return false;
      const saved = results.filter(result => result.status === 'fulfilled').map(result => result.value);
      const syllabus = saved.filter(source => source.table === 'syllabus');
      const classroom = saved.filter(source => source.table === 'classroom');
      if (syllabus.length) setSyllabusItems(prev => syllabus.reduce(applyStudyCompletion, prev));
      if (classroom.length) setClassroomItems(prev => classroom.reduce(applyStudyCompletion, prev));
      if (saved.length !== results.length) {
        const failure = results.find(result => result.status === 'rejected');
        window.alert('Not all study records were updated. ' + (failure?.reason?.message || 'Please retry.'));
        return false;
      }
      if (completed) {
        emitKaiAchievement({
          type: 'celebrate',
          reason: 'study_milestone',
          dedupKey: `study:${task.id}`,
          major: false,
        });
      }
      return true;
    } finally {
      keys.forEach(key => pendingStudyWrites.current.delete(key));
    }
  };

  const handleUpdateTask = async (id, updates) => {
    const prevTask = tasks.find((t) => t.id === id);
    try {
      const saved = await storage.updateTask(id, updates);
      if (saved && updates?.completed === true && !prevTask?.completed) {
        const seriesId = prevTask?.series_id || saved.series_id;
        const siblings = seriesId ? tasks.filter((t) => t.series_id === seriesId) : [];
        const planNowCompleted =
          seriesId &&
          siblings.length > 0 &&
          siblings.every((t) => t.id === id || Boolean(t.completed));
        emitKaiAchievement({
          type: 'celebrate',
          reason: planNowCompleted ? 'learning_plan_completed' : 'task_completed',
          dedupKey: planNowCompleted ? `plan:${seriesId}` : `task:${id}`,
          major: Boolean(planNowCompleted),
        });
      }
      if (saved && saved.sync_to_google && ('title' in updates || 'date' in updates || 'time' in updates || 'notes' in updates || 'sync_to_google' in updates)) {
        googleCalendar.pushTaskChange(saved).catch(() => {});
      } else if (saved && prevTask?.sync_to_google && updates?.sync_to_google === false) {
        googleCalendar.deleteTaskFromGoogle(saved).catch(() => {});
      }
      return saved;
    } catch (error) {
      if (error?.code !== 'AUTH_REQUIRED') {
        window.alert(error.message || 'Unable to save task changes.');
      }
      return false;
    }
  };

  const gateGuestAction = async (actionLabel, callback) => {
    try {
      await requireAuthenticatedUser(supabase, actionLabel);
      return await callback?.();
    } catch {
      return false;
    }
  };

  const handleDeleteTask = async (id) => {
    const victim = tasks.find((t) => t.id === id);
    try {
      await storage.deleteTask(id);
      if (victim?.sync_to_google) {
        googleCalendar.deleteTaskFromGoogle(victim).catch(() => {});
      }
    } catch (err) {
      if (err?.code !== 'AUTH_REQUIRED') {
        setGlobalStatusBanner({ isError: true, message: err?.message || 'Unable to delete task.' });
      }
    }
  };

  const handleClearCompleted = () => {
    gateGuestAction('clear completed tasks', () => {
      const completedCount = tasks.filter((t) => t.completed).length;
      if (completedCount === 0) return;
      setDestructiveDialog({
        title: 'CLEAR COMPLETED TASKS',
        description: `Remove ${completedCount} completed task${completedCount === 1 ? '' : 's'} from Task Desk permanently?`,
        backupCategories: ['tasks'],
        confirmButtonLabel: `Clear ${completedCount} Completed`,
        onConfirmDelete: async () => {
          await storage.clearCompleted();
          setGlobalStatusBanner(`Cleared ${completedCount} completed tasks.`);
          setTimeout(() => setGlobalStatusBanner(''), 4000);
          return true;
        },
      });
    });
  };
  const handleImportTasks = (newTasks) => storage.addTasks(newTasks);

  const handleOpenEditTask = (task) => {
    gateGuestAction('edit tasks', () => {
      setTaskModalPrefill(null);
      setEditingTask(task);
      setIsTaskModalOpen(true);
    });
  };

  const handleOpenNewTask = () => {
    sound.playClick();
    gateGuestAction('create tasks', () => {
      setTaskModalPrefill(null);
      setEditingTask(null);
      setModalDefaultTime('10:00');
      setIsTaskModalOpen(true);
    });
  };

  const handleOpenNewPlan = () => {
    sound.playClick();
    gateGuestAction('create sequential study plans', () => {
      setEditingTask(null);
      setModalDefaultTime('10:00');
      setTaskModalPrefill({ initialMode: 'sequence' });
      setIsTaskModalOpen(true);
    });
  };

  const handleQuickAddTaskOnDate = (dateStr, timeStr = '10:00') => {
    gateGuestAction('schedule tasks on calendar', () => {
      setSelectedDate(dateStr);
      setModalDefaultTime(timeStr);
      setTaskModalPrefill(null);
      setEditingTask(null);
      setIsTaskModalOpen(true);
    });
  };

  const handleConvertNoteToTask = (noteRecord) => {
    if (!noteRecord) return;
    sound.playClick();
    gateGuestAction('convert notes to tasks', () => {
      setEditingTask(null);
      setModalDefaultTime('10:00');
      setTaskModalPrefill(buildTaskPrefillFromNote(noteRecord));
      setIsTaskModalOpen(true);
    });
  };

  const handleCreateExtractedTasks = async (extractedItems = [], sourceNote = null, asPlan = false) => {
    if (!Array.isArray(extractedItems) || extractedItems.length === 0) return;

    if (asPlan) {
      setEditingTask(null);
      setTaskModalPrefill({
        initialMode: 'sequence',
        title: sourceNote?.title || 'Action Plan from Note',
        notes: sourceNote?.content || '',
        source_note_id: sourceNote?.id || null,
        steps: extractedItems.map((item) => item.title).filter(Boolean),
      });
      setIsTaskModalOpen(true);
      return;
    }

    const prepared = extractedItems.map((item) => ({
      title: String(item.title || '').trim() || 'Follow up',
      date: item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : selectedDate,
      time: item.time && /^\d{2}:\d{2}$/.test(item.time) ? item.time : '10:00',
      priority: ['HIGH', 'MEDIUM', 'LOW'].includes(item.priority) ? item.priority : 'MEDIUM',
      tag: String(item.tag || sourceNote?.category || 'WORK').toUpperCase(),
      notes: item.notes || (sourceNote?.title ? `From note: ${sourceNote.title}` : ''),
      reminder: '15m',
      completed: false,
      source_note_id: sourceNote?.id || null,
    }));

    await storage.addTasks(prepared);
    sound.playComplete();
    setGlobalStatusBanner({
      isError: false,
      message: `Created ${prepared.length} task${prepared.length > 1 ? 's' : ''} from note.`,
    });
    setTimeout(() => setGlobalStatusBanner(''), 4000);
  };

  const handleSaveModalTask = async (taskData) => {
    if (taskData?.mode === 'recurring' || taskData?.mode === 'sequence') {
      const { series } = await createTaskSeriesWithTasks(
        taskData.series,
        taskData.occurrences
      );
      setTaskSeries((prev) => [series, ...prev.filter((s) => s.id !== series.id)]);
      return series;
    }

    const cleanUpdates = { ...taskData };
    const editScope = cleanUpdates._editScope || 'single';
    delete cleanUpdates.mode;
    delete cleanUpdates._editScope;

    if (editingTask) {
      if (editingTask.series_id && editScope !== 'single') {
        return await applySeriesScopedEdit(editingTask, cleanUpdates, editScope, tasks);
      }
      const saved = await storage.updateTask(editingTask.id, cleanUpdates);
      if (saved?.sync_to_google) {
        googleCalendar.pushTaskChange(saved).catch(() => {});
      } else if (editingTask.sync_to_google && saved?.sync_to_google === false) {
        googleCalendar.deleteTaskFromGoogle(saved).catch(() => {});
      }
      return saved;
    }

    const added = await storage.addTask(cleanUpdates);
    if (added?.sync_to_google) {
      googleCalendar.pushTaskChange(added).catch(() => {});
    }
    return added;
  };

  const handleGlobalExportJson = () => exportTasksToJson(tasks);

  const buildLocalBackupSnapshot = () => {
    let habitsObj = { habits: [], logs: [] };
    try {
      const hRaw = localStorage.getItem(HABITS_STORAGE_KEY);
      const lRaw = localStorage.getItem(HABIT_LOGS_STORAGE_KEY);
      habitsObj = {
        habits: hRaw ? JSON.parse(hRaw) : [],
        logs: lRaw ? JSON.parse(lRaw) : [],
      };
    } catch {}
    return {
      tasks,
      taskSeries,
      syllabus: syllabusItems,
      classroom: classroomItems,
      moduleNotes,
      notes: readCachedNotes(supabaseUserId),
      habits: habitsObj,
      learningProfile: sharedChat.learningProfile || null,
      kaiPreferences: kaiPrefs,
      theme,
      density,
      soundEnabled: sound.enabled !== false,
    };
  };

  // Prevent browser navigation when files are accidentally dropped outside a FileDropzone
  useEffect(() => {
    const preventFileNav = (e) => {
      if (e.dataTransfer?.types?.includes?.('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventFileNav);
    window.addEventListener('drop', preventFileNav);
    return () => {
      window.removeEventListener('dragover', preventFileNav);
      window.removeEventListener('drop', preventFileNav);
    };
  }, []);

  const handleGlobalWipeTasks = () => {
    gateGuestAction('wipe tasks', () => {
      setDestructiveDialog({
        title: 'WIPE ALL TASKS',
        description:
          'Permanently delete every task in Task Desk from cloud storage and this browser? Existing plans will lose their linked tasks.',
        backupCategories: ['tasks', 'taskSeries'],
        confirmButtonLabel: 'Wipe All Tasks',
        onConfirmDelete: async () => {
          const wiped = await wipeAllUserTasks({ skipConfirm: true });
          if (!wiped) return false;
          setTasks([]);
          setGlobalStatusBanner('All tasks wiped.');
          setTimeout(() => setGlobalStatusBanner(''), 5000);
          return true;
        },
      });
    });
  };

  const handleDownloadCsvSampleTemplate = (targetKind) => {
    sound.playClick();
    let filename = 'kairo_sample.csv';
    let csv = '';
    if (targetKind === 'tasks_csv') {
      filename = 'kairo_tasks_sample.csv';
      csv =
        'Title,Date,Time,Priority,Category\n' +
        '"Review Embedded C Pointers",2026-12-28,19:00,HIGH,STUDY\n' +
        '"Complete Weekly Backup",2026-12-29,09:30,MEDIUM,ROUTINE\n';
    } else if (targetKind === 'classroom_csv') {
      filename = 'kairo_classroom_sample.csv';
      csv =
        'Subject,Module,Topic,VideoID,ScheduledDate\n' +
        '"Embedded Systems","Module 1: Basics","Pointers & Memory","dQw4w9WgXcQ",2026-12-28\n' +
        '"Embedded Systems","Module 1: Basics","Bitwise Operators","",\n';
    } else {
      filename = 'kairo_syllabus_sample.csv';
      csv =
        'Subject,Module,Topic\n' +
        '"Embedded Systems","Module 1: Basics","Binary & Hexadecimal"\n' +
        '"Embedded Systems","Module 1: Basics","Timers & Interrupts"\n';
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDropModalImport = async ({ file, text, target }) => {
    if (target === 'tasks_csv') {
      return await new Promise((resolve) => {
        importTasksCsvFile(file, {
          onComplete: (newTasks, combined) => {
            setTasks(combined);
            setGlobalStatusBanner({
              isError: false,
              message: `Imported ${newTasks.length} tasks (${newTasks[0].tag}).`,
            });
            setTimeout(() => setGlobalStatusBanner(''), 5000);
            resolve({ ok: true });
          },
          onError: (msg, recommendation) => resolve({ ok: false, error: msg, recommendation }),
        });
      });
    }

    const isClassroom = target === 'classroom_csv';
    const tableName = isClassroom ? 'classroom' : 'syllabus';
    const localKey = isClassroom ? 'retrocal_classroom_v1' : 'retrocal_syllabus_v1';
    const eventName = isClassroom ? 'retrocal_classroom_updated' : 'retrocal_syllabus_updated';
    const currentItems = isClassroom ? classroomItems : syllabusItems;
    const setter = isClassroom ? setClassroomItems : setSyllabusItems;
    const maxOrder = currentItems.reduce(
      (max, item) =>
        typeof item.sort_order === 'number' && Number.isFinite(item.sort_order)
          ? Math.max(max, item.sort_order)
          : max,
      0
    );

    const result = await importCurriculumCsvText(text, {
      tableName,
      localStorageKey: localKey,
      eventName,
      startingOrder: Math.max(maxOrder + 1, currentItems.length + 1),
    });
    if (!result.ok) return result;
    const nextRows = result.syncedFromCloud ? result.rows : [...currentItems, ...result.rows];
    setter(nextRows);
    const label = isClassroom ? 'classroom lectures' : 'syllabus topics';
    setGlobalStatusBanner({
      isError: false,
      message: `Synced ${result.insertedCount} ${label} across ${result.subjectCount} subjects to Supabase.`,
    });
    setTimeout(() => setGlobalStatusBanner(''), 6000);
    return { ok: true };
  };

  const handleBackupRestoreComplete = async (results) => {
    try {
      if (supabaseUserId && supabaseUserId !== 'anon') {
        await storage.syncFromCloud?.();
        setTasks(storage.getTasks());
        loadAllCurriculum();
      } else {
        if (Array.isArray(results?.tasks?.restoredRows) && results.tasks.restoredRows.length > 0) {
          await storage.addTasks(results.tasks.restoredRows);
          setTasks(storage.getTasks());
        }
        if (Array.isArray(results?.syllabus?.restoredRows) && results.syllabus.restoredRows.length > 0) {
          const merged = [...syllabusItems, ...results.syllabus.restoredRows];
          setSyllabusItems(merged);
          try {
            localStorage.setItem('retrocal_syllabus_v1', JSON.stringify(merged));
          } catch {}
        }
        if (Array.isArray(results?.classroom?.restoredRows) && results.classroom.restoredRows.length > 0) {
          const merged = [...classroomItems, ...results.classroom.restoredRows];
          setClassroomItems(merged);
          try {
            localStorage.setItem('retrocal_classroom_v1', JSON.stringify(merged));
          } catch {}
        }
        if (
          Array.isArray(results?.habits?.newHabits) &&
          (results.habits.newHabits.length > 0 || (results.habits.newLogs?.length || 0) > 0)
        ) {
          try {
            const curH = JSON.parse(localStorage.getItem(HABITS_STORAGE_KEY) || '[]');
            const curL = JSON.parse(localStorage.getItem(HABIT_LOGS_STORAGE_KEY) || '[]');
            localStorage.setItem(
              HABITS_STORAGE_KEY,
              JSON.stringify([...curH, ...results.habits.newHabits])
            );
            localStorage.setItem(
              HABIT_LOGS_STORAGE_KEY,
              JSON.stringify([...curL, ...(results.habits.newLogs || [])])
            );
          } catch {}
        }
      }
      setKaiPrefs(loadKaiPreferences(supabaseUserId));
      setTheme(getSavedTheme());
      setDensity(getSavedDensity());
      window.dispatchEvent(new CustomEvent(NOTES_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent('retrocal_habits_updated'));
      const restoredCount = Object.values(results || {}).reduce(
        (sum, item) => sum + (Number(item?.restored) || 0),
        0
      );
      setGlobalStatusBanner({
        isError: false,
        message: `Backup merge complete (${restoredCount} item${restoredCount === 1 ? '' : 's'} restored).`,
      });
      setTimeout(() => setGlobalStatusBanner(''), 6000);
    } catch (err) {
      console.warn('Post-restore refresh warning:', err);
    }
  };

  const backupMeta = readBackupMetadata(supabaseUserId);
  const isGuestSession = !supabase || !supabaseUserId || supabaseUserId === 'anon';
  const showPeriodicBackupReminder =
    !isGuestSession && !backupReminderDismissed && isBackupReminderDue(backupMeta);

  const spotify = useSpotify({
    isOpen: isMusicOpen,
    isMinimized: isMusicMinimized,
    activeDeskTab,
    authUserId: supabaseUserId,
    isAuthReady: isSupabaseAuthReady,
    onAuthCallbackSuccess: () => {
      setIsMusicOpen(true);
      setIsMusicMinimized(false);
    },
  });

  const activeViewMeta =
    WORKSPACE_VIEWS.find((v) => v.id === activeDeskTab) || WORKSPACE_VIEWS[0];
  const ActiveViewIcon = activeViewMeta.icon;

  return (
    <div className="min-h-screen flex flex-col retro-desktop-bg overflow-x-hidden">
      {/* Minimal Global System Toolbar */}
      <RetroMenuBar
        activeMenu={activeMenu}
        setActiveMenu={setActiveMenu}
        onNewTask={handleOpenNewTask}
        onImportCsv={() => gateGuestAction('import tasks CSV', () => setImportModalTarget('tasks_csv'))}
        onImportSyllabusCsv={() => gateGuestAction('import syllabus CSV', () => setImportModalTarget('syllabus_csv'))}
        onImportClassroomCsv={() => gateGuestAction('import classroom CSV', () => setImportModalTarget('classroom_csv'))}
        onExportJson={handleGlobalExportJson}
        onOpenBackupModal={(tab = 'backup') =>
          gateGuestAction('back up or restore your workspace', () => {
            setBackupModalTab(tab);
            setIsBackupModalOpen(true);
          })
        }
        onWipeTasks={handleGlobalWipeTasks}
        onOpenAuth={() => {
          setAuthPromptReason('');
          setIsAuthModalOpen(true);
        }}
        onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
        onOpenApiGuide={() => setIsApiGuideModalOpen(true)}
        onOpenHelp={() => setIsHelpModalOpen(true)}
        activeDeskTab={activeDeskTab}
        onSelectDeskTab={handleSelectTab}
        notificationPermission={notificationPermission}
        onRequestNotification={handleRequestNotification}
        onTogglePomodoro={() => setIsPomodoroOpen((prev) => !prev)}
        pomodoroTimeStr={pomodoroTimeStr}
        isPomodoroRunning={isPomodoroRunning}
        onToggleNap={() => setIsNapOpen((prev) => !prev)}
        napStatus={napStatus}
        onToggleMusic={() => {
          setIsMusicOpen((prev) => !prev);
          setIsMusicMinimized(false);
        }}
        isMusicOpen={isMusicOpen}
        onToggleQuickNotes={() => {
          setIsQuickNotesOpen((prev) => !prev);
          setIsQuickNotesMinimized(false);
        }}
        isQuickNotesOpen={isQuickNotesOpen}
        onToggleKai={() => updateKaiPrefs((prev) => ({ ...prev, visible: !prev.visible }))}
        isKaiVisible={isKaiVisible}
        onOpenKaiStudio={() => setIsKaiStudioOpen(true)}
        theme={theme}
        onThemeChange={setTheme}
        density={density}
        onDensityChange={setDensity}
      />

      {/* Draggable Focus Pomodoro Timer (persists across tabs) */}
      <RetroPomodoro
        isOpen={isPomodoroOpen}
        onClose={() => setIsPomodoroOpen(false)}
        onTimerTick={(timeStr, running) => {
          setPomodoroTimeStr(timeStr);
          setIsPomodoroRunning(running);
        }}
      />

      {/* Persistent Floating Spotify Music Controller (optional, disabled/prototype until policy confirmed) */}
      <SpotifyMiniPlayer
        isOpen={isMusicOpen}
        isMinimized={isMusicMinimized}
        onToggleMinimize={() => setIsMusicMinimized((prev) => !prev)}
        onClose={() => setIsMusicOpen(false)}
        isModalOpen={
          isTaskModalOpen ||
          isAuthModalOpen ||
          isGoogleSyncModalOpen ||
          isApiGuideModalOpen ||
          isHelpModalOpen ||
          Boolean(currentAlert) ||
          isChatOpen ||
          isBackupModalOpen ||
          Boolean(importModalTarget) ||
          Boolean(destructiveDialog) ||
          isNapOpen
        }
        spotify={spotify}
      />

      {/* Persistent Floating Quick Notes Utility */}
      <QuickNotesWindow
        isOpen={isQuickNotesOpen}
        isMinimized={isQuickNotesMinimized}
        onMinimizeToggle={() => setIsQuickNotesMinimized((prev) => !prev)}
        onClose={() => setIsQuickNotesOpen(false)}
        onOpenNotesDesk={(noteId) => {
          if (noteId) setSelectedNoteId(noteId);
          setActiveDeskTab('notes');
        }}
        onConvertNoteToTask={handleConvertNoteToTask}
        authUserId={supabaseUserId}
        yieldBehindModal={
          isTaskModalOpen ||
          isAuthModalOpen ||
          isGoogleSyncModalOpen ||
          isApiGuideModalOpen ||
          isHelpModalOpen ||
          Boolean(currentAlert) ||
          isChatOpen ||
          isBackupModalOpen ||
          Boolean(importModalTarget) ||
          Boolean(destructiveDialog) ||
          isNapOpen
        }
      />

      {/* Main Workstation Container */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-[var(--kairo-desk-pad)] space-y-[var(--kairo-panel-gap)] min-w-0">
        {isGuestSession && (
          <div
            role="status"
            data-testid="guest-readonly-banner"
            className="px-3.5 py-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] text-xs font-mono flex flex-wrap items-center justify-between gap-2 shadow-[var(--kairo-shadow-sm)]"
          >
            <span>
              <strong>READ-ONLY DEMO:</strong> Browse sample tasks, calendar, Classroom, and habits freely. Sign in to save changes, upload files, or use KAIRO AI.
            </span>
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setAuthPromptReason('');
                setIsAuthModalOpen(true);
              }}
              className="min-h-[32px] md:min-h-0 px-2.5 py-1 border border-[var(--kairo-border-strong)] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[var(--kairo-radius)] text-[11px] cursor-pointer shrink-0"
            >
              Sign In
            </button>
          </div>
        )}

        {showPeriodicBackupReminder && (
          <div
            role="status"
            className="px-3.5 py-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] text-xs font-mono flex flex-wrap items-center justify-between gap-2 shadow-[var(--kairo-shadow-sm)]"
          >
            <span>
              {backupMeta.lastBackupAt
                ? `Backup reminder: last verified backup was ${new Date(backupMeta.lastBackupAt).toLocaleDateString()}.`
                : 'Backup reminder: save a verified JSON snapshot of your KAIRO workspace.'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setBackupModalTab('backup');
                  setIsBackupModalOpen(true);
                }}
                className="px-2 py-0.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[#1B1B1B] font-bold rounded-[var(--kairo-radius)] text-[11px] cursor-pointer"
              >
                Backup Now
              </button>
              <button
                type="button"
                onClick={() => {
                  writeBackupMetadata(supabaseUserId, {
                    lastReminderDismissedAt: new Date().toISOString(),
                  });
                  setBackupReminderDismissed(true);
                }}
                className="text-[11px] underline text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {globalStatusBanner && (
          <div
            role={globalStatusBanner?.isError ? 'alert' : 'status'}
            className={`px-3.5 py-2 border rounded-[var(--kairo-radius)] text-xs font-mono font-semibold flex items-center justify-between gap-2 ${
              globalStatusBanner?.isError
                ? 'border-[var(--kairo-danger)] bg-[#FDECEC] text-[var(--kairo-danger)]'
                : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]'
            }`}
          >
            <span>
              {typeof globalStatusBanner === 'string'
                ? globalStatusBanner
                : globalStatusBanner.message}
            </span>
            <button
              type="button"
              onClick={() => setGlobalStatusBanner('')}
              className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Workspace Header: Heading left, exactly 3 controls right (two compact rows on <768px) */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 md:gap-3 border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] px-3.5 py-2.5 md:px-4 md:py-3 shadow-[var(--kairo-shadow)]">
          {/* Left: Contextual Page Title & Description */}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-pixel text-base sm:text-lg font-bold text-[var(--kairo-fg)] tracking-wide">
                {activeViewMeta.label}
              </h1>
              <span className="text-[10px] font-mono text-[var(--kairo-muted)] hidden xl:inline">
                — Own your time.
              </span>
            </div>
            <p className="text-xs font-mono text-[var(--kairo-muted)] truncate">
              {activeViewMeta.subtitle}
            </p>
          </div>

          {/* Right: Exactly 3 Main Controls -> [ Workspace ▾ ] [ + New Task ] [ >_ KAIRO AI ] */}
          <div className="grid grid-cols-3 gap-1.5 w-full md:w-auto md:flex md:flex-wrap md:items-center md:justify-end md:gap-2.5 shrink-0">
            {/* Control 1: Compact View Selector Dropdown */}
            <div ref={viewSelectorRef} className="relative min-w-0">
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setActiveMenu((curr) => (curr === 'workspace-nav' ? null : 'workspace-nav'));
                }}
                aria-expanded={isViewSelectorOpen}
                aria-haspopup="menu"
                aria-label="Switch workstation view"
                className={`w-full md:w-auto min-h-[40px] md:min-h-0 h-8 px-2 md:px-3 border-[1.5px] border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] font-mono text-[11px] md:text-xs font-semibold shadow-[var(--kairo-shadow-sm)] flex items-center justify-center gap-1 md:gap-1.5 cursor-pointer transition-colors duration-150 ${
                  isViewSelectorOpen
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                    : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)]'
                }`}
              >
                <ActiveViewIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{activeViewMeta.label}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-75 shrink-0" />
              </button>

              {isViewSelectorOpen && (
                <div
                  role="menu"
                  aria-label="Workstation views"
                  className="absolute left-0 md:left-auto md:right-0 top-full mt-1.5 w-64 max-w-[calc(100vw-24px)] bg-[var(--kairo-elevated)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50 py-1.5 text-xs font-mono text-[var(--kairo-fg)]"
                >
                  {WORKSPACE_VIEWS.map((view) => {
                    const ViewIcon = view.icon;
                    const isActive = activeDeskTab === view.id;
                    return (
                      <button
                        key={view.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          sound.playClick();
                          handleSelectTab(view.id);
                          setActiveMenu(null);
                        }}
                        className={`w-full min-h-[40px] md:min-h-0 text-left px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors duration-150 ${
                          isActive
                            ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                            : 'hover:bg-[var(--kairo-surface)]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <ViewIcon className="w-4 h-4 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-semibold leading-tight">{view.label}</div>
                            <div
                              className={`text-[10px] truncate mt-0.5 ${
                                isActive ? 'opacity-85' : 'text-[var(--kairo-muted)]'
                              }`}
                            >
                              {view.menuHint}
                            </div>
                          </div>
                        </div>
                        {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Control 2: Orange New Task Primary CTA */}
            <RetroButton
              variant="accent"
              size="sm"
              onClick={handleOpenNewTask}
              className="w-full md:w-auto px-1.5 md:px-2.5 text-[11px] md:text-xs whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>New Task</span>
            </RetroButton>

            {/* Control 3: Carbon-Black KAIRO AI Terminal Trigger */}
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setActiveMenu(null);
                setIsChatOpen((prev) => !prev);
              }}
              className="w-full md:w-auto min-h-[40px] md:min-h-0 h-8 px-1.5 md:px-3 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] hover:border-[var(--kairo-accent)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow-sm)] font-mono text-[11px] md:text-xs font-bold flex items-center justify-center gap-1 md:gap-1.5 cursor-pointer transition-colors duration-150 shrink-0 whitespace-nowrap"
              title="Open KAIRO AI Dual-Engine Terminal"
            >
              <Terminal
                className={`w-3.5 h-3.5 shrink-0 ${
                  theme === 'classic-mono' ? 'text-white' : 'text-[var(--kairo-accent)]'
                }`}
              />
              <span>KAIRO AI</span>
            </button>
          </div>
        </div>

        {/* Active View Content */}
        {activeDeskTab === 'workspace' && (
          <div className="space-y-3 min-w-0">
            {/* Mobile-only Segmented Pane Switcher (< 768px) */}
            <div
              role="tablist"
              aria-label="Workspace mobile pane switcher"
              className="md:hidden grid grid-cols-2 border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow-sm)] overflow-hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileWorkspacePane === 'tasks'}
                onClick={() => {
                  sound.playClick();
                  setMobileWorkspacePane('tasks');
                }}
                className={`min-h-[42px] px-3 py-2 font-pixel text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 border-r border-[var(--kairo-border-strong)] ${
                  mobileWorkspacePane === 'tasks'
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                    : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-surface)]'
                }`}
              >
                <span>TASKS</span>
                <span className="font-mono text-[10px] opacity-85">
                  ({taskDeskPending})
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileWorkspacePane === 'calendar'}
                onClick={() => {
                  sound.playClick();
                  setMobileWorkspacePane('calendar');
                }}
                className={`min-h-[42px] px-3 py-2 font-pixel text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 ${
                  mobileWorkspacePane === 'calendar'
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                    : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-surface)]'
                }`}
              >
                <span>CALENDAR</span>
              </button>
            </div>

            <div
              ref={splitContainerRef}
              className="flex flex-col lg:flex-row items-start gap-[var(--kairo-panel-gap)] lg:gap-0 min-w-0"
            >
              {/* Left Panel: Task Desk (Initial 35%) */}
              <div
                className={`${
                  mobileWorkspacePane === 'tasks' ? 'block' : 'hidden md:block'
                } w-full lg:w-auto lg:basis-[var(--kairo-split)] lg:shrink-0 min-w-0`}
                style={{ '--kairo-split': `${splitRatio}%` }}
              >
              <div className="lg:pr-1">
                <RetroWindow
                  title="TASK DESK"
                  subtitle={`${taskDeskPending} PENDING`}
                  icon="☑"
                  statusText={`${taskDeskCount} tasks · cloud sync ready`}
                  headerActions={
                    <RetroButton variant="accent" size="xs" onClick={handleOpenNewTask}>
                      <Plus className="w-3 h-3" />
                      <span>New</span>
                    </RetroButton>
                  }
                >
                  <TaskDesk
                    tasks={tasks}
                    taskSeries={taskSeries}
                    onTaskSeriesChange={setTaskSeries}
                    onNewPlan={handleOpenNewPlan}
                    onRequestImportCsv={() => gateGuestAction('import tasks CSV', () => setImportModalTarget('tasks_csv'))}
                    onRequestWipeTasks={handleGlobalWipeTasks}
                    authUserId={supabaseUserId}
                    studyTasks={studyTasks}
                    onToggleStudyTask={handleToggleStudyTask}
                    onOpenStudyTask={handleOpenStudyTask}
                    onImportTasks={handleImportTasks}
                    onUpdateTask={handleUpdateTask}
                    onDeleteTask={handleDeleteTask}
                    onClearCompleted={handleClearCompleted}
                    onEditTask={handleOpenEditTask}
                    onNewTask={handleOpenNewTask}
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                    focusedPlanTarget={focusedPlanTarget}
                    weakConcepts={sharedChat.coachAnalytics?.weakConcepts || []}
                    onAskKaiAboutPlan={({ plan, nextMilestone }) => {
                      sharedChat.switchMode('coach');
                      setIsChatOpen(true);
                      if (nextMilestone?.title) {
                        sharedChat.sendMessage(
                          `From my learning plan "${plan?.name || ''}", explain the next milestone: "${nextMilestone.title}" cleanly with one practical example.`
                        );
                      }
                    }}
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
            <div
              className={`${
                mobileWorkspacePane === 'calendar' ? 'block' : 'hidden md:block'
              } w-full lg:flex-1 min-w-0`}
            >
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
                    googleSyncStatus={googleSyncStatus}
                    classroomItems={classroomItems}
                    syllabusItems={syllabusItems}
                    studyTasks={studyTasks}
                    onOpenClassroomTopic={handleOpenStudyTask}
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
          </div>
        )}

        {activeDeskTab === 'tasks' && (
          <RetroWindow
            title="TASK DESK"
            subtitle={`${taskDeskPending} PENDING`}
            icon="☑"
            statusText={`${taskDeskCount} tasks · cloud sync ready`}
            headerActions={
              <RetroButton variant="accent" size="xs" onClick={handleOpenNewTask}>
                <Plus className="w-3 h-3" />
                <span>New Task</span>
              </RetroButton>
            }
          >
            <TaskDesk
              tasks={tasks}
              taskSeries={taskSeries}
              onTaskSeriesChange={setTaskSeries}
              onNewPlan={handleOpenNewPlan}
              onRequestImportCsv={() => gateGuestAction('import tasks CSV', () => setImportModalTarget('tasks_csv'))}
              onRequestWipeTasks={handleGlobalWipeTasks}
              authUserId={supabaseUserId}
              studyTasks={studyTasks}
              onToggleStudyTask={handleToggleStudyTask}
              onOpenStudyTask={handleOpenStudyTask}
              onImportTasks={handleImportTasks}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
              onClearCompleted={handleClearCompleted}
              onEditTask={handleOpenEditTask}
              onNewTask={handleOpenNewTask}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              focusedPlanTarget={focusedPlanTarget}
              weakConcepts={sharedChat.coachAnalytics?.weakConcepts || []}
              onAskKaiAboutPlan={({ plan, nextMilestone }) => {
                sharedChat.switchMode('coach');
                setIsChatOpen(true);
                if (nextMilestone?.title) {
                  sharedChat.sendMessage(
                    `From my learning plan "${plan?.name || ''}", explain the next milestone: "${nextMilestone.title}" cleanly with one practical example.`
                  );
                }
              }}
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
                    googleSyncStatus={googleSyncStatus}
              classroomItems={classroomItems}
              syllabusItems={syllabusItems}
              studyTasks={studyTasks}
              onOpenClassroomTopic={handleOpenStudyTask}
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
          <React.Suspense
            fallback={
              <div className="p-8 text-center font-mono text-xs text-[var(--kairo-muted)] border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)]">
                Loading Classroom...
              </div>
            }
          >
            <CourseDesk
              onClose={() => setActiveDeskTab('workspace')}
              classroomItems={classroomItems}
              onClassroomChange={handleClassroomChange}
              moduleNotes={moduleNotes}
              targetTopic={classroomTarget}
              onAskKaiLecture={({ subject, moduleName, topic }) => {
                sharedChat.switchMode('coach');
                if (subject) {
                  sharedChat.updateLearningProfile({ subject });
                }
                setIsChatOpen(true);
                sharedChat.sendMessage(
                  `Help me understand the Classroom lecture "${topic}" (${subject}${moduleName ? ` · ${moduleName}` : ''}) clearly with a short example.`
                );
              }}
            />
          </React.Suspense>
        )}

        {activeDeskTab === 'syllabus' && (
          <SyllabusDesk
            embedded
            syllabusItems={syllabusItems}
            onSyllabusChange={handleSyllabusChange}
            moduleNotes={moduleNotes}
            onOpenClassroom={handleOpenClassroomTopic}
            onClose={() => setActiveDeskTab('workspace')}
          />
        )}

        {activeDeskTab === 'habits' && (
          <React.Suspense
            fallback={
              <div className="p-8 text-center font-mono text-xs text-[var(--kairo-muted)] border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)]">
                Loading Habit Desk...
              </div>
            }
          >
            <HabitDesk
              onClose={() => setActiveDeskTab('workspace')}
              authUserId={supabaseUserId}
            />
          </React.Suspense>
        )}

        {activeDeskTab === 'notes' && (
          <React.Suspense
            fallback={
              <div className="p-8 text-center font-mono text-xs text-[var(--kairo-muted)] border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)]">
                Loading Notes Desk...
              </div>
            }
          >
            <NotesDesk
              onClose={() => setActiveDeskTab('workspace')}
              authUserId={supabaseUserId}
              onConvertNoteToTask={handleConvertNoteToTask}
              onCreateExtractedTasks={handleCreateExtractedTasks}
              onOpenPlanFromNote={(note) => handleCreateExtractedTasks([], note, true)}
              selectedNoteIdExternal={selectedNoteId}
            />
          </React.Suspense>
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
        onClose={() => {
          setIsTaskModalOpen(false);
          setTaskModalPrefill(null);
        }}
        task={editingTask}
        onSave={handleSaveModalTask}
        defaultDate={selectedDate}
        defaultTime={modalDefaultTime}
        existingTasks={tasks}
        prefill={taskModalPrefill}
        isGoogleConnected={googleSyncStatus?.status === 'connected'}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setAuthPromptReason('');
        }}
        user={user}
        onUpdateUser={setUser}
        promptReason={authPromptReason}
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

      {isChatOpen && (
        <React.Suspense fallback={null}>
          <ChatDesk
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
            setTasks={setTasks}
            chatState={sharedChat}
            kaiPreferences={kaiPrefs}
            onOpenClassroomSubject={(subj) => {
              setClassroomTarget({ subject: subj, nonce: Date.now() });
              setActiveDeskTab('classroom');
            }}
          />
        </React.Suspense>
      )}

      <PowerNapOverlay
        isOpen={isNapOpen}
        onClose={() => setIsNapOpen(false)}
        onStatusChange={setNapStatus}
      />

      {isKaiStudioOpen && (
        <React.Suspense fallback={null}>
          <KaiStudioModal
            isOpen={isKaiStudioOpen}
            onClose={() => setIsKaiStudioOpen(false)}
            savedPreferences={kaiPrefs}
            onApply={(next) => updateKaiPrefs(next)}
          />
        </React.Suspense>
      )}

      {isBackupModalOpen && (
        <React.Suspense fallback={null}>
          <BackupRestoreModal
            isOpen={isBackupModalOpen}
            onClose={() => setIsBackupModalOpen(false)}
            initialTab={backupModalTab}
            supabaseClient={supabase}
            authUserId={supabaseUserId}
            localStateSnapshot={buildLocalBackupSnapshot()}
            onSwitchToImportTarget={(targetId) => {
              setIsBackupModalOpen(false);
              setImportModalTarget(targetId);
            }}
            onRestoreComplete={handleBackupRestoreComplete}
          />
        </React.Suspense>
      )}

      {importModalTarget && (
        <React.Suspense fallback={null}>
          <ImportDropModal
            isOpen={Boolean(importModalTarget)}
            onClose={() => setImportModalTarget(null)}
            target={importModalTarget}
            onSwitchTarget={(nextTarget) => {
              if (nextTarget === 'backup_json') {
                setImportModalTarget(null);
                setBackupModalTab('restore');
                setIsBackupModalOpen(true);
              } else {
                setImportModalTarget(nextTarget);
              }
            }}
            onDownloadSample={
              importModalTarget === 'tasks_csv' ||
              importModalTarget === 'syllabus_csv' ||
              importModalTarget === 'classroom_csv'
                ? () => handleDownloadCsvSampleTemplate(importModalTarget)
                : null
            }
            onConfirmImport={handleDropModalImport}
          />
        </React.Suspense>
      )}

      {destructiveDialog && (
        <React.Suspense fallback={null}>
          <ConfirmDestructiveModal
            isOpen={Boolean(destructiveDialog)}
            onClose={() => setDestructiveDialog(null)}
            title={destructiveDialog.title}
            description={destructiveDialog.description}
            backupCategories={destructiveDialog.backupCategories}
            supabaseClient={supabase}
            authUserId={supabaseUserId}
            localStateSnapshot={buildLocalBackupSnapshot()}
            confirmButtonLabel={destructiveDialog.confirmButtonLabel}
            onConfirmDelete={destructiveDialog.onConfirmDelete}
          />
        </React.Suspense>
      )}

      {/* Phase 6 & 7 Persistent Personalized Floating KAI-01 Companion (Shared chatStore) */}
      <KaiFloatingCompanion
        chatState={sharedChat}
        authUserId={supabaseUserId}
        preferences={kaiPrefs}
        isVisible={isKaiVisible}
        onHide={() => updateKaiPrefs((prev) => ({ ...prev, visible: false }))}
        onOpenStudio={() => setIsKaiStudioOpen(true)}
        onExpandFullChat={() => setIsChatOpen(true)}
        isChatOpen={isChatOpen}
        isPomodoroRunning={isPomodoroRunning}
        isAnyModalOpen={
          isTaskModalOpen ||
          isAuthModalOpen ||
          isGoogleSyncModalOpen ||
          isApiGuideModalOpen ||
          isHelpModalOpen ||
          Boolean(currentAlert) ||
          isChatOpen ||
          isKaiStudioOpen ||
          isBackupModalOpen ||
          Boolean(importModalTarget) ||
          Boolean(destructiveDialog) ||
          isNapOpen
        }
      />
    </div>
  );
}
