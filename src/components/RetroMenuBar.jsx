import React, { useState, useEffect, useRef } from 'react';
import {
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  Palette,
  Moon,
  ChevronDown,
  LogOut,
  Info,
  Cloud,
  Calendar,
  Cpu,
} from 'lucide-react';
import { sound } from '../utils/audio';
import { supabase, signInWithGoogle, signOut } from '../utils/storage';
import KairoLogo from './ui/KairoLogo';
import ThemeSelector from './ui/ThemeSelector';

export default function RetroMenuBar({
  onOpenAuth,
  onOpenGoogleSync,
  onOpenApiGuide,
  onOpenHelp,
  activeView,
  setActiveView,
  activeDeskTab,
  onSelectDeskTab,
  notificationPermission,
  onRequestNotification,
  isPomodoroOpen,
  onTogglePomodoro,
  pomodoroTimeStr,
  isPomodoroRunning,
  isNapOpen,
  onToggleNap,
  theme,
  onThemeChange,
  density,
  onDensityChange,
}) {
  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(sound.enabled);
  const [activeMenu, setActiveMenu] = useState(null); // 'file' | 'view' | 'appearance' | null
  const [sessionUser, setSessionUser] = useState(null);
  const menuContainerRef = useRef(null);

  // Live clock
  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTimeStr(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setDateStr(now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  // Supabase Auth session listener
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

  // Close menus on outside click or Escape
  useEffect(() => {
    if (!activeMenu) return;
    const handleOutside = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setActiveMenu(null);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setActiveMenu(null);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [activeMenu]);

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

  return (
    <header
      ref={menuContainerRef}
      className="w-full bg-[var(--kairo-surface)] border-b-2 border-[var(--kairo-border-strong)] text-xs font-mono select-none sticky top-0 z-40 shadow-[0_2px_0px_var(--kairo-border-strong)]"
    >
      <div className="max-w-[1600px] mx-auto flex flex-row justify-between items-center w-full px-3 sm:px-6 h-12 gap-2">
        {/* Left Section: KAIRO Emblem, Wordmark, File & View */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onOpenHelp?.();
            }}
            className="flex items-center gap-2 pr-1 py-0.5 rounded-[var(--kairo-radius)] hover:opacity-90 cursor-pointer shrink-0"
            title="About KAIRO — Own your time."
          >
            <span className="sm:hidden">
              <KairoLogo size={24} />
            </span>
            <span className="hidden sm:inline-flex">
              <KairoLogo
                size={24}
                variant="horizontal"
                darkSurface={theme === 'midnight-retro'}
              />
            </span>
            <span className="hidden md:inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)]">
              V2.0
            </span>
          </button>

          <div className="h-5 border-l border-[var(--kairo-border-subtle)] hidden sm:block" />

          {/* File Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleMenuToggle('file')}
              aria-expanded={activeMenu === 'file'}
              className={`px-2 py-1 rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer flex items-center gap-1 font-medium ${
                activeMenu === 'file'
                  ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                  : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-elevated)]'
              }`}
            >
              <span>File</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {activeMenu === 'file' && (
              <div className="absolute left-0 top-full mt-1.5 w-60 bg-[var(--kairo-elevated)] border-2 border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50 py-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    onOpenAuth?.();
                    setActiveMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Cloud Account &amp; Sync</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    onOpenGoogleSync?.();
                    setActiveMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Google Calendar Sync</span>
                </button>
                <div className="border-t border-[var(--kairo-border-subtle)] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    onOpenApiGuide?.();
                    setActiveMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>System Info &amp; APIs</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    onOpenHelp?.();
                    setActiveMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>About KAIRO</span>
                </button>
              </div>
            )}
          </div>

          {/* View & Appearance Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => handleMenuToggle('view')}
              aria-expanded={activeMenu === 'view'}
              className={`px-2 py-1 rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer flex items-center gap-1 font-medium ${
                activeMenu === 'view'
                  ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                  : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-elevated)]'
              }`}
            >
              <span>View</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {activeMenu === 'view' && (
              <div className="absolute left-0 top-full mt-1.5 w-64 bg-[var(--kairo-elevated)] border-2 border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50 py-1.5 text-xs max-h-[80vh] overflow-y-auto">
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  WORKSTATION VIEWS
                </div>
                {[
                  { id: 'workspace', label: 'Workspace (Split)' },
                  { id: 'tasks', label: 'Tasks' },
                  { id: 'calendar', label: 'Calendar' },
                  { id: 'classroom', label: 'Classroom' },
                  { id: 'syllabus', label: 'Syllabus' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      onSelectDeskTab?.(item.id);
                      setActiveMenu(null);
                    }}
                    className={`w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between cursor-pointer ${
                      activeDeskTab === item.id ? 'font-bold' : ''
                    }`}
                  >
                    <span>{item.label}</span>
                    <span>{activeDeskTab === item.id ? '✓' : ''}</span>
                  </button>
                ))}

                <div className="border-t border-[var(--kairo-border-subtle)] my-1.5" />
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  CALENDAR MODE
                </div>
                {[
                  { id: 'month', label: 'Month Matrix' },
                  { id: 'week', label: 'Week Grid' },
                  { id: 'day', label: 'Daily Agenda' },
                ].map((cItem) => (
                  <button
                    key={cItem.id}
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setActiveView?.(cItem.id);
                      setActiveMenu(null);
                    }}
                    className={`w-full text-left px-3 py-1 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between cursor-pointer ${
                      activeView === cItem.id ? 'font-bold' : ''
                    }`}
                  >
                    <span>{cItem.label}</span>
                    <span>{activeView === cItem.id ? '✓' : ''}</span>
                  </button>
                ))}

                <div className="border-t border-[var(--kairo-border-subtle)] my-1.5" />
                <div className="px-3 py-1 text-[10px] font-pixel text-[var(--kairo-muted)] uppercase">
                  SYSTEM UTILITIES
                </div>
                <button
                  type="button"
                  onClick={() => toggleSound()}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between cursor-pointer"
                >
                  <span>8-Bit Sound FX</span>
                  <span className="font-bold">{soundEnabled ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    onRequestNotification?.();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center justify-between cursor-pointer"
                >
                  <span>Notifications</span>
                  <span className="font-bold">
                    {notificationPermission === 'granted' ? 'ACTIVE' : 'OFF'}
                  </span>
                </button>

                <div className="border-t border-[var(--kairo-border-subtle)] my-1.5" />
                <ThemeSelector
                  theme={theme}
                  onThemeChange={onThemeChange}
                  density={density}
                  onDensityChange={onDensityChange}
                  compact
                />
              </div>
            )}
          </div>
        </div>

        {/* Center/Right Section: Pomodoro, Utilities, Account, Clock */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Compact Pomodoro Timer */}
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onTogglePomodoro?.();
            }}
            className={`px-2.5 py-1 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center gap-1.5 font-mono text-xs font-semibold shadow-[1px_1px_0px_var(--kairo-border-strong)] transition-colors duration-150 cursor-pointer ${
              isPomodoroOpen
                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                : isPomodoroRunning
                  ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                  : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)]'
            }`}
            title={
              isPomodoroOpen
                ? 'Hide Pomodoro window (timer continues running)'
                : 'Open Pomodoro Focus Timer'
            }
            aria-label="Toggle Pomodoro Focus Timer"
          >
            <span aria-hidden="true">🍅</span>
            <span>{pomodoroTimeStr || '25:00'}</span>
            {isPomodoroRunning && (
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-ping" />
            )}
          </button>

          {/* Power Nap Launcher (single consolidated control) */}
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onToggleNap?.();
            }}
            className={`px-2 py-1 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center gap-1 font-mono text-xs font-semibold transition-colors duration-150 cursor-pointer ${
              isNapOpen
                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)]'
            }`}
            title="Power Nap Countdown Alarm"
            aria-label="Open Power Nap Timer"
          >
            <Moon className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Nap</span>
          </button>

          {/* Appearance Quick Popover */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => handleMenuToggle('appearance')}
              className={`p-1.5 border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer ${
                activeMenu === 'appearance'
                  ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                  : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:border-[var(--kairo-border-strong)]'
              }`}
              title="Appearance & Density"
              aria-label="Appearance and Density Settings"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>

            {activeMenu === 'appearance' && (
              <div className="absolute right-0 top-full mt-1.5 w-64 bg-[var(--kairo-elevated)] border-2 border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50">
                <ThemeSelector
                  theme={theme}
                  onThemeChange={onThemeChange}
                  density={density}
                  onDensityChange={onDensityChange}
                />
              </div>
            )}
          </div>

          {/* Sound FX Toggle (desktop; also in View menu on mobile) */}
          <button
            type="button"
            onClick={() => {
              toggleSound();
            }}
            className={`hidden sm:inline-flex p-1.5 border rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer items-center gap-1 ${
              soundEnabled
                ? 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:border-[var(--kairo-border-strong)]'
                : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-bg)] text-[var(--kairo-muted)]'
            }`}
            title={soundEnabled ? 'Sound FX On (click to mute)' : 'Sound FX Muted (click to enable)'}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          {/* Browser Notifications Toggle (desktop; also in View menu on mobile) */}
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onRequestNotification?.();
            }}
            className={`hidden sm:inline-flex p-1.5 border rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer items-center gap-1 ${
              notificationPermission === 'granted'
                ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:border-[var(--kairo-border-strong)]'
            }`}
            title={
              notificationPermission === 'granted'
                ? 'Browser Notifications Active'
                : 'Enable Browser Notifications'
            }
            aria-label="Toggle Browser Notifications"
          >
            {notificationPermission === 'granted' ? (
              <Bell className="w-3.5 h-3.5" />
            ) : (
              <BellOff className="w-3.5 h-3.5" />
            )}
          </button>

          {/* User Account / Auth */}
          {sessionUser ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  onOpenAuth?.();
                }}
                className="px-2 py-1 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center gap-1.5 cursor-pointer text-[11px]"
                title={`Signed in as ${sessionUser.email}`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 border border-[var(--kairo-border-strong)] shrink-0" />
                <span className="max-w-[110px] sm:max-w-[140px] truncate font-semibold">
                  {sessionUser.email}
                </span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="p-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] cursor-pointer"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="px-2.5 py-1 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] hover:bg-[var(--kairo-fg)] hover:text-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] font-mono text-[11px] font-bold shadow-[1px_1px_0px_var(--kairo-border-strong)] transition-colors duration-150 cursor-pointer shrink-0"
              title="Sign in with Google via Supabase Authentication"
            >
              <span className="hidden sm:inline">Sign In</span>
              <span className="sm:hidden">Sign In</span>
            </button>
          )}

          {/* Live Date & Clock (shown when screen space permits) */}
          <div className="hidden lg:flex items-center gap-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] px-2.5 py-1 rounded-[var(--kairo-radius)] font-mono text-xs shrink-0">
            <span className="text-[var(--kairo-muted)] text-[11px]">{dateStr}</span>
            <span className="font-bold">{timeStr}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
