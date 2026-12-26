import { generateUuid } from './csv.js';
import { supabase } from './storage.js';
import { emitAuthPrompt, requireAuthenticatedUser } from './authGuard.js';

const NOTES_CACHE_PREFIX = 'kairo_notes_v1_';
const NOTES_DIRTY_PREFIX = 'kairo_notes_dirty_v1_';
export const NOTES_UPDATED_EVENT = 'kairo_notes_updated';

export const NOTE_CATEGORIES = ['GENERAL', 'STUDY', 'WORK', 'IDEA', 'MEETING', 'ECHO', 'REMINDER'];

export const DEMO_NOTES = [
  {
    id: 'demo-note-1',
    title: 'Welcome to KAIRO Notes Desk (Read-Only Demo)',
    content:
      'Sign in to create, edit, pin, archive, or convert notes into Task Desk tasks and study plans.',
    source: 'manual',
    category: 'STUDY',
    tags: ['demo', 'kairo'],
    is_pinned: true,
    archived_at: null,
    created_at: '2026-12-20T09:00:00.000Z',
    updated_at: '2026-12-20T09:00:00.000Z',
  },
];

// Per-note monotonic revision tracker to block out-of-order stale saves
const noteRevisions = new Map();

export function bumpNoteRevision(noteId) {
  const next = (noteRevisions.get(noteId) || 0) + 1;
  noteRevisions.set(noteId, next);
  return next;
}

export function getNoteRevision(noteId) {
  return noteRevisions.get(noteId) || 0;
}

function cacheKey(userId) {
  return `${NOTES_CACHE_PREFIX}${userId || 'anon'}`;
}

function dirtyKey(userId) {
  return `${NOTES_DIRTY_PREFIX}${userId || 'anon'}`;
}

export function readCachedNotes(userId) {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(cacheKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCachedNotes(userId, list) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(cacheKey(userId), JSON.stringify(list || []));
    }
  } catch {}
}

export function readDirtyNotesMap(userId) {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(dirtyKey(userId));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDirtyNotesMap(userId, mapObj) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(dirtyKey(userId), JSON.stringify(mapObj || {}));
    }
  } catch {}
}

export function markNoteDirtyLocal(userId, noteRecord) {
  const dirty = readDirtyNotesMap(userId);
  dirty[noteRecord.id] = {
    ...noteRecord,
    _dirtyAt: Date.now(),
  };
  writeDirtyNotesMap(userId, dirty);

  // Reflect immediately in local cached list without waiting for cloud
  const existing = readCachedNotes(userId);
  const idx = existing.findIndex((n) => n.id === noteRecord.id);
  const merged = idx >= 0 ? existing.map((n, i) => (i === idx ? noteRecord : n)) : [noteRecord, ...existing];
  writeCachedNotes(userId, merged);
  emitNotesUpdated(merged);
}

export function emitNotesUpdated(notesList) {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(NOTES_UPDATED_EVENT, { detail: notesList }));
    }
  } catch {}
}

export function clearAccountNotesCaches(userId) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (userId) {
        localStorage.removeItem(cacheKey(userId));
        localStorage.removeItem(dirtyKey(userId));
      }
      localStorage.removeItem(cacheKey('anon'));
    }
  } catch {}
}

export async function getActiveNotesOwner() {
  if (!supabase) return null;
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user?.id) return null;
    return user.id;
  } catch {
    return null;
  }
}

export async function fetchNotesPage({ limit = 100, offset = 0 } = {}) {
  const userId = await getActiveNotesOwner();
  const dirtyMap = readDirtyNotesMap(userId || 'anon');

  if (supabase && userId) {
    try {
      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .eq('user_id', userId)
        .order('is_pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (!error && Array.isArray(data)) {
        // Merge un-synced dirty local drafts so offline edits aren't silently lost
        const byId = new Map(data.map((n) => [n.id, n]));
        for (const [id, dirtyNote] of Object.entries(dirtyMap)) {
          const remote = byId.get(id);
          if (!remote || String(dirtyNote.updated_at || '') >= String(remote.updated_at || '')) {
            byId.set(id, { ...dirtyNote, _pendingSync: true });
          }
        }
        const merged = Array.from(byId.values());
        writeCachedNotes(userId, merged);
        return { ok: true, notes: merged, userId, hasDirty: Object.keys(dirtyMap).length > 0 };
      }
    } catch (err) {
      console.warn('fetchNotesPage cloud fallback:', err?.message || err);
    }
  }

  return {
    ok: true,
    notes: userId ? readCachedNotes(userId) : DEMO_NOTES,
    userId,
    hasDirty: userId ? Object.keys(dirtyMap).length > 0 : false,
    offline: Boolean(supabase && userId),
    readOnlyDemo: !userId,
  };
}

