import React, { useState, useEffect, useRef } from 'react';
import {
  Minus,
  X,
  Plus,
  Copy,
  Check,
  ExternalLink,
  CheckSquare,
  RotateCcw,
} from 'lucide-react';
import { sound } from '../utils/audio';
import { supabase } from '../utils/storage';
import { emitAuthPrompt } from '../utils/authGuard';
import { generateUuid } from '../utils/csv';
import {
  bumpNoteRevision,
  readCachedNotes,
  saveNoteWithDraftSafety,
} from '../utils/notes';

const POS_STORAGE_KEY = 'kairo_quick_notes_pos_v1';
const WIN_W = 310;
const EDGE_MARGIN = 12;

function clampCoords(x, y, heightPx = 320) {
  if (typeof window === 'undefined') return { x: 24, y: 80 };
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - WIN_W - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - heightPx - EDGE_MARGIN);
  return {
    x: Math.max(EDGE_MARGIN, Math.min(maxX, Math.round(x))),
    y: Math.max(EDGE_MARGIN, Math.min(maxY, Math.round(y))),
  };
}

function getDefaultPosition() {
  if (typeof window === 'undefined') return { x: 24, y: 80 };
  return clampCoords(24, window.innerHeight - 360);
}

export default function QuickNotesWindow({
  isOpen,
  isMinimized,
  onMinimizeToggle,
  onClose,
  onOpenNotesDesk,
  onConvertNoteToTask,
  authUserId = 'anon',
  yieldBehindModal = false,
}) {
  const [pos, setPos] = useState(() => {
    try {
      const saved = localStorage.getItem(POS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return clampCoords(parsed.x, parsed.y);
        }
      }
    } catch {}
    return getDefaultPosition();
  });

  const [noteRecord, setNoteRecord] = useState(() => {
    const cached = readCachedNotes(authUserId);
    const existing = cached.find((n) => !n.archived_at && n.source === 'manual');
    if (existing) return existing;
    const nowIso = new Date().toISOString();
    return {
      id: generateUuid(),
      title: '',
      content: '',
      source: 'manual',
      category: 'GENERAL',
      tags: [],
      is_pinned: false,
      archived_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
  });
  const [syncState, setSyncState] = useState('saved');
  const [copied, setCopied] = useState(false);

  const windowRef = useRef(null);
  const saveTimerRef = useRef(null);
  const dragRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  useEffect(() => {
    const onResize = () => {
      const h = windowRef.current?.offsetHeight || 320;
      setPos((curr) => clampCoords(curr.x, curr.y, h));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const persistPosition = (nextPos) => {
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(nextPos));
    } catch {}
  };

  const handleTitlePointerDown = (e) => {
    if (e.target.closest('button')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handleTitlePointerMove = (e) => {
    if (!dragRef.current.active) return;
    const h = windowRef.current?.offsetHeight || 320;
    const next = clampCoords(
      dragRef.current.origX + (e.clientX - dragRef.current.startX),
      dragRef.current.origY + (e.clientY - dragRef.current.startY),
      h
    );
    setPos(next);
  };

  const handleTitlePointerUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    persistPosition(pos);
  };

  const queueAutoSave = (updatedRecord) => {
    if (!supabase || !authUserId || authUserId === 'anon') {
      emitAuthPrompt('save or edit Quick Notes');
      setSyncState('error');
      return;
    }
    setNoteRecord(updatedRecord);
    const rev = bumpNoteRevision(updatedRecord.id);
    setSyncState('saving');

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const res = await saveNoteWithDraftSafety(updatedRecord, rev);
      if (res.stale) return;
      if (res.ok) {
        setSyncState('saved');
        setNoteRecord(res.note);
      } else if (res.offline) {
        setSyncState('offline');
      } else {
        setSyncState('error');
      }
    }, 550);
  };

  const handleStartNew = () => {
    if (!supabase || !authUserId || authUserId === 'anon') {
      emitAuthPrompt('create a new Quick Note');
      return;
    }
    sound.playAdd();
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const nowIso = new Date().toISOString();
    setNoteRecord({
      id: generateUuid(),
      title: '',
      content: '',
      source: 'manual',
      category: 'GENERAL',
      tags: [],
      is_pinned: false,
      archived_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    setSyncState('saved');
  };

  if (!isOpen) return null;

  const syncLabel =
    syncState === 'saving'
      ? 'Saving…'
      : syncState === 'offline'
        ? 'Offline'
        : syncState === 'error'
          ? 'Save Failed'
          : 'Saved';

  return (
    <div
      ref={windowRef}
      data-testid="quick-notes-window"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
      }}
      className={`fixed inset-x-2 bottom-2 md:inset-x-auto md:bottom-auto md:w-[310px] border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] flex flex-col overflow-hidden ${
        yieldBehindModal ? 'z-30 pointer-events-none opacity-60' : 'z-45'
      }`}
    >
      {/* Draggable Title Bar (Desktop Pointer Events) */}
      <div
        onPointerDown={handleTitlePointerDown}
        onPointerMove={handleTitlePointerMove}
        onPointerUp={handleTitlePointerUp}
        className="bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-2.5 py-1.5 flex items-center justify-between gap-2 select-none md:cursor-move touch-none border-b border-[var(--kairo-border-strong)]"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-pixel text-[11px] font-bold tracking-wide truncate">
            QUICK NOTES
          </span>
          <span className="text-[9px] font-mono opacity-85">· {syncLabel}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = getDefaultPosition();
              setPos(next);
              persistPosition(next);
            }}
            title="Reset position"
            aria-label="Reset quick notes position"
            className="hidden md:flex w-5 h-5 border border-white/40 hover:bg-white hover:text-[#1B1B1B] rounded-[2px] items-center justify-center cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onMinimizeToggle?.();
            }}
            title={isMinimized ? 'Expand Quick Notes' : 'Minimize Quick Notes'}
            aria-label={isMinimized ? 'Expand Quick Notes' : 'Minimize Quick Notes'}
            className="w-6 h-6 md:w-5 md:h-5 border border-white/40 hover:bg-white hover:text-[#1B1B1B] rounded-[2px] flex items-center justify-center cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onClose?.();
            }}
            title="Close Quick Notes"
            aria-label="Close Quick Notes"
            className="w-6 h-6 md:w-5 md:h-5 border border-white/40 hover:bg-[var(--kairo-accent)] hover:text-[#1B1B1B] rounded-[2px] flex items-center justify-center cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <div className="p-2.5 space-y-2 font-mono text-xs bg-[var(--kairo-surface)] max-h-[75dvh] overflow-y-auto">
          <input
            type="text"
            value={noteRecord.title}
            onChange={(e) => queueAutoSave({ ...noteRecord, title: e.target.value })}
            placeholder="Title (optional)…"
            className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1.5 bg-[var(--kairo-elevated)] text-base md:text-xs font-semibold outline-none"
          />

          <textarea
            rows={5}
            value={noteRecord.content}
            onChange={(e) => queueAutoSave({ ...noteRecord, content: e.target.value })}
            placeholder="Jot down a quick note, reminder, or idea…"
            className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-base md:text-xs leading-relaxed outline-none resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleStartNew}
                className="min-h-[36px] md:min-h-0 px-2 py-1 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] rounded-[2px] text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>New</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(noteRecord.content || '');
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="min-h-[36px] md:min-h-0 px-2 py-1 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[2px] text-[10px] flex items-center gap-1 cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onOpenNotesDesk?.(noteRecord.id)}
                className="min-h-[36px] md:min-h-0 px-2 py-1 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[2px] text-[10px] flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Notes Desk</span>
              </button>
              <button
                type="button"
                onClick={() => onConvertNoteToTask?.(noteRecord)}
                className="min-h-[36px] md:min-h-0 px-2 py-1 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <CheckSquare className="w-3 h-3" />
                <span>To Task</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
