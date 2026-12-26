import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Plus,
  Search,
  Pin,
  Archive,
  Trash2,
  Copy,
  Check,
  Sparkles,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Cpu,
} from 'lucide-react';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import Tabs from './ui/Tabs';
import EmptyState from './ui/EmptyState';
import Modal from './ui/Modal';
import EchoDevicesPanel, { IS_ECHO_ENABLED } from './EchoDevicesPanel';
import { sound } from '../utils/audio';
import { supabase } from '../utils/storage';
import { requireAuthenticatedUser } from '../utils/authGuard';
import { generateUuid } from '../utils/csv';
import {
  NOTE_CATEGORIES,
  NOTES_UPDATED_EVENT,
  bumpNoteRevision,
  deleteNoteById,
  fetchNotesPage,
  flushDirtyNotes,
  readCachedNotes,
  saveNoteWithDraftSafety,
} from '../utils/notes';

export default function NotesDesk({
  onClose,
  authUserId = 'anon',
  onConvertNoteToTask,
  onCreateExtractedTasks,
  onOpenPlanFromNote,
  selectedNoteIdExternal = null,
}) {
  const [sectionTab, setSectionTab] = useState('library'); // 'library' | 'echo'
  const [notes, setNotes] = useState(() => readCachedNotes(authUserId));
  const [loading, setLoading] = useState(true);
  const [activeNoteId, setActiveNoteId] = useState(null);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('ALL'); // 'ALL' | 'manual' | 'echo' | 'pinned' | 'archived'
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('updated_at'); // 'updated_at' | 'created_at'

  // Active note draft state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftCategory, setDraftCategory] = useState('GENERAL');
  const [draftTagsText, setDraftTagsText] = useState('');
  const [syncState, setSyncState] = useState('saved'); // 'saved' | 'saving' | 'offline' | 'error'
  const [syncMessage, setSyncMessage] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [showRawTranscript, setShowRawTranscript] = useState(false);

  // AI Extract modal state (Phase 9)
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState(null);
  const [aiTaskRows, setAiTaskRows] = useState([]);
  const [aiTasksSubmitted, setAiTasksSubmitted] = useState(false);

  const saveTimerRef = useRef(null);

  const reloadNotes = async () => {
    const res = await fetchNotesPage({ limit: 150 });
    if (res.ok) {
      setNotes(res.notes);
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    reloadNotes();
    flushDirtyNotes().then((r) => {
      if (r.flushed > 0) reloadNotes();
    });

    const onUpdated = (e) => {
      if (Array.isArray(e?.detail)) setNotes(e.detail);
    };
    const onOnline = () => {
      flushDirtyNotes().then((r) => {
        if (r.flushed > 0) reloadNotes();
      });
    };
    window.addEventListener(NOTES_UPDATED_EVENT, onUpdated);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener(NOTES_UPDATED_EVENT, onUpdated);
      window.removeEventListener('online', onOnline);
    };
  }, [authUserId]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim().toLowerCase()), 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (selectedNoteIdExternal) {
      setSectionTab('library');
      setActiveNoteId(selectedNoteIdExternal);
    }
  }, [selectedNoteIdExternal]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) || null,
    [notes, activeNoteId]
  );

  // Populate editor inputs ONLY when activeNoteId switches
  useEffect(() => {
    if (!activeNote) {
      setDraftTitle('');
      setDraftContent('');
      setDraftCategory('GENERAL');
      setDraftTagsText('');
      setShowRawTranscript(false);
      return;
    }
    setDraftTitle(activeNote.title || '');
    setDraftContent(activeNote.content || '');
    setDraftCategory(activeNote.category || 'GENERAL');
    setDraftTagsText(Array.isArray(activeNote.tags) ? activeNote.tags.join(', ') : '');
    setSyncState(activeNote._pendingSync ? 'offline' : 'saved');
    setSyncMessage(activeNote._pendingSync ? 'Pending cloud sync' : '');
    setShowRawTranscript(false);
  }, [activeNoteId]);

  const filteredNotes = useMemo(() => {
    const list = notes.filter((n) => {
      const isArchived = Boolean(n.archived_at);
      if (sourceFilter === 'archived') return isArchived;
      if (isArchived) return false;
      if (sourceFilter === 'manual' && n.source !== 'manual') return false;
      if (sourceFilter === 'echo' && n.source !== 'echo') return false;
      if (sourceFilter === 'pinned' && !n.is_pinned) return false;
      if (
        categoryFilter !== 'ALL' &&
        String(n.category || 'GENERAL').toUpperCase() !== categoryFilter
      ) {
        return false;
      }
      if (debouncedQuery) {
        const hay = `${n.title || ''} ${n.content || ''} ${(n.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(debouncedQuery)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
        return a.is_pinned ? -1 : 1;
      }
      return String(b[sortBy] || '').localeCompare(String(a[sortBy] || ''));
    });
  }, [notes, sourceFilter, categoryFilter, debouncedQuery, sortBy]);

  const queueAutoSave = (baseNote, nextFields) => {
    if (!baseNote) return;
    const merged = { ...baseNote, ...nextFields };
    const rev = bumpNoteRevision(merged.id);
    setSyncState('saving');
    setSyncMessage('');

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const res = await saveNoteWithDraftSafety(merged, rev);
      if (res.stale) return;
      if (res.ok) {
        setSyncState('saved');
        setSyncMessage('');
        setNotes((prev) =>
          prev.some((n) => n.id === res.note.id)
            ? prev.map((n) => (n.id === res.note.id ? res.note : n))
            : [res.note, ...prev]
        );
      } else if (res.offline) {
        setSyncState('offline');
        setSyncMessage(res.error || 'Offline draft kept');
      } else {
        setSyncState('error');
        setSyncMessage(res.error || 'Save failed');
      }
    }, 550);
  };

  const handleCreateNewNote = async () => {
    try {
      await requireAuthenticatedUser(supabase, 'create notes');
    } catch (err) {
      setSyncState('error');
      setSyncMessage(err?.message || 'Sign in required to create notes.');
      return;
    }

    sound.playAdd();
    const nowIso = new Date().toISOString();
    const freshNote = {
      id: generateUuid(),
      title: 'Untitled Note',
      content: '',
      source: 'manual',
      category: categoryFilter !== 'ALL' ? categoryFilter : 'GENERAL',
      tags: [],
      is_pinned: false,
      archived_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    setNotes((prev) => [freshNote, ...prev]);
    setSourceFilter('ALL');
    setActiveNoteId(freshNote.id);
    const rev = bumpNoteRevision(freshNote.id);
    const res = await saveNoteWithDraftSafety(freshNote, rev);
    if (res.ok) {
      setSyncState('saved');
      setNotes((prev) => prev.map((n) => (n.id === res.note.id ? res.note : n)));
    } else {
      setSyncState(res.offline ? 'offline' : 'error');
      setSyncMessage(res.error || '');
    }
  };

  const handleImmediatePatch = async (note, patch) => {
    try {
      await requireAuthenticatedUser(supabase, 'edit notes');
    } catch (err) {
      setSyncState('error');
      setSyncMessage(err?.message || 'Sign in required to edit notes.');
      return;
    }
    const rev = bumpNoteRevision(note.id);
    const optimistic = { ...note, ...patch, updated_at: new Date().toISOString() };
    setNotes((prev) => prev.map((n) => (n.id === note.id ? optimistic : n)));
    const res = await saveNoteWithDraftSafety(optimistic, rev);
    if (res.ok) {
      setNotes((prev) => prev.map((n) => (n.id === res.note.id ? res.note : n)));
    } else {
      setSyncState(res.offline ? 'offline' : 'error');
      setSyncMessage(res.error || '');
    }
  };

  const handleDelete = async (note) => {
    try {
      await requireAuthenticatedUser(supabase, 'delete notes');
    } catch (err) {
      setSyncState('error');
      setSyncMessage(err?.message || 'Sign in required to delete notes.');
      return;
    }
    if (!window.confirm(`Delete "${note.title || 'Untitled Note'}"?`)) return;
    sound.playDelete();
    await deleteNoteById(note.id);
    setNotes((prev) => prev.filter((n) => n.id !== note.id));
    if (activeNoteId === note.id) setActiveNoteId(null);
  };

  const handleCopyContent = (note) => {
    sound.playClick();
    navigator.clipboard?.writeText(note.content || '');
    setCopiedId(note.id);
    setTimeout(() => setCopiedId((curr) => (curr === note.id ? null : curr)), 2000);
  };

  const handleOpenAiExtract = async (action = 'tasks') => {
    if (!activeNote) return;
    let accessToken = '';
    try {
      const auth = await requireAuthenticatedUser(supabase, 'analyze notes with AI');
      accessToken = auth.accessToken;
    } catch {
      return;
    }
    setAiModalOpen(true);
    setAiLoading(true);
    setAiError('');
    setAiResult(null);
    setAiTaskRows([]);
    setAiTasksSubmitted(false);

    try {
      const tz =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
          : 'UTC';
      const res = await fetch('/api/notes/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          title: draftTitle,
          content: draftContent,
          action,
          timezone: tz,
          capturedAt: activeNote.captured_at || activeNote.created_at,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `AI extraction error (${res.status})`);
      setAiResult(payload);
      setAiTaskRows(
        (payload.suggestedTasks || []).map((t, i) => ({
          ...t,
          id: `ai-note-${Date.now()}-${i}`,
          include: true,
        }))
      );
    } catch (err) {
      setAiError(err?.message || 'Unable to analyze note right now.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleConfirmAiTasks = async () => {
    if (aiTasksSubmitted) return; // idempotency protection
    const chosen = aiTaskRows.filter((r) => r.include && r.title.trim());
    if (chosen.length === 0) return;
    const todayFallback = new Date().toISOString().split('T')[0];

    await onCreateExtractedTasks?.(
      chosen.map((c) => ({
        title: c.title.trim(),
        date: c.date || todayFallback,
        time: c.time || '10:00',
        priority: c.priority || 'MEDIUM',
        tag: c.tag || 'STUDY',
        notes: draftContent.slice(0, 300),
        source_note_id: activeNote?.id || null,
      }))
    );
    setAiTasksSubmitted(true);
    sound.playComplete();
    setAiModalOpen(false);
  };

  const parseTagsArray = (txt) =>
    String(txt || '')
      .split(',')
      .map((s) => s.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean);

  return (
    <RetroWindow
      title="NOTES DESK"
      subtitle={`${notes.filter((n) => !n.archived_at).length} NOTES`}
      icon="📒"
      onClose={onClose}
      statusText={`Unified Notes Library · [TEXT] & [ECHO] · ${syncMessage || (syncState === 'saved' ? 'cloud synced' : syncState)}`}
      headerActions={
        sectionTab === 'library' ? (
          <RetroButton size="xs" variant="accent" onClick={handleCreateNewNote}>
            <Plus className="w-3 h-3" />
            <span>New Note</span>
          </RetroButton>
        ) : null
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--kairo-border-subtle)]">
        <Tabs
          size="sm"
          value={sectionTab}
          onChange={setSectionTab}
          items={[
            { id: 'library', label: 'Notes', icon: <FileText className="w-3 h-3" /> },
            {
              id: 'echo',
              label: IS_ECHO_ENABLED ? 'Echo Devices' : 'Echo (Standby)',
              icon: <Cpu className="w-3 h-3" />,
            },
          ]}
        />
        <span className="text-[11px] font-mono text-[var(--kairo-muted)]">
          {sectionTab === 'library'
            ? 'Manual drafts & [ECHO] voice transcripts'
            : IS_ECHO_ENABLED
              ? 'ESP32-C3 + INMP441 device pairing & transcript ingestion'
              : 'KAIRO Echo hardware standby (disabled until ESP32 device is ready)'}
        </span>
      </div>

      {sectionTab === 'echo' ? (
        <EchoDevicesPanel onNoteIngested={reloadNotes} />
      ) : (
        <div className="font-mono text-xs space-y-3 min-w-0">
          {/* Search & Filter Toolbar */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'manual', label: 'Text' },
                { id: 'echo', label: 'Echo' },
                { id: 'pinned', label: 'Pinned' },
                { id: 'archived', label: 'Archived' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setSourceFilter(f.id);
                  }}
                  className={`px-2.5 py-1 min-h-[36px] md:min-h-0 border rounded-[var(--kairo-radius)] text-[11px] font-semibold cursor-pointer ${
                    sourceFilter === f.id
                      ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                      : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end">
              <div className="relative flex-1 sm:max-w-xs min-w-[160px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--kairo-muted)]" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search notes & transcripts…"
                  aria-label="Search notes"
                  className="w-full min-h-[36px] md:min-h-0 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] pl-8 pr-2.5 py-1 bg-[var(--kairo-surface)] text-xs outline-none"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter notes by category"
                className="min-h-[36px] md:min-h-0 border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] px-2 py-1 bg-[var(--kairo-surface)] text-xs"
              >
                <option value="ALL">All Categories</option>
                {NOTE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort notes"
                className="min-h-[36px] md:min-h-0 border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] px-2 py-1 bg-[var(--kairo-surface)] text-xs"
              >
                <option value="updated_at">Modified ↓</option>
                <option value="created_at">Created ↓</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-[var(--kairo-muted)]">Loading notes…</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start min-w-0">
              {/* Left Column: Note List */}
              <div className="lg:col-span-5 space-y-2 max-h-[540px] overflow-y-auto pr-0.5 min-w-0">
                {filteredNotes.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="w-8 h-8" />}
                    title="No notes match"
                    description="Create a note manually, capture a quick thought via View → Quick Notes, or sync transcripts from KAIRO Echo."
                    actions={
                      <RetroButton size="sm" variant="accent" onClick={handleCreateNewNote}>
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Note</span>
                      </RetroButton>
                    }
                  />
                ) : (
                  filteredNotes.map((note) => {
                    const isSelected = note.id === activeNoteId;
                    const isEcho = note.source === 'echo';
                    return (
                      <div
                        key={note.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          sound.playClick();
                          setActiveNoteId(note.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveNoteId(note.id);
                          }
                        }}
                        className={`p-2.5 border-[1.5px] rounded-[var(--kairo-radius)] cursor-pointer transition-colors duration-150 space-y-1.5 ${
                          isSelected
                            ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                            : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-surface)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`px-1 py-0.5 rounded-[2px] text-[9px] font-bold shrink-0 border ${
                                isEcho
                                  ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border-[var(--kairo-border-strong)]'
                                  : isSelected
                                    ? 'border-white/60 text-white'
                                    : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)]'
                              }`}
                            >
                              {isEcho ? '[ECHO]' : '[TEXT]'}
                            </span>
                            <span className="font-semibold text-xs truncate">
                              {note.title || 'Untitled Note'}
                            </span>
                          </div>
                          {note.is_pinned && <Pin className="w-3 h-3 shrink-0" />}
                        </div>

                        <p
                          className={`text-[11px] line-clamp-2 break-words ${
                            isSelected ? 'opacity-90' : 'text-[var(--kairo-muted)]'
                          }`}
                        >
                          {note.content || 'Empty note…'}
                        </p>

                        <div
                          className={`flex items-center justify-between gap-2 text-[10px] ${
                            isSelected ? 'opacity-80' : 'text-[var(--kairo-muted)]'
                          }`}
                        >
                          <span>{note.category || 'GENERAL'}</span>
                          <span>
                            {note.updated_at
                              ? new Date(note.updated_at).toLocaleDateString()
                              : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right Column: Note Editor & Actions */}
              <div className="lg:col-span-7 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 shadow-[var(--kairo-shadow-sm)] min-w-0">
                {!activeNote ? (
                  <EmptyState
                    icon={<FileText className="w-8 h-8" />}
                    title="Select or create a note"
                    description="Notes created here or in Quick Notes and transcripts from KAIRO Echo stay unified in one library."
                  />
                ) : (
                  <div className="space-y-3">
                    {/* Top Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kairo-border-subtle)]">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold border border-[var(--kairo-border-strong)] ${
                            activeNote.source === 'echo'
                              ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                              : 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                          }`}
                        >
                          {activeNote.source === 'echo' ? '[ECHO]' : '[TEXT]'}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
                            syncState === 'error'
                              ? 'text-[var(--kairo-danger)]'
                              : syncState === 'offline'
                                ? 'text-[var(--kairo-accent)]'
                                : 'text-[var(--kairo-muted)]'
                          }`}
                        >
                          {syncState === 'saving'
                            ? 'Saving…'
                            : syncState === 'offline'
                              ? 'Offline (Draft Saved)'
                              : syncState === 'error'
                                ? `Save Failed`
                                : 'Saved'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        <RetroButton
                          size="xs"
                          variant={activeNote.is_pinned ? 'primary' : 'secondary'}
                          onClick={() =>
                            handleImmediatePatch(activeNote, {
                              is_pinned: !activeNote.is_pinned,
                            })
                          }
                          title="Pin or unpin note"
                        >
                          <Pin className="w-3 h-3" />
                        </RetroButton>
                        <RetroButton
                          size="xs"
                          variant="secondary"
                          onClick={() => handleCopyContent(activeNote)}
                          title="Copy content"
                        >
                          {copiedId === activeNote.id ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </RetroButton>
                        <RetroButton
                          size="xs"
                          variant="secondary"
                          onClick={() =>
                            handleImmediatePatch(activeNote, {
                              archived_at: activeNote.archived_at
                                ? null
                                : new Date().toISOString(),
                            })
                          }
                          title={activeNote.archived_at ? 'Unarchive note' : 'Archive note'}
                        >
                          <Archive className="w-3 h-3" />
                        </RetroButton>
                        <RetroButton
                          size="xs"
                          variant="danger"
                          onClick={() => handleDelete(activeNote)}
                          title="Delete note"
                        >
                          <Trash2 className="w-3 h-3" />
                        </RetroButton>
                      </div>
                    </div>

                    {/* Title & Metadata */}
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftTitle(val);
                        queueAutoSave(activeNote, {
                          title: val,
                          content: draftContent,
                          category: draftCategory,
                          tags: parseTagsArray(draftTagsText),
                        });
                      }}
                      placeholder="Note title…"
                      className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 text-sm font-semibold bg-[var(--kairo-surface)] outline-none"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={draftCategory}
                        onChange={(e) => {
                          const cat = e.target.value;
                          setDraftCategory(cat);
                          queueAutoSave(activeNote, {
                            title: draftTitle,
                            content: draftContent,
                            category: cat,
                            tags: parseTagsArray(draftTagsText),
                          });
                        }}
                        className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] px-2 py-1 bg-[var(--kairo-surface)] text-xs"
                      >
                        {NOTE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        value={draftTagsText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftTagsText(val);
                          queueAutoSave(activeNote, {
                            title: draftTitle,
                            content: draftContent,
                            category: draftCategory,
                            tags: parseTagsArray(val),
                          });
                        }}
                        placeholder="Tags: comma, separated"
                        className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] px-2 py-1 bg-[var(--kairo-surface)] text-xs outline-none"
                      />
                    </div>

                    <textarea
                      rows={10}
                      value={draftContent}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftContent(val);
                        queueAutoSave(activeNote, {
                          title: draftTitle,
                          content: val,
                          category: draftCategory,
                          tags: parseTagsArray(draftTagsText),
                        });
                      }}
                      placeholder="Write your note…"
                      className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2.5 text-base md:text-xs leading-relaxed bg-[var(--kairo-surface)] outline-none resize-y"
                    />

                    {/* Immutable Original Echo Transcript Reference */}
                    {activeNote.original_transcript && (
                      <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] bg-[var(--kairo-surface)]">
                        <button
                          type="button"
                          onClick={() => setShowRawTranscript((v) => !v)}
                          className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-semibold cursor-pointer"
                        >
                          <span>
                            Original Voice Transcript
                            {activeNote.language ? ` (${activeNote.language})` : ''}
                          </span>
                          {showRawTranscript ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {showRawTranscript && (
                          <div className="px-2.5 pb-2 text-[11px] text-[var(--kairo-muted)] border-t border-[var(--kairo-border-subtle)] pt-1.5 whitespace-pre-wrap">
                            {activeNote.original_transcript}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Conversion Bar (Manual Convert & Optional AI Extract) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--kairo-border-subtle)] text-[10px] text-[var(--kairo-muted)]">
                      <div>
                        Created:{' '}
                        {activeNote.created_at
                          ? new Date(activeNote.created_at).toLocaleString()
                          : '—'}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <RetroButton
                          size="xs"
                          variant="accent"
                          onClick={() =>
                            onConvertNoteToTask?.({
                              ...activeNote,
                              title: draftTitle,
                              content: draftContent,
                              category: draftCategory,
                            })
                          }
                        >
                          <CheckSquare className="w-3 h-3" />
                          <span>Convert to Task</span>
                        </RetroButton>
                        <RetroButton
                          size="xs"
                          variant="secondary"
                          onClick={() => handleOpenAiExtract('tasks')}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>AI Extract</span>
                        </RetroButton>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Optional AI Note Extraction & Review Modal */}
      <Modal
        isOpen={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        maxWidth="max-w-xl"
        fullScreenMobile
      >
        <RetroWindow
          title="AI NOTE ANALYSIS & TASK REVIEW"
          subtitle="REVIEW BEFORE SAVING"
          icon="✨"
          onClose={() => setAiModalOpen(false)}
        >
          <div className="space-y-3 font-mono text-xs">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'tasks', label: 'Extract Tasks & Deadlines' },
                { id: 'summary', label: 'Summary & Key Points' },
                { id: 'plan', label: 'Suggest Task Plan' },
              ].map((btn) => (
                <RetroButton
                  key={btn.id}
                  size="xs"
                  variant="secondary"
                  disabled={aiLoading}
                  onClick={() => handleOpenAiExtract(btn.id)}
                >
                  {btn.label}
                </RetroButton>
              ))}
            </div>

            {aiLoading && (
              <div className="p-6 text-center text-[var(--kairo-muted)]">
                Analyzing note content securely…
              </div>
            )}

            {aiError && (
              <div
                role="alert"
                className="p-2.5 border border-[var(--kairo-danger)] bg-[#FDECEC] text-[var(--kairo-danger)] rounded-[var(--kairo-radius)]"
              >
                {aiError}
              </div>
            )}

            {aiResult && !aiLoading && (
              <div className="space-y-3">
                {aiResult.summary && (
                  <div className="p-2.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] space-y-1">
                    <div className="font-bold text-[10px] uppercase text-[var(--kairo-primary)]">
                      Summary ({aiResult.usedProvider})
                    </div>
                    <p className="text-xs leading-relaxed">{aiResult.summary}</p>
                    {aiResult.keyPoints?.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] pt-1">
                        {aiResult.keyPoints.map((kp, i) => (
                          <li key={i}>{kp}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {aiTaskRows.length > 0 && (
                  <div className="space-y-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5">
                    <div className="font-bold text-[11px]">
                      Editable Suggested Tasks (Review before creation)
                    </div>
                    <div className="max-h-52 overflow-y-auto space-y-2">
                      {aiTaskRows.map((row) => (
                        <div
                          key={row.id}
                          className="p-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] space-y-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={row.include}
                              onChange={(e) =>
                                setAiTaskRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, include: e.target.checked } : r
                                  )
                                )
                              }
                            />
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) =>
                                setAiTaskRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, title: e.target.value } : r
                                  )
                                )
                              }
                              className="flex-1 border border-[var(--kairo-border-subtle)] rounded-[2px] px-1.5 py-0.5 bg-[var(--kairo-elevated)] text-xs font-semibold"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 pl-5 text-[11px]">
                            <input
                              type="date"
                              value={row.date}
                              onChange={(e) =>
                                setAiTaskRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, date: e.target.value, dateAmbiguous: false }
                                      : r
                                  )
                                )
                              }
                              className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                            />
                            <input
                              type="time"
                              value={row.time}
                              onChange={(e) =>
                                setAiTaskRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, time: e.target.value } : r
                                  )
                                )
                              }
                              className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                            />
                            <select
                              value={row.priority}
                              onChange={(e) =>
                                setAiTaskRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, priority: e.target.value } : r
                                  )
                                )
                              }
                              className="border border-[var(--kairo-border-subtle)] rounded-[2px] px-1 py-0.5 bg-[var(--kairo-elevated)]"
                            >
                              <option value="LOW">LOW</option>
                              <option value="MEDIUM">MEDIUM</option>
                              <option value="HIGH">HIGH</option>
                            </select>
                            {row.dateAmbiguous && (
                              <span className="text-[10px] text-[var(--kairo-accent)] font-bold">
                                Unspecified date
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end pt-1">
                      <RetroButton
                        size="xs"
                        variant="accent"
                        disabled={aiTasksSubmitted}
                        onClick={handleConfirmAiTasks}
                      >
                        {aiTasksSubmitted ? 'Tasks Created' : 'Create Checked Tasks'}
                      </RetroButton>
                    </div>
                  </div>
                )}

                {aiResult.suggestedPlan?.steps?.length > 0 && (
                  <div className="p-2.5 border border-[var(--kairo-primary)] bg-[var(--kairo-class-bg)] rounded-[var(--kairo-radius)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-[11px]">
                        Suggested Plan: {aiResult.suggestedPlan.planName}
                      </div>
                      <div className="text-[10px] text-[var(--kairo-muted)]">
                        {aiResult.suggestedPlan.steps.length} sequential steps detected
                      </div>
                    </div>
                    <RetroButton
                      size="xs"
                      variant="primary"
                      onClick={() => {
                        setAiModalOpen(false);
                        onOpenPlanFromNote?.({
                          initialMode: 'sequence',
                          planName: aiResult.suggestedPlan.planName,
                          steps: aiResult.suggestedPlan.steps,
                          source_note_id: activeNote?.id || null,
                        });
                      }}
                    >
                      Review in Task Plan →
                    </RetroButton>
                  </div>
                )}
              </div>
            )}
          </div>
        </RetroWindow>
      </Modal>
    </RetroWindow>
  );
}