export async function saveNoteWithDraftSafety(noteInput, revisionAtStart = null) {
  const userId = await getActiveNotesOwner();
  const nowIso = new Date().toISOString();

  const record = {
    id: noteInput.id || generateUuid(),
    ...(userId ? { user_id: userId } : {}),
    title: String(noteInput.title || '').trim(),
    content: String(noteInput.content || ''),
    original_transcript: noteInput.original_transcript ?? null,
    source: noteInput.source === 'echo' ? 'echo' : 'manual',
    device_id: noteInput.device_id || null,
    capture_id: noteInput.capture_id || null,
    language: noteInput.language || null,
    category: String(noteInput.category || 'GENERAL').trim().toUpperCase(),
    tags: Array.isArray(noteInput.tags) ? noteInput.tags : [],
    is_pinned: Boolean(noteInput.is_pinned),
    archived_at: noteInput.archived_at || null,
    captured_at: noteInput.captured_at || null,
    created_at: noteInput.created_at || nowIso,
    updated_at: nowIso,
  };

  if (!supabase || !userId) {
    emitAuthPrompt('save or edit notes');
    return {
      ok: false,
      authRequired: true,
      note: record,
      error: 'Sign in required to create, edit, or save notes.',
    };
  }

  // Prevent older async save from clobbering newer edits
  if (revisionAtStart !== null && getNoteRevision(record.id) > revisionAtStart) {
    return { ok: false, stale: true, note: record };
  }

  const scopeKey = userId;
  const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isBrowserOffline) {
    markNoteDirtyLocal(scopeKey, record);
    return {
      ok: false,
      offline: true,
      note: { ...record, _pendingSync: true },
      error: 'Offline — authenticated draft kept for cloud sync.',
    };
  }

  try {
    const { data, error } = await supabase
      .from('notes')
      .upsert([record], { onConflict: 'id' })
      .select('*')
      .single();

    if (error || !data) {
      markNoteDirtyLocal(scopeKey, record);
      return {
        ok: false,
        note: { ...record, _pendingSync: true },
        error: error?.message || 'Unable to confirm note save in Supabase.',
      };
    }

    // Check again in case user kept typing while network call was in-flight
    if (revisionAtStart !== null && getNoteRevision(record.id) > revisionAtStart) {
      return { ok: false, stale: true, note: data };
    }

    const dirty = readDirtyNotesMap(scopeKey);
    if (dirty[record.id]) {
      delete dirty[record.id];
      writeDirtyNotesMap(scopeKey, dirty);
    }

    const cached = readCachedNotes(scopeKey);
    const exists = cached.some((n) => n.id === data.id);
    const nextList = exists
      ? cached.map((n) => (n.id === data.id ? data : n))
      : [data, ...cached];
    writeCachedNotes(scopeKey, nextList);
    emitNotesUpdated(nextList);

    return { ok: true, note: data };
  } catch (err) {
    markNoteDirtyLocal(scopeKey, record);
    return {
      ok: false,
      offline: true,
      note: { ...record, _pendingSync: true },
      error: err?.message || 'Network error while saving note; draft preserved locally.',
    };
  }
}

export async function flushDirtyNotes() {
  const userId = await getActiveNotesOwner();
  if (!supabase || !userId) return { flushed: 0 };
  const dirty = readDirtyNotesMap(userId);
  const entries = Object.values(dirty);
  if (entries.length === 0) return { flushed: 0 };

  let flushed = 0;
  for (const item of entries) {
    const { _dirtyAt, _pendingSync, ...clean } = item;
    const rev = getNoteRevision(clean.id);
    const res = await saveNoteWithDraftSafety({ ...clean, user_id: userId }, rev);
    if (res.ok) flushed += 1;
  }
  return { flushed };
}

export async function deleteNoteById(noteId) {
  const { user } = await requireAuthenticatedUser(supabase, 'delete notes');
  const scopeKey = user.id;

  const { error } = await supabase
    .from('notes')
    .delete()
    .eq('id', noteId)
    .eq('user_id', scopeKey);
  if (error) {
    throw new Error(`Failed to delete note: ${error.message}`);
  }

  const dirty = readDirtyNotesMap(scopeKey);
  if (dirty[noteId]) {
    delete dirty[noteId];
    writeDirtyNotesMap(scopeKey, dirty);
  }

  const nextList = readCachedNotes(scopeKey).filter((n) => n.id !== noteId);
  writeCachedNotes(scopeKey, nextList);
  emitNotesUpdated(nextList);
  return true;
}

export function buildTaskPrefillFromNote(note) {
  if (!note) return null;
  const rawTitle = String(note.title || '').trim();
  const rawBody = String(note.content || '').trim();
  const firstLine = rawBody.split(/\r?\n/)[0]?.trim() || '';
  const fallbackTitle = firstLine.slice(0, 80) || 'Follow up on note';

  return {
    initialMode: 'single',
    title: rawTitle || fallbackTitle,
    notes: rawBody,
    tag: note.category && note.category !== 'GENERAL' ? note.category : 'STUDY',
    source_note_id: note.id,
  };
}
