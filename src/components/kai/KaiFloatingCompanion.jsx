import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Send,
  Maximize2,
  X,
  Home,
  Pause,
  Play,
  Eye,
  EyeOff,
  Mic,
  Square,
  Sparkles,
  Focus,
  Check,
  FileText,
  SlidersHorizontal,
} from 'lucide-react';
import KaiCompanionSvg from './KaiCompanionSvg';
import { useVoiceRecorder } from '../../hooks/useVoiceRecorder';
import { sound } from '../../utils/audio';
import {
  DEFAULT_KAI_PREFERENCES,
  KAI_MOVEMENT_PERSONALITIES,
  clampKaiPosition,
  computeKaiHomePosition,
  computeKaiRenderedSize,
  getKaiPosStorageKey,
} from '../../utils/kaiPreferences';
import {
  KAI_GESTURE_TIMINGS,
  KAI_MOOD_PRIORITY_BUSY,
  computeDirectionalEyeOffset,
  computeDragBodyTiltDeg,
  getAutonomousMoodConfig,
  pickNextAutonomousMood,
  resolveEffectiveKaiExpression,
  subscribeKaiAchievements,
} from '../../utils/kaiBehavior';

function readAccountSavedPos(authUserId) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(getKaiPosStorageKey(authUserId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {}
  return null;
}

/**
 * Floating KAI-01 companion with pointer dragging, viewport clamping, safe autonomous
 * roaming on desktop, reduced-motion support, customizable appearance/behavior,
 * shared hover-bridge toolbar, and compact contextual chat synchronized with ChatDesk.
 */
export default function KaiFloatingCompanion({
  chatState,
  authUserId = 'anon',
  preferences = DEFAULT_KAI_PREFERENCES,
  isVisible = true,
  onHide,
  onOpenStudio,
  onExpandFullChat,
  isAnyModalOpen = false,
  isChatOpen = false,
  isPomodoroRunning = false,
}) {
  const prefs = preferences || DEFAULT_KAI_PREFERENCES;
  const personality =
    KAI_MOVEMENT_PERSONALITIES[prefs.movementPersonality] ||
    KAI_MOVEMENT_PERSONALITIES.balanced;

  const {
    mode,
    switchMode,
    learningProfile,
    kaiState,
    voiceState,
    setVoiceActivityState,
    transcribeVoiceBlob,
    updateVoiceTranscript,
    clearVoiceTranscript,
    confirmAndSendVoiceTranscript,
    activeDocument,
    messages = [],
    isLoading,
    sarvamStatus,
    sendMessage,
    confirmProposal,
    cancelProposal,
  } = chatState || {};

  const [isCompactOpen, setIsCompactOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocusInside, setIsFocusInside] = useState(false);
  const [isTouchMenuOpen, setIsTouchMenuOpen] = useState(false);
  const [roamingPaused, setRoamingPaused] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isResting, setIsResting] = useState(false);
  const [autonomousMood, setAutonomousMood] = useState('idle');
  const [activeReaction, setActiveReaction] = useState(null); // { type, major }
  const [dragTiltDeg, setDragTiltDeg] = useState(0);
  const [isSettling, setIsSettling] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [isUserTyping, setIsUserTyping] = useState(false);
  const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
  const [compactInput, setCompactInput] = useState('');
  const [viewportDims, setViewportDims] = useState(() =>
    typeof window === 'undefined'
      ? { width: 1280, height: 840 }
      : { width: window.innerWidth, height: window.innerHeight }
  );
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const widgetSize = computeKaiRenderedSize(prefs.sizePct, viewportDims.width);
  const effectiveRoaming = Boolean(prefs.roamingEnabled) && !roamingPaused && !reducedMotion;

  const [pos, setPos] = useState(() => {
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 840 : window.innerHeight;
    const size = computeKaiRenderedSize(prefs.sizePct, w);
    const saved = readAccountSavedPos(authUserId);
    const base =
      saved ||
      computeKaiHomePosition({
        homePosition: prefs.homePosition,
        widgetSize: size,
        viewportWidth: w,
        viewportHeight: h,
      });
    return clampKaiPosition(base, size, w, h);
  });
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const posRef = useRef(pos);
  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

  const dragStartRef = useRef(null);
  const usedPointerGestureRef = useRef(false);
  const hideToolbarTimerRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const tapTimerRef = useRef(null);
  const lastTapTsRef = useRef(0);
  const reactionTimerRef = useRef(null);
  const settleTimerRef = useRef(null);
  const glanceResetTimerRef = useRef(null);
  const isGlancingRef = useRef(false);
  const lastAutonomousMoodRef = useRef('idle');
  const lastActivityRef = useRef(Date.now());
  const messagesEndRef = useRef(null);
  const prevHomePosRef = useRef(prefs.homePosition);
  const prevAccountRef = useRef(authUserId);

  const voiceRecorder = useVoiceRecorder({
    onActivityChange: (s) => setVoiceActivityState?.(s),
    onRecordingComplete: ({ blob, mimeType }) => {
      transcribeVoiceBlob?.({ blob, mimeType });
    },
  });

  const scheduleToolbarHide = useCallback(() => {
    if (hideToolbarTimerRef.current) clearTimeout(hideToolbarTimerRef.current);
    hideToolbarTimerRef.current = setTimeout(() => {
      setIsHovered(false);
    }, 140);
  }, []);

  const cancelToolbarHide = useCallback(() => {
    if (hideToolbarTimerRef.current) {
      clearTimeout(hideToolbarTimerRef.current);
      hideToolbarTimerRef.current = null;
    }
    setIsHovered(true);
  }, []);

  const triggerReaction = useCallback((type, durationMs, major = false) => {
    if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
    setActiveReaction({ type, major });
    reactionTimerRef.current = setTimeout(() => {
      setActiveReaction(null);
      reactionTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (hideToolbarTimerRef.current) clearTimeout(hideToolbarTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      if (glanceResetTimerRef.current) clearTimeout(glanceResetTimerRef.current);
    };
  }, []);

  // Pause non-essential animation timers whenever browser tab is hidden
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleVisibility = () => {
      setIsTabHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Subscribe to deduplicated real application achievements (zero API calls)
  useEffect(() => {
    return subscribeKaiAchievements((detail) => {
      lastActivityRef.current = Date.now();
      setIsResting(false);
      if (detail.type === 'encouraging') {
        triggerReaction('encouraging', KAI_GESTURE_TIMINGS.encouragingMs, false);
        return;
      }
      const duration = detail.major
        ? KAI_GESTURE_TIMINGS.majorCelebrateMs
        : KAI_GESTURE_TIMINGS.minorCelebrateMs;
      triggerReaction('celebrate', duration, Boolean(detail.major));
    });
  }, [triggerReaction]);

  // Reload account-scoped saved position cleanly when account changes
  useEffect(() => {
    if (prevAccountRef.current === authUserId) return;
    prevAccountRef.current = authUserId;
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 840 : window.innerHeight;
    const size = computeKaiRenderedSize(prefs.sizePct, w);
    const saved = readAccountSavedPos(authUserId);
    const base =
      saved ||
      computeKaiHomePosition({
        homePosition: prefs.homePosition,
        widgetSize: size,
        viewportWidth: w,
        viewportHeight: h,
      });
    setPos(clampKaiPosition(base, size, w, h));
    setIsCompactOpen(false);
  }, [authUserId, prefs.homePosition, prefs.sizePct]);

  // Move to updated home position whenever user changes Default Home Position in KAI Studio
  useEffect(() => {
    if (prevHomePosRef.current === prefs.homePosition) return;
    prevHomePosRef.current = prefs.homePosition;
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 840 : window.innerHeight;
    const nextHome = computeKaiHomePosition({
      homePosition: prefs.homePosition,
      widgetSize,
      viewportWidth: w,
      viewportHeight: h,
    });
    const clamped = clampKaiPosition(nextHome, widgetSize, w, h);
    setPos(clamped);
    try {
      localStorage.setItem(getKaiPosStorageKey(authUserId), JSON.stringify(clamped));
    } catch {}
  }, [prefs.homePosition, widgetSize, authUserId]);

  // Clamp coordinates cleanly when widget size changes in KAI Studio
  useEffect(() => {
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 840 : window.innerHeight;
    setPos((prev) => clampKaiPosition(prev, widgetSize, w, h));
  }, [widgetSize]);

  // Track prefers-reduced-motion dynamically
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Clamp coordinates immediately on browser resize so KAI never lingers offscreen or stranded in left column
  const wasMobileRef = useRef(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  useEffect(() => {
    let timer = null;
    const handleResize = () => {
      setIsResizing(true);
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewportDims({ width: w, height: h });
      const nextSize = computeKaiRenderedSize(prefs.sizePct, w);
      const isNowMobile = w < 768;
      if (isNowMobile || wasMobileRef.current) {
        setPos(
          computeKaiHomePosition({
            homePosition: prefs.homePosition,
            widgetSize: nextSize,
            viewportWidth: w,
            viewportHeight: h,
          })
        );
      } else {
        setPos((prev) => clampKaiPosition(prev, nextSize, w, h));
      }
      wasMobileRef.current = isNowMobile;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setIsResizing(false), 120);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (timer) clearTimeout(timer);
    };
  }, [prefs.sizePct, prefs.homePosition]);

  // Pause roaming while user types in any input or textarea on the page
  useEffect(() => {
    const markActivity = () => {
      lastActivityRef.current = Date.now();
      setIsResting(false);
    };
    const handleFocusIn = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        setIsUserTyping(true);
      }
      markActivity();
    };
    const handleFocusOut = () => {
      setTimeout(() => {
        const activeTag = document.activeElement?.tagName;
        setIsUserTyping(activeTag === 'INPUT' || activeTag === 'TEXTAREA');
      }, 80);
    };

    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);
    window.addEventListener('pointerdown', markActivity, { passive: true });
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('pointerdown', markActivity);
    };
  }, []);

  // Local resting/sleeping check calibrated to selected movement personality (0 API calls)
  useEffect(() => {
    if (isTabHidden) return undefined;
    const iv = setInterval(() => {
      if (
        !isCompactOpen &&
        !isChatOpen &&
        !isHovered &&
        !isDragging &&
        !isLoading &&
        Date.now() - lastActivityRef.current > personality.restTimeoutMs
      ) {
        setIsResting(true);
      }
    }, 5000);
    return () => clearInterval(iv);
  }, [
    isTabHidden,
    isCompactOpen,
    isChatOpen,
    isHovered,
    isDragging,
    isLoading,
    personality.restTimeoutMs,
  ]);

  // Smooth local cursor-following eyes + temporary directional glance toward clicks/taps
  useEffect(() => {
    if (
      !isVisible ||
      isTabHidden ||
      reducedMotion ||
      !prefs.cursorFollowEyes ||
      isFocusMode ||
      isResting
    ) {
      setEyeOffset({ x: 0, y: 0 });
      return undefined;
    }

    let frame = 0;
    const handleMove = (e) => {
      if (frame || isDragging || isGlancingRef.current) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setEyeOffset(
          computeDirectionalEyeOffset(e.clientX, e.clientY, posRef.current, widgetSize, 1)
        );
      });
    };

    const handleGlobalTapGlance = (e) => {
      // Dismiss mobile long-press bar if tapping outside KAI without blocking normal clicks
      const targetEl = e.target;
      if (targetEl?.closest?.('[data-testid="kai-floating-companion"]')) return;
      setIsTouchMenuOpen(false);
      if (isDragging) return;
      isGlancingRef.current = true;
      setEyeOffset(
        computeDirectionalEyeOffset(e.clientX, e.clientY, posRef.current, widgetSize, 1.15)
      );
      if (glanceResetTimerRef.current) clearTimeout(glanceResetTimerRef.current);
      glanceResetTimerRef.current = setTimeout(() => {
        isGlancingRef.current = false;
        setEyeOffset({ x: 0, y: 0 });
      }, KAI_GESTURE_TIMINGS.glanceHoldMs);
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerdown', handleGlobalTapGlance, { passive: true, capture: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerdown', handleGlobalTapGlance, { capture: true });
    };
  }, [
    isVisible,
    isTabHidden,
    reducedMotion,
    prefs.cursorFollowEyes,
    isFocusMode,
    isResting,
    isDragging,
    widgetSize,
  ]);

  const isChatBusy = KAI_MOOD_PRIORITY_BUSY.has(String(kaiState || 'idle').toLowerCase());

  // Bounded, non-repetitive autonomous mood engine (yields immediately to any real app state)
  useEffect(() => {
    if (
      !isVisible ||
      isTabHidden ||
      reducedMotion ||
      isChatBusy ||
      isCompactOpen ||
      isChatOpen ||
      isDragging ||
      isHovered ||
      isAnyModalOpen ||
      isFocusMode ||
      isPomodoroRunning ||
      isResting ||
      Boolean(activeReaction)
    ) {
      setAutonomousMood('idle');
      return undefined;
    }

    const cfg = getAutonomousMoodConfig(prefs.movementPersonality);
    let cancelled = false;
    let mainTimer = null;
    let resetTimer = null;

    const scheduleNext = () => {
      const delay =
        cfg.minIntervalMs +
        Math.round(Math.random() * Math.max(500, cfg.maxIntervalMs - cfg.minIntervalMs));
      mainTimer = setTimeout(() => {
        if (cancelled) return;
        const picked = pickNextAutonomousMood({
          personalityId: prefs.movementPersonality,
          lastMood: lastAutonomousMoodRef.current,
        });
        lastAutonomousMoodRef.current = picked.mood;
        setAutonomousMood(picked.mood);
        resetTimer = setTimeout(() => {
          if (!cancelled) {
            setAutonomousMood('idle');
            scheduleNext();
          }
        }, picked.durationMs);
      }, delay);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (mainTimer) clearTimeout(mainTimer);
      if (resetTimer) clearTimeout(resetTimer);
    };
  }, [
    isVisible,
    isTabHidden,
    reducedMotion,
    prefs.movementPersonality,
    isChatBusy,
    isCompactOpen,
    isChatOpen,
    isDragging,
    isHovered,
    isAnyModalOpen,
    isFocusMode,
    isPomodoroRunning,
    isResting,
    activeReaction,
  ]);

  // Autonomous roaming between safe margin anchors (desktop full, mobile conservative, 0 AI calls)
  useEffect(() => {
    if (
      !isVisible ||
      isTabHidden ||
      !effectiveRoaming ||
      isChatBusy ||
      isCompactOpen ||
      isChatOpen ||
      isDragging ||
      isHovered ||
      isUserTyping ||
      isAnyModalOpen ||
      isFocusMode ||
      isPomodoroRunning
    ) {
      return undefined;
    }

    let timer = null;
    let cancelled = false;
    const scheduleRoam = () => {
      const jitter = Math.round(personality.roamIntervalMs * (0.75 + Math.random() * 0.5));
      timer = setTimeout(() => {
        if (cancelled || typeof window === 'undefined') return;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        if (vw < 768) {
          // Conservative mobile roaming: relaxed never roams; bottom corners only with minimal distraction
          if (prefs.movementPersonality !== 'relaxed') {
            const leftCorner = computeKaiHomePosition({
              homePosition: 'bottom-left',
              widgetSize,
              viewportWidth: vw,
              viewportHeight: vh,
            });
            const rightCorner = computeKaiHomePosition({
              homePosition: 'bottom-right',
              widgetSize,
              viewportWidth: vw,
              viewportHeight: vh,
            });
            const curr = posRef.current;
            const target =
              Math.abs(curr.x - rightCorner.x) < Math.abs(curr.x - leftCorner.x)
                ? leftCorner
                : rightCorner;
            setPos(clampKaiPosition(target, widgetSize, vw, vh));
          }
          scheduleRoam();
          return;
        }

        const safeAnchors = [
          { x: vw - widgetSize - 24, y: vh - widgetSize - 24 },
          { x: vw - widgetSize - 24, y: Math.round(vh * 0.56) },
          { x: 20, y: vh - widgetSize - 24 },
          { x: vw - widgetSize - 28, y: 110 },
        ];
        const curr = posRef.current;
        const candidates = safeAnchors.filter(
          (a) => Math.hypot(a.x - curr.x, a.y - curr.y) > 40
        );
        if (candidates.length > 0) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          setPos(clampKaiPosition(pick, widgetSize, vw, vh));
        }
        scheduleRoam();
      }, jitter);
    };

    scheduleRoam();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    isVisible,
    isTabHidden,
    effectiveRoaming,
    prefs.movementPersonality,
    isChatBusy,
    isCompactOpen,
    isChatOpen,
    isDragging,
    isHovered,
    isUserTyping,
    isAnyModalOpen,
    isFocusMode,
    isPomodoroRunning,
    widgetSize,
    personality.roamIntervalMs,
  ]);

  useEffect(() => {
    if (isCompactOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isCompactOpen, isLoading]);

  // Close compact panel cleanly if full ChatDesk / modal opens
  useEffect(() => {
    if (isAnyModalOpen && isCompactOpen) {
      setIsCompactOpen(false);
    }
  }, [isAnyModalOpen, isCompactOpen]);

  const handleResetHome = useCallback(() => {
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 840 : window.innerHeight;
    const home = computeKaiHomePosition({
      homePosition: prefs.homePosition,
      widgetSize,
      viewportWidth: w,
      viewportHeight: h,
    });
    setPos(home);
    try {
      localStorage.setItem(getKaiPosStorageKey(authUserId), JSON.stringify(home));
    } catch {}
    sound.playClick?.();
  }, [prefs.homePosition, widgetSize, authUserId]);

  if (!isVisible) return null;

  // Derived real-event expression priority (0 API calls)
  const effectiveExpression = resolveEffectiveKaiExpression({
    chatKaiState: kaiState,
    isFocusMode,
    isPomodoroRunning,
    activeReaction,
    isDragging,
    isHovered,
    isCompactOpen,
    isChatOpen,
    isResting,
    autonomousMood,
  });

  const handlePointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    lastActivityRef.current = Date.now();
    setIsResting(false);
    usedPointerGestureRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);

    const dragObj = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      lastX: e.clientX,
      startX: pos.x,
      startY: pos.y,
      moved: false,
      longPressFired: false,
    };
    dragStartRef.current = dragObj;

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      if (dragStartRef.current === dragObj && !dragObj.moved) {
        dragObj.longPressFired = true;
        setIsTouchMenuOpen(true);
        setIsHovered(true);
        sound.playClick?.();
      }
    }, KAI_GESTURE_TIMINGS.longPressMs);
  };

  const handlePointerMove = (e) => {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.clientX;
    const dy = e.clientY - drag.clientY;
    const stepX = e.clientX - drag.lastX;
    drag.lastX = e.clientX;

    if (!drag.moved && Math.hypot(dx, dy) >= KAI_GESTURE_TIMINGS.dragDistancePx) {
      drag.moved = true;
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      setIsTouchMenuOpen(false);
      setIsDragging(true);
      setRoamingPaused(true); // respect manual user repositioning
    }
    if (drag.moved) {
      const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
      const h = typeof window === 'undefined' ? 840 : window.innerHeight;
      setPos(clampKaiPosition({ x: drag.startX + dx, y: drag.startY + dy }, widgetSize, w, h));
      setDragTiltDeg(computeDragBodyTiltDeg(stepX));
      if (prefs.cursorFollowEyes && !reducedMotion) {
        setEyeOffset(
          computeDirectionalEyeOffset(e.clientX, e.clientY, posRef.current, widgetSize, 1.15)
        );
      }
    }
  };

  const finishDragSettling = () => {
    setDragTiltDeg(0);
    setEyeOffset({ x: 0, y: 0 });
    if (!reducedMotion) {
      setIsSettling(true);
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(() => {
        setIsSettling(false);
      }, KAI_GESTURE_TIMINGS.settleMs);
    }
  };

  const handlePointerUp = (e) => {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStartRef.current = null;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (drag.moved) {
      setIsDragging(false);
      finishDragSettling();
      try {
        localStorage.setItem(getKaiPosStorageKey(authUserId), JSON.stringify(posRef.current));
      } catch {}
      setTimeout(() => {
        usedPointerGestureRef.current = false;
      }, 80);
      return;
    }

    if (drag.longPressFired) {
      setTimeout(() => {
        usedPointerGestureRef.current = false;
      }, 80);
      return;
    }

    // Distinguish single tap (happy bounce + chat toggle) vs double tap (playful wiggle only)
    const now = Date.now();
    if (tapTimerRef.current && now - lastTapTsRef.current <= KAI_GESTURE_TIMINGS.doubleTapMs) {
      clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
      lastTapTsRef.current = 0;
      sound.playClick?.();
      triggerReaction('playful', KAI_GESTURE_TIMINGS.playfulWiggleMs, false);
    } else {
      lastTapTsRef.current = now;
      tapTimerRef.current = setTimeout(() => {
        tapTimerRef.current = null;
        lastActivityRef.current = Date.now();
        setIsResting(false);
        sound.playClick?.();
        triggerReaction('happy', KAI_GESTURE_TIMINGS.tapBounceMs, false);
        setIsCompactOpen((prev) => !prev);
      }, KAI_GESTURE_TIMINGS.doubleTapMs);
    }

    setTimeout(() => {
      usedPointerGestureRef.current = false;
    }, 80);
  };

  const handlePointerCancel = (e) => {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStartRef.current = null;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setIsDragging(false);
    finishDragSettling();
    usedPointerGestureRef.current = false;
  };

  const handleTriggerClick = () => {
    // Pointer taps are already discriminated by handlePointerUp; keep fallback for programmatic .click()
    if (usedPointerGestureRef.current) return;
    lastActivityRef.current = Date.now();
    setIsResting(false);
    sound.playClick?.();
    triggerReaction('happy', KAI_GESTURE_TIMINGS.tapBounceMs, false);
    setIsCompactOpen((prev) => !prev);
  };

  const handleKeyDown = (e) => {
    const step = 24;
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 840 : window.innerHeight;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setRoamingPaused(true);
      setPos((p) => clampKaiPosition({ x: p.x - step, y: p.y }, widgetSize, w, h));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setRoamingPaused(true);
      setPos((p) => clampKaiPosition({ x: p.x + step, y: p.y }, widgetSize, w, h));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setRoamingPaused(true);
      setPos((p) => clampKaiPosition({ x: p.x, y: p.y - step }, widgetSize, w, h));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setRoamingPaused(true);
      setPos((p) => clampKaiPosition({ x: p.x, y: p.y + step }, widgetSize, w, h));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      sound.playClick?.();
      setIsCompactOpen((prev) => !prev);
    } else if (e.key === 'Escape' && isCompactOpen) {
      setIsCompactOpen(false);
    }
  };

  const handleCompactSubmit = (e) => {
    e.preventDefault();
    if (!compactInput.trim() || isLoading) return;
    const text = compactInput;
    setCompactInput('');
    sound.playClick?.();
    sendMessage?.(text);
  };

  const recentMessages = (messages || []).slice(-10);
  const modeLabel =
    mode === 'coach'
      ? `${sarvamStatus?.model || 'sarvam-105b'} · ${(sarvamStatus?.mode || 'mock').toUpperCase()}`
      : 'KAIRO AI';

  // Position desktop popover safely above/left of KAI within viewport
  const desktopPanelWidth = 340;
  const desktopPanelHeight = 420;
  const panelLeft =
    typeof window !== 'undefined'
      ? Math.max(
          12,
          Math.min(
            window.innerWidth - desktopPanelWidth - 12,
            pos.x > window.innerWidth / 2 ? pos.x - desktopPanelWidth + widgetSize : pos.x
          )
        )
      : 16;
  const panelTop =
    typeof window !== 'undefined'
      ? Math.max(
          56,
          Math.min(
            window.innerHeight - desktopPanelHeight - 16,
            pos.y > desktopPanelHeight + 20 ? pos.y - desktopPanelHeight - 8 : pos.y + widgetSize + 8
          )
        )
      : 80;

  const toolbarVisible = (isHovered || isFocusInside || isTouchMenuOpen) && !isDragging && !isCompactOpen;
  const toolbarBelow = pos.y < 126;
  const toolbarAlignClass =
    pos.x < 96
      ? 'left-0'
      : typeof window !== 'undefined' && pos.x > window.innerWidth - 180
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  const toolbarSurfaceClass =
    prefs.toolbarStyle === 'solid'
      ? 'bg-[var(--kairo-surface)] border-[var(--kairo-border-strong)] shadow-[var(--kairo-shadow-sm)]'
      : prefs.toolbarStyle === 'subtle'
        ? 'bg-[var(--kairo-surface)]/70 backdrop-blur-sm border-[var(--kairo-border-subtle)] shadow-sm'
        : 'bg-[var(--kairo-elevated)]/85 backdrop-blur-md border-[var(--kairo-border-strong)] shadow-[var(--kairo-shadow-sm)]';

  return (
    <>
      {/* Shared interaction container wrapping KAI & hover-bridge toolbar (z-30 behind modals z-50) */}
      <div
        data-testid="kai-floating-companion"
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          width: `${widgetSize}px`,
          height: `${widgetSize}px`,
          transition:
            isDragging || isResizing || reducedMotion
              ? 'none'
              : `transform ${personality.transitionDurationSec}s cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
        onMouseEnter={cancelToolbarHide}
        onMouseLeave={() => {
          setIsFocusInside(false);
          scheduleToolbarHide();
        }}
        onFocusCapture={(e) => {
          if (e.target?.matches?.(':focus-visible')) {
            setIsFocusInside(true);
          }
        }}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            setIsFocusInside(false);
          }
        }}
        className={`fixed top-0 left-0 z-30 select-none touch-none ${
          isAnyModalOpen ? 'opacity-25 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Seamless hover-bridge + theme-aware frosted-glass action toolbar */}
        {toolbarVisible && (
          <div
            data-testid="kai-hover-toolbar"
            className={`${isTouchMenuOpen ? 'flex' : 'hidden md:flex'} absolute ${toolbarAlignClass} ${
              toolbarBelow ? 'top-full pt-1.5' : 'bottom-full pb-1.5'
            } z-40`}
          >
            <div
              className={`flex items-center gap-1 border rounded-[var(--kairo-radius)] px-1.5 py-1 whitespace-nowrap font-mono text-[10px] text-[var(--kairo-fg)] transition-opacity duration-150 ${toolbarSurfaceClass}`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsFocusMode((v) => !v);
                  sound.playClick?.();
                }}
                title={isFocusMode ? 'Exit Focus Mode' : 'Focus Mode'}
                aria-label={isFocusMode ? 'Exit Focus Mode' : 'Focus Mode'}
                className={`p-1 min-h-[26px] min-w-[26px] flex items-center justify-center rounded-[2px] cursor-pointer transition-colors ${
                  isFocusMode ? 'text-[#F3701E]' : 'hover:text-[#F3701E] hover:bg-[var(--kairo-surface)]/60'
                }`}
              >
                <Focus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRoamingPaused((r) => !r);
                  sound.playClick?.();
                }}
                title={effectiveRoaming ? 'Pause Roaming' : 'Resume Roaming'}
                aria-label={effectiveRoaming ? 'Pause Roaming' : 'Resume Roaming'}
                className="p-1 min-h-[26px] min-w-[26px] flex items-center justify-center rounded-[2px] hover:text-[#F3701E] hover:bg-[var(--kairo-surface)]/60 cursor-pointer transition-colors"
              >
                {effectiveRoaming ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleResetHome();
                }}
                title="Return Home"
                aria-label="Return Home"
                className="p-1 min-h-[26px] min-w-[26px] flex items-center justify-center rounded-[2px] hover:text-[#F3701E] hover:bg-[var(--kairo-surface)]/60 cursor-pointer transition-colors"
              >
                <Home className="w-3.5 h-3.5" />
              </button>
              {onOpenStudio && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    sound.playClick?.();
                    setIsCompactOpen(false);
                    onOpenStudio();
                  }}
                  title="Customize KAI Studio"
                  aria-label="Customize KAI Studio"
                  className="p-1 min-h-[26px] min-w-[26px] flex items-center justify-center rounded-[2px] hover:text-[#F3701E] hover:bg-[var(--kairo-surface)]/60 cursor-pointer transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCompactOpen(false);
                  onHide?.();
                }}
                title="Hide KAI (reopen in View menu)"
                aria-label="Hide KAI"
                className="p-1 min-h-[26px] min-w-[26px] flex items-center justify-center rounded-[2px] hover:text-[#F97066] hover:bg-[var(--kairo-surface)]/60 cursor-pointer transition-colors"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div
          role="button"
          tabIndex={0}
          aria-label={`KAI Learning Companion (${effectiveExpression}). Tap to open quick chat, double-tap for playful reaction, long-press for controls, or drag to move.`}
          aria-expanded={isCompactOpen}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onClick={handleTriggerClick}
          onKeyDown={handleKeyDown}
          style={{ width: `${widgetSize}px`, height: `${widgetSize}px` }}
          className={`flex items-center justify-center cursor-grab active:cursor-grabbing focus:outline-none rounded-full transition-transform ${
            isCompactOpen ? 'scale-105' : ''
          }`}
        >
          <KaiCompanionSvg
            expression={effectiveExpression}
            eyeOffset={eyeOffset}
            size={widgetSize}
            preferences={prefs}
            dragTiltDeg={dragTiltDeg}
            isSettling={isSettling}
            majorMilestone={Boolean(activeReaction?.major)}
            reducedMotion={reducedMotion}
          />
        </div>
      </div>

      {/* Compact Contextual Chat Panel (Desktop Floating Popover / Mobile Bottom Sheet) */}
      {isCompactOpen && !isAnyModalOpen && (
        <div
          data-testid="kai-compact-chat"
          role="dialog"
          aria-label="KAI Compact Learning Companion"
          style={
            typeof window !== 'undefined' && window.innerWidth >= 768
              ? {
                  left: `${panelLeft}px`,
                  top: `${panelTop}px`,
                  width: `${desktopPanelWidth}px`,
                  height: `${desktopPanelHeight}px`,
                }
              : undefined
          }
          className="fixed z-40 inset-x-0 bottom-0 h-[72dvh] md:inset-auto flex flex-col font-mono bg-[#1B1B1B] text-[#F7F0E8] border-t-2 md:border-2 border-[#1B1B1B] shadow-[6px_6px_0px_#0D0D0D] rounded-t-[4px] md:rounded-[3px] overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#4B607F] text-white px-3 py-2 border-b border-[#1B1B1B] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <KaiCompanionSvg
                expression={effectiveExpression}
                size={28}
                preferences={prefs}
                reducedMotion={reducedMotion}
              />
              <div className="min-w-0">
                <div className="font-pixel text-[11px] font-bold truncate">KAI // QUICK COACH</div>
                <div className="text-[9px] text-[#E8D8C9] truncate">{modeLabel}</div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  sound.playClick?.();
                  switchMode?.(mode === 'coach' ? 'general' : 'coach');
                }}
                className="min-h-[32px] md:min-h-0 px-1.5 py-0.5 border border-white/40 bg-[#1B1B1B]/40 hover:bg-[#1B1B1B] rounded-[2px] text-[9px] cursor-pointer flex items-center gap-1"
                title="Switch Coach vs KAIRO AI"
              >
                <Sparkles className="w-2.5 h-2.5 text-[#F3701E]" />
                <span>{mode === 'coach' ? 'COACH' : 'AI'}</span>
              </button>
              {onOpenStudio && (
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick?.();
                    setIsCompactOpen(false);
                    onOpenStudio();
                  }}
                  title="Customize KAI Studio"
                  aria-label="Open KAI Studio"
                  className="min-h-[32px] min-w-[32px] md:min-h-0 md:min-w-0 p-1.5 md:p-1 flex items-center justify-center border border-white/40 bg-[#1B1B1B]/40 hover:bg-[#F3701E] hover:text-[#1B1B1B] rounded-[2px] cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  sound.playClick?.();
                  setIsCompactOpen(false);
                  onExpandFullChat?.();
                }}
                title="Open full ChatDesk terminal"
                aria-label="Expand to full ChatDesk"
                className="p-1 border border-white/40 bg-[#1B1B1B]/40 hover:bg-[#F3701E] hover:text-[#1B1B1B] rounded-[2px] cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setIsCompactOpen(false)}
                aria-label="Close KAI compact chat"
                className="p-1 border border-white/40 bg-[#1B1B1B]/40 hover:bg-[#F97066] hover:text-[#1B1B1B] rounded-[2px] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Context & Document Status Pill */}
          {(activeDocument || learningProfile?.subject) && (
            <div className="bg-[#22252B] border-b border-[#3A3A3A] px-2.5 py-1 flex items-center justify-between gap-2 text-[10px] text-[#C7B8AA]">
              <span className="truncate">
                Skill: <strong className="text-[#F7F0E8]">{learningProfile?.subject || 'General'}</strong>
              </span>
              {activeDocument && (
                <span className="inline-flex items-center gap-1 text-[#F3701E] truncate max-w-[160px]">
                  <FileText className="w-3 h-3 shrink-0" />
                  <span className="truncate">{activeDocument.filename}</span>
                </span>
              )}
            </div>
          )}

          {/* Shared Message Thread */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs">
            {recentMessages.map((m) => (
              <div
                key={m.id}
                className={`p-2 rounded-[3px] border ${
                  m.role === 'user'
                    ? 'ml-6 bg-[#4B607F] border-[#1B1B1B] text-white'
                    : m.role === 'error'
                      ? 'bg-[#282828] border-[#F97066] text-[#F97066]'
                      : 'mr-3 bg-[#282828] border-[#3A3A3A] text-[#F7F0E8]'
                }`}
              >
                <div className="text-[9px] opacity-70 mb-0.5 flex justify-between">
                  <span>{m.role === 'user' ? 'YOU' : m.role === 'system' ? 'SYS' : 'KAI'}</span>
                  <span>{m.time}</span>
                </div>
                <div className="font-sans text-[12px] whitespace-pre-wrap break-words leading-snug">
                  {m.text}
                </div>

                {/* Inline compact indicators for Quiz / Learning Plan / Action Confirmations */}
                {m.quiz && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompactOpen(false);
                      onExpandFullChat?.();
                    }}
                    className="mt-1.5 px-2 py-1 bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[10px] cursor-pointer"
                  >
                    Open Interactive Quiz in Terminal ↗
                  </button>
                )}

                {m.learningPlanPreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompactOpen(false);
                      onExpandFullChat?.();
                    }}
                    className="mt-1.5 px-2 py-1 bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[10px] cursor-pointer"
                  >
                    Review Editable Learning Plan ↗
                  </button>
                )}

                {Array.isArray(m.proposals) &&
                  m.proposals.map((p) => (
                    <div
                      key={p.actionId}
                      className="mt-1.5 p-1.5 border border-[#F3701E]/70 bg-[#1B1B1B] rounded-[2px] text-[10px] space-y-1"
                    >
                      <div className="font-semibold text-[#F7F0E8] truncate">{p.title}</div>
                      <div className="flex items-center justify-between gap-2 text-[#C7B8AA]">
                        <span>{p.date || 'Date unspecified'}</span>
                        {p.status === 'pending' && p.date ? (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => confirmProposal?.(p, {})}
                              className="px-1.5 py-0.5 bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Check className="w-2.5 h-2.5" /> Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => cancelProposal?.(p.actionId)}
                              className="px-1.5 py-0.5 border border-[#3A3A3A] text-[#C7B8AA] rounded-[2px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <span className="uppercase text-[9px] font-bold text-[#F3701E]">
                            {p.status}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            ))}
            {isLoading && (
              <div className="text-[10px] text-[#C7B8AA] flex items-center gap-1.5 px-1">
                <span className="w-2 h-2 rounded-full bg-[#F3701E] animate-ping" />
                <span>KAI is thinking…</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Shared Voice Review Mini-Bar */}
          {(voiceRecorder.isRecording || voiceState?.status === 'review') && (
            <div className="border-t border-[#3A3A3A] bg-[#22252B] px-2.5 py-1.5 space-y-1 text-[10px]">
              {voiceRecorder.isRecording ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#F3701E] font-bold">
                    MIC ACTIVE · {voiceRecorder.elapsedSec}s
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => voiceRecorder.cancelRecording()}
                      className="px-1.5 py-0.5 border border-[#3A3A3A] rounded-[2px] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => voiceRecorder.stopRecording()}
                      className="px-2 py-0.5 bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] cursor-pointer"
                    >
                      Stop
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <textarea
                    rows={2}
                    value={voiceState?.transcript || ''}
                    onChange={(e) => updateVoiceTranscript?.(e.target.value)}
                    className="w-full p-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[11px] font-sans text-white outline-none"
                  />
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => clearVoiceTranscript?.()}
                      className="px-1.5 py-0.5 border border-[#3A3A3A] rounded-[2px] cursor-pointer"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      onClick={() => confirmAndSendVoiceTranscript?.(voiceState?.transcript)}
                      className="px-2 py-0.5 bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] cursor-pointer"
                    >
                      Send
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Compact Composer */}
          <form
            onSubmit={handleCompactSubmit}
            className="border-t border-[#3A3A3A] bg-[#F7F0E8] text-[#1B1B1B] p-2 flex items-center gap-1.5"
          >
            {mode === 'coach' && (
              <button
                type="button"
                onClick={() => {
                  if (voiceRecorder.isRecording) voiceRecorder.stopRecording();
                  else {
                    clearVoiceTranscript?.();
                    voiceRecorder.startRecording();
                  }
                }}
                aria-label="Voice Question"
                className={`min-h-[36px] h-9 px-2 border border-[#1B1B1B] rounded-[2px] cursor-pointer ${
                  voiceRecorder.isRecording ? 'bg-[#F3701E]' : 'bg-[#FFF9F2]'
                }`}
              >
                {voiceRecorder.isRecording ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            <input
              type="text"
              value={compactInput}
              onChange={(e) => setCompactInput(e.target.value)}
              disabled={isLoading}
              placeholder="Ask KAI quickly…"
              aria-label="Quick message to KAI"
              className="flex-1 min-h-[36px] h-9 px-2.5 bg-[#FFF9F2] border border-[#C7B8AA] focus:border-[#1B1B1B] rounded-[2px] font-sans text-xs outline-none"
            />
            <button
              type="submit"
              disabled={!compactInput.trim() || isLoading}
              aria-label="Send quick message"
              className="min-h-[36px] h-9 px-2.5 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] disabled:opacity-40 rounded-[2px] cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
