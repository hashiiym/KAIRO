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
} from 'lucide-react';
import KaiCompanionSvg from './KaiCompanionSvg';
import { useVoiceRecorder } from '../../hooks/useVoiceRecorder';
import { sound } from '../../utils/audio';

const POS_STORAGE_KEY = 'kairo_kai_pos_v1';
const WIDGET_SIZE = 74;

function readSavedPos() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {}
  return null;
}

function getDefaultBottomRightPos() {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  const isMobile = window.innerWidth < 768;
  return {
    x: Math.max(12, window.innerWidth - WIDGET_SIZE - (isMobile ? 12 : 24)),
    y: Math.max(68, window.innerHeight - WIDGET_SIZE - (isMobile ? 14 : 24)),
  };
}

function clampToViewport(pos) {
  if (typeof window === 'undefined') return pos;
  const maxX = Math.max(12, window.innerWidth - WIDGET_SIZE - 12);
  const maxY = Math.max(64, window.innerHeight - WIDGET_SIZE - 14);
  return {
    x: Math.max(12, Math.min(maxX, Math.round(pos.x))),
    y: Math.max(64, Math.min(maxY, Math.round(pos.y))),
  };
}

/**
 * Floating KAI-01 companion with pointer dragging, viewport clamping, safe autonomous
 * roaming on desktop, reduced-motion support, and a shared compact contextual chat
 * synchronized seamlessly with ChatDesk.
 */
