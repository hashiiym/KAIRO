import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  LogOut,
  Plus,
  FileUp,
  BookOpen,
  Tv,
  Download,
  Archive,
  Database,
  Info,
  Cloud,
  Calendar,
  Cpu,
  Trash2,
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  Clock,
  Timer,
  Moon,
  Music,
  StickyNote,
  Check,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import { sound } from '../utils/audio';
import { supabase, signInWithGoogle, signOut } from '../utils/storage';
import { THEME_OPTIONS, DENSITY_OPTIONS } from '../utils/theme';
import KairoLogo from './ui/KairoLogo';

const NAV_ITEMS = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'classroom', label: 'Classroom' },
  { id: 'syllabus', label: 'Syllabus' },
  { id: 'habits', label: 'Habits' },
  { id: 'notes', label: 'Notes' },
];

export default function RetroMenuBar({
  activeMenu,
  setActiveMenu,
  onNewTask,
  onImportCsv,
  onImportSyllabusCsv,
  onImportClassroomCsv,
  onExportJson,
  onOpenBackupModal,
  onWipeTasks,
  onOpenAuth,
  onOpenGoogleSync,
  onOpenApiGuide,
  onOpenHelp,
  activeDeskTab,
  onSelectDeskTab,
  notificationPermission,
  onRequestNotification,
  onTogglePomodoro,
  pomodoroTimeStr,
  isPomodoroRunning,
  onToggleNap,
  napStatus,
  onToggleMusic,
  isMusicOpen,
  onToggleQuickNotes,
  isQuickNotesOpen,
  onToggleKai,
  isKaiVisible = true,
  onOpenKaiStudio,
  theme,
  onThemeChange,
  density,
  onDensityChange,
}) {
  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(sound.enabled);
  const [dataMenuExpanded, setDataMenuExpanded] = useState(false);
  const [sessionUser, setSessionUser] = useState(null);
  const menuContainerRef = useRef(null);
  const logoClickCountRef = useRef(0);
  const logoClickTimerRef = useRef(null);

  const isFileOpen = activeMenu === 'file';
  const isViewOpen = activeMenu === 'view';

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTimeStr(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setDateStr(
        now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
      );
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSessionUser(session?.user || null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUser(session?.user || null);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // Reset nested Data Management expansion when File menu closes
  useEffect(() => {
    if (!isFileOpen) setDataMenuExpanded(false);
  }, [isFileOpen]);

  // Outside click + Escape + arrow key navigation
  useEffect(() => {
    if (!isFileOpen && !isViewOpen) return;

    const handleOutside = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setActiveMenu(null);
      }
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setActiveMenu(null);
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && menuContainerRef.current) {
        const items = Array.from(
          menuContainerRef.current.querySelectorAll('[role="menuitem"]:not([disabled])')
        );
        if (items.length === 0) return;
        const idx = items.indexOf(document.activeElement);
        e.preventDefault();
        if (e.key === 'ArrowDown') {
          items[(idx + 1) % items.length]?.focus();
        } else {
          items[(idx - 1 + items.length) % items.length]?.focus();
        }
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isFileOpen, isViewOpen, setActiveMenu]);

  const toggleSound = () => {
    const val = sound.toggle();
    setSoundEnabled(val);
  };

  const handleGoogleSignIn = async () => {
    sound.playClick();
    if (!supabase) {
      alert('Supabase is not configured. Check your environment variables.');
      return;
    }
    try {
      const { error } = await signInWithGoogle();
      if (error) throw error;
    } catch (err) {
      console.error('Google Sign In Error:', err);
      alert('Google Sign-In Error: ' + err.message);
    }
  };

  const handleSignOut = async () => {
    sound.playClick();
    if (!supabase) return;
    try {
      await signOut();
      setSessionUser(null);
    } catch (err) {
      console.error('Sign Out Error:', err);
    }
  };

  const handleMenuToggle = (menuName) => {
    sound.playClick();
    setActiveMenu((curr) => (curr === menuName ? null : menuName));
  };

  const closeMenus = () => setActiveMenu(null);

  useEffect(() => {
    return () => {
      if (logoClickTimerRef.current) clearTimeout(logoClickTimerRef.current);
    };
  }, []);

  const handleLogoClick = () => {
    sound.playClick();
    closeMenus();

    logoClickCountRef.current += 1;
    if (logoClickTimerRef.current) {
      clearTimeout(logoClickTimerRef.current);
    }

    if (logoClickCountRef.current >= 3) {
      onOpenHelp?.();
    } else {
      onSelectDeskTab?.('workspace');
    }

    logoClickTimerRef.current = setTimeout(() => {
      logoClickCountRef.current = 0;
      logoClickTimerRef.current = null;
    }, 900);
  };

  const isNapRunning = Boolean(napStatus?.isActive || napStatus?.isRinging);

  return (
    <header
      ref={menuContainerRef}
      className="w-full bg-[var(--kairo-surface)] border-b-2 border-[var(--kairo-border-strong)] text-xs font-mono select-none sticky top-0 z-40 shadow-[0_2px_0px_var(--kairo-border-strong)]"
    >
      <div className="max-w-[1600px] mx-auto flex flex-row justify-between items-center w-full px-3 md:px-6 h-12 gap-2 md:gap-3">
        {/* LEFT SIDE: KAIRO Logo + Wordmark + V2.0 + File + View (+ temporary active timer if running) */}
        <div className="flex items-center gap-1 md:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleLogoClick}
            className="flex items-center gap-1.5 md:gap-2 pr-0.5 md:pr-1 py-0.5 min-h-[40px] md:min-h-0 rounded-[var(--kairo-radius)] hover:opacity-90 cursor-pointer shrink-0"
            title="Go to Workspace (click 3× for About KAIRO)"
          >
            <span className="md:hidden">
              <KairoLogo size={24} />
            </span>
            <span className="hidden md:inline-flex">
              <KairoLogo
                size={24}
                variant="horizontal"
                darkSurface={theme === 'midnight-retro'}
              />
            </span>
            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)]">
              V2.0
            </span>
          </button>

          <div className="h-5 border-l border-[var(--kairo-border-subtle)] hidden md:block" />

          {/* File Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleMenuToggle('file')}
              aria-expanded={isFileOpen}
              aria-haspopup="menu"
              className={`px-2 md:px-2.5 py-1 min-h-[40px] md:min-h-0 rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer flex items-center gap-1 font-semibold ${
                isFileOpen
                  ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                  : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-elevated)]'
              }`}
            >
              <span>File</span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {isFileOpen && (
              <div
                role="menu"
                aria-label="File menu"
                className="absolute left-0 top-full mt-1.5 w-64 max-w-[calc(100vw-24px)] bg-[var(--kairo-elevated)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50 py-1.5 text-xs text-[var(--kairo-fg)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    closeMenus();
                    onNewTask?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>New Task</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    closeMenus();
                    onImportCsv?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 shrink-0" />
                  <span>Import Tasks CSV…</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    closeMenus();
                    onImportSyllabusCsv?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>Import Syllabus CSV</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    closeMenus();
                    onImportClassroomCsv?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <Tv className="w-3.5 h-3.5 shrink-0" />
                  <span>Import Classroom CSV</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenus();
                    onExportJson?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Export JSON</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    closeMenus();
                    onOpenBackupModal?.('backup');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 shrink-0 text-[var(--kairo-accent)]" />
                  <span>Backup &amp; Restore…</span>
                </button>

                <div className="border-t border-[var(--kairo-border-subtle)] my-1" />

                {/* Data Management Expandable Group */}
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={dataMenuExpanded}
                  onClick={() => {
                    sound.playClick();
                    setDataMenuExpanded((prev) => !prev);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Database className="w-3.5 h-3.5 shrink-0" />
                    <span>Data Management</span>
                  </span>
                  {dataMenuExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 opacity-75" />
                  )}
                </button>

                {dataMenuExpanded && (
                  <div className="bg-[var(--kairo-surface)] border-y border-[var(--kairo-border-subtle)] py-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        sound.playClick();
                        closeMenus();
                        onOpenAuth?.();
                      }}
                      className="w-full text-left pl-8 pr-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span>Cloud Account &amp; Sync</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        sound.playClick();
                        closeMenus();
                        onOpenGoogleSync?.();
                      }}
                      className="w-full text-left pl-8 pr-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>Google Calendar Sync</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        sound.playClick();
                        closeMenus();
                        onOpenApiGuide?.();
                      }}
                      className="w-full text-left pl-8 pr-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                    >
                      <Cpu className="w-3.5 h-3.5 shrink-0" />
                      <span>System Info &amp; APIs</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenus();
                        onWipeTasks?.();
                      }}
                      className="w-full text-left pl-8 pr-3 py-1.5 text-[var(--kairo-danger)] hover:bg-[var(--kairo-danger)] hover:text-white flex items-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Wipe All Tasks…</span>
                    </button>
                  </div>
                )}

                <div className="border-t border-[var(--kairo-border-subtle)] my-1" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    closeMenus();
                    onOpenHelp?.();
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2.5 cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>About KAIRO</span>
                </button>
              </div>
            )}
          </div>

          {/* View Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleMenuToggle('view')}
              aria-expanded={isViewOpen}
              aria-haspopup="menu"
              className={`px-2 md:px-2.5 py-1 min-h-[40px] md:min-h-0 rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer flex items-center gap-1 font-semibold ${
                isViewOpen
                  ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                  : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-elevated)]'
              }`}
            >
              <span>View</span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {isViewOpen && (
              <div
                role="menu"
                aria-label="View menu"
                className="absolute left-0 top-full mt-1.5 w-64 max-w-[calc(100vw-24px)] bg-[var(--kairo-elevated)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50 py-1.5 text-xs text-[var(--kairo-fg)] max-h-[82vh] overflow-y-auto"
              >
                {/* Group 1 — Navigate */}
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  Navigate
                </div>
                {NAV_ITEMS.map((item) => {
                  const isActive = activeDeskTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        sound.playClick();
                        onSelectDeskTab?.(item.id);
                        closeMenus();
                      }}
                      className={`w-full text-left px-3 py-1.5 flex items-center justify-between cursor-pointer transition-colors duration-150 ${
                        isActive
                          ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] font-semibold'
                          : 'hover:bg-[var(--kairo-surface)]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}

                <div className="border-t border-[var(--kairo-border-subtle)] my-1.5" />

                {/* Group 2 — Focus Utilities */}
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  Focus Utilities
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onTogglePomodoro?.();
                    closeMenus();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Timer className="w-3.5 h-3.5 shrink-0" />
                    <span>Pomodoro Timer</span>
                  </span>
                  {isPomodoroRunning && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px]">
                      {pomodoroTimeStr}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onToggleNap?.();
                    closeMenus();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Moon className="w-3.5 h-3.5 shrink-0" />
                    <span>Nap Mode</span>
                  </span>
                  {isNapRunning && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px]">
                      {napStatus?.timeStr}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onToggleMusic?.();
                    closeMenus();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Music className="w-3.5 h-3.5 shrink-0" />
                    <span>Music</span>
                  </span>
                  {isMusicOpen && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[2px]">
                      OPEN
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onToggleQuickNotes?.();
                    closeMenus();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <StickyNote className="w-3.5 h-3.5 shrink-0" />
                    <span>Quick Notes</span>
                  </span>
                  {isQuickNotesOpen && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[2px]">
                      OPEN
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onToggleKai?.();
                    closeMenus();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>KAI Companion</span>
                  </span>
                  {isKaiVisible && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[2px]">
                      ON
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onOpenKaiStudio?.();
                    closeMenus();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>Customize KAI</span>
                  </span>
                  <span className="text-[9px] font-mono text-[var(--kairo-muted)] group-hover:text-current">
                    Studio
                  </span>
                </button>

                <div className="border-t border-[var(--kairo-border-subtle)] my-1.5" />

                {/* Group 3 — Appearance */}
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  Appearance
                </div>
                {THEME_OPTIONS.map((opt) => {
                  const isActive = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        sound.playClick();
                        onThemeChange?.(opt.id);
                      }}
                      className={`w-full text-left px-3 py-1.5 flex items-center justify-between cursor-pointer transition-colors duration-150 ${
                        isActive
                          ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] font-semibold'
                          : 'hover:bg-[var(--kairo-surface)]'
                      }`}
                    >
                      <span>{opt.name}</span>
                      {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}

                <div className="px-3 pt-2 pb-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    {DENSITY_OPTIONS.map((opt) => {
                      const active = density === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            sound.playClick();
                            onDensityChange?.(opt.id);
                          }}
                          className={`py-1 px-2 border text-[11px] font-semibold rounded-[var(--kairo-radius)] cursor-pointer transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border-[var(--kairo-border-strong)]'
                              : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                          }`}
                        >
                          {opt.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-[var(--kairo-border-subtle)] my-1.5" />

                {/* Group 4 — System Preferences */}
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  System Preferences
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => toggleSound()}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {soundEnabled ? (
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>Sound Effects</span>
                  </span>
                  <span className="font-bold text-[11px]">{soundEnabled ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.playClick();
                    onRequestNotification?.();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {notificationPermission === 'granted' ? (
                      <Bell className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>Notifications</span>
                  </span>
                  <span className="font-bold text-[11px]">
                    {notificationPermission === 'granted' ? 'ACTIVE' : 'OFF'}
                  </span>
                </button>

                <div className="px-3 py-1.5 mt-0.5 border-t border-[var(--kairo-border-subtle)] flex items-center justify-between text-[11px] text-[var(--kairo-muted)]">
                  <span className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{dateStr}</span>
                  </span>
                  <span className="font-semibold text-[var(--kairo-fg)]">{timeStr}</span>
                </div>
              </div>
            )}
          </div>

          {/* Temporary Left-Side Active Session Countdown (visible ONLY while Pomodoro or Nap is running) */}
          {isPomodoroRunning && (
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onTogglePomodoro?.();
              }}
              className="px-2 py-0.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[var(--kairo-radius)] text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              title="Pomodoro Focus active — click to open timer"
              aria-label="Open active Pomodoro timer"
            >
              <Timer className="w-3 h-3" />
              <span>{pomodoroTimeStr}</span>
            </button>
          )}

          {isNapRunning && (
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onToggleNap?.();
              }}
              className="px-2 py-0.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              title="Power Nap active — click to open timer"
              aria-label="Open active Power Nap timer"
            >
              <Moon className="w-3 h-3" />
              <span>{napStatus?.timeStr}</span>
            </button>
          )}
        </div>

        {/* MIDDLE: Intentionally empty for spacious minimal OS toolbar */}

        {/* RIGHT SIDE: Only Sign In OR authenticated compact user profile */}
        <div className="flex items-center gap-1.5 shrink-0">
          {sessionUser ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  onOpenAuth?.();
                }}
                className="px-2.5 py-1 min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 justify-center border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center gap-1.5 cursor-pointer text-[11px]"
                title={`Signed in as ${sessionUser.email}`}
                aria-label={`Account status for ${sessionUser.email}`}
              >
                <span className="w-2.5 h-2.5 md:w-2 md:h-2 rounded-full bg-emerald-500 border border-[var(--kairo-border-strong)] shrink-0" />
                <span className="hidden md:inline max-w-[140px] lg:max-w-[160px] truncate font-semibold">
                  {sessionUser.email}
                </span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="p-1.5 min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 flex items-center justify-center border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] cursor-pointer"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="px-3 py-1 min-h-[40px] md:min-h-0 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] hover:bg-[var(--kairo-fg)] hover:text-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] font-mono text-[11px] font-bold shadow-[1px_1px_0px_var(--kairo-border-strong)] transition-colors duration-150 cursor-pointer shrink-0"
              title="Sign in with Google via Supabase Authentication"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