export default function KaiFloatingCompanion({
  chatState,
  isVisible = true,
  onHide,
  onExpandFullChat,
  isAnyModalOpen = false,
  isPomodoroRunning = false,
}) {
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
  const [isRoaming, setIsRoaming] = useState(true);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isResting, setIsResting] = useState(false);
  const [isUserTyping, setIsUserTyping] = useState(false);
  const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
  const [compactInput, setCompactInput] = useState('');
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const [pos, setPos] = useState(() => clampToViewport(readSavedPos() || getDefaultBottomRightPos()));
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const posRef = useRef(pos);
  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

  const dragStartRef = useRef(null);
  const suppressNextClickRef = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const messagesEndRef = useRef(null);

  const voiceRecorder = useVoiceRecorder({
    onActivityChange: (s) => setVoiceActivityState?.(s),
    onRecordingComplete: ({ blob, mimeType }) => {
      transcribeVoiceBlob?.({ blob, mimeType });
    },
  });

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
      const isNowMobile = window.innerWidth < 768;
      if (isNowMobile || wasMobileRef.current) {
        setPos(getDefaultBottomRightPos());
      } else {
        setPos((prev) => clampToViewport(prev));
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
  }, []);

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

  // Local resting/sleeping check after ~45s inactivity (zero API calls)
  useEffect(() => {
    const iv = setInterval(() => {
      if (
        !isCompactOpen &&
        !isHovered &&
        !isDragging &&
        !isLoading &&
        Date.now() - lastActivityRef.current > 45_000
      ) {
        setIsResting(true);
      }
    }, 5000);
    return () => clearInterval(iv);
  }, [isCompactOpen, isHovered, isDragging, isLoading]);

  // Smooth local cursor-following eyes (throttled for performance)
  useEffect(() => {
    if (!isVisible || reducedMotion || isFocusMode || isResting) return;
    let frame = 0;
    const handleMove = (e) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const cx = posRef.current.x + WIDGET_SIZE / 2;
        const cy = posRef.current.y + WIDGET_SIZE / 2;
        const dx = (e.clientX - cx) / 140;
        const dy = (e.clientY - cy) / 140;
        setEyeOffset({
          x: Math.max(-3.6, Math.min(3.6, dx * 3.2)),
          y: Math.max(-2.6, Math.min(2.6, dy * 2.4)),
        });
      });
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', handleMove);
    };
  }, [isVisible, reducedMotion, isFocusMode, isResting]);

  // Autonomous desktop roaming between safe viewport margin anchors (avoids center modals/forms)
  useEffect(() => {
    if (
      !isVisible ||
      !isRoaming ||
      isCompactOpen ||
      isDragging ||
      isHovered ||
      isUserTyping ||
      isAnyModalOpen ||
      isFocusMode ||
      isPomodoroRunning ||
      reducedMotion
    ) {
      return;
    }

    const timer = setInterval(() => {
      if (typeof window === 'undefined' || window.innerWidth < 768) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const safeAnchors = [
        { x: vw - WIDGET_SIZE - 24, y: vh - WIDGET_SIZE - 24 }, // Bottom-right home
        { x: vw - WIDGET_SIZE - 24, y: Math.round(vh * 0.56) }, // Right margin mid
        { x: 20, y: vh - WIDGET_SIZE - 24 }, // Bottom-left safe edge
        { x: vw - WIDGET_SIZE - 28, y: 110 }, // Top-right below header
      ];
      const curr = posRef.current;
      const candidates = safeAnchors.filter(
        (a) => Math.hypot(a.x - curr.x, a.y - curr.y) > 40
      );
      if (candidates.length === 0) return;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      setPos(clampToViewport(pick));
    }, 9500);

    return () => clearInterval(timer);
  }, [
    isVisible,
    isRoaming,
    isCompactOpen,
    isDragging,
    isHovered,
    isUserTyping,
    isAnyModalOpen,
    isFocusMode,
    isPomodoroRunning,
    reducedMotion,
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
    const home = getDefaultBottomRightPos();
    setPos(home);
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(home));
    } catch {}
    sound.playClick?.();
  }, []);

  if (!isVisible) return null;

  // Derived real-event expression priority (0 API calls)
  const effectiveExpression =
    kaiState && kaiState !== 'idle'
      ? kaiState
      : isFocusMode || isPomodoroRunning
        ? 'focus'
        : isHovered && !isCompactOpen
          ? 'curious'
          : isResting
            ? 'sleeping'
            : 'idle';

  const handlePointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    lastActivityRef.current = Date.now();
    setIsResting(false);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStartRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      startX: pos.x,
      startY: pos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e) => {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.clientX;
    const dy = e.clientY - drag.clientY;
    if (!drag.moved && Math.hypot(dx, dy) >= 6) {
      drag.moved = true;
      setIsDragging(true);
      setIsRoaming(false); // respect manual user repositioning
    }
    if (drag.moved) {
      setPos(clampToViewport({ x: drag.startX + dx, y: drag.startY + dy }));
    }
  };

  const handlePointerUp = (e) => {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStartRef.current = null;
    if (drag.moved) {
      suppressNextClickRef.current = true;
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 100);
      setIsDragging(false);
      try {
        localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(posRef.current));
      } catch {}
    }
  };

  const handleTriggerClick = () => {
    if (suppressNextClickRef.current) return;
    lastActivityRef.current = Date.now();
    setIsResting(false);
    sound.playClick?.();
    setIsCompactOpen((prev) => !prev);
  };

  const handleKeyDown = (e) => {
    const step = 24;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setIsRoaming(false);
      setPos((p) => clampToViewport({ x: p.x - step, y: p.y }));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setIsRoaming(false);
      setPos((p) => clampToViewport({ x: p.x + step, y: p.y }));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIsRoaming(false);
      setPos((p) => clampToViewport({ x: p.x, y: p.y - step }));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIsRoaming(false);
      setPos((p) => clampToViewport({ x: p.x, y: p.y + step }));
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
            pos.x > window.innerWidth / 2 ? pos.x - desktopPanelWidth + WIDGET_SIZE : pos.x
          )
        )
      : 16;
  const panelTop =
    typeof window !== 'undefined'
      ? Math.max(
          56,
          Math.min(
            window.innerHeight - desktopPanelHeight - 16,
            pos.y > desktopPanelHeight + 20 ? pos.y - desktopPanelHeight - 8 : pos.y + WIDGET_SIZE + 8
          )
        )
      : 80;

  return (
    <>
      {/* Floating KAI-01 Mascot Trigger (z-30 yields behind modals z-50) */}
      <div
        data-testid="kai-floating-companion"
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          transition:
            isDragging || isResizing || reducedMotion
              ? 'none'
              : 'transform 1.8s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`fixed top-0 left-0 z-30 select-none touch-none ${
          isAnyModalOpen ? 'opacity-25 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Subtle micro action pill on hover */}
        {(isHovered || isCompactOpen) && !isDragging && (
          <div className="hidden md:flex items-center gap-1 absolute -top-7 left-1/2 -translate-x-1/2 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] px-1.5 py-0.5 shadow-[2px_2px_0px_#0D0D0D] whitespace-nowrap text-[9px] font-mono text-[#F7F0E8]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsFocusMode((v) => !v);
                sound.playClick?.();
              }}
              title={isFocusMode ? 'Exit Focus Mode' : 'Focus Mode'}
              className={`p-0.5 rounded-[2px] cursor-pointer ${
                isFocusMode ? 'text-[#F3701E]' : 'hover:text-[#F3701E]'
              }`}
            >
              <Focus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsRoaming((r) => !r);
                sound.playClick?.();
              }}
              title={isRoaming ? 'Pause Roaming' : 'Resume Roaming'}
              className="p-0.5 hover:text-[#F3701E] cursor-pointer"
            >
              {isRoaming ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleResetHome();
              }}
              title="Return Home"
              className="p-0.5 hover:text-[#F3701E] cursor-pointer"
            >
              <Home className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsCompactOpen(false);
                onHide?.();
              }}
              title="Hide KAI (reopen in View menu)"
              className="p-0.5 hover:text-[#F97066] cursor-pointer"
            >
              <EyeOff className="w-3 h-3" />
            </button>
          </div>
        )}

        <div
          role="button"
          tabIndex={0}
          aria-label={`KAI Learning Companion (${effectiveExpression}). Click or press Enter to open quick chat, drag or use arrow keys to move.`}
          aria-expanded={isCompactOpen}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={handleTriggerClick}
          onKeyDown={handleKeyDown}
          className={`cursor-grab active:cursor-grabbing focus:outline-none rounded-full transition-transform ${
            isCompactOpen ? 'scale-105' : ''
          }`}
        >
          <KaiCompanionSvg
            expression={effectiveExpression}
            eyeOffset={eyeOffset}
            size={WIDGET_SIZE}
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
                className="px-1.5 py-0.5 border border-white/40 bg-[#1B1B1B]/40 hover:bg-[#1B1B1B] rounded-[2px] text-[9px] cursor-pointer flex items-center gap-1"
                title="Switch Coach vs KAIRO AI"
              >
                <Sparkles className="w-2.5 h-2.5 text-[#F3701E]" />
                <span>{mode === 'coach' ? 'COACH' : 'AI'}</span>
              </button>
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
