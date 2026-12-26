// Google Calendar Two-Way Sync Manager (OAuth 2.0 Web Server, Incremental syncToken, Outbox & Conflicts)
import { storage, supabase } from './storage.js';
import { emitAuthPrompt, getAccessToken, requireAuthenticatedUser } from './authGuard.js';

const GCAL_PREF_KEY = 'retrocal_gcal_pref';
const GCAL_CLIENT_OUTBOX_KEY = 'kairo_gcal_client_outbox_v1';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const GOOGLE_API_KEY = import.meta.env.VITE_GOOGLE_API_KEY;

const generateSampleGoogleEvents = () => {
  const today = new Date();
  const formatIsoDate = (d) => d.toISOString().split('T')[0];
  const todayStr = formatIsoDate(today);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = formatIsoDate(tomorrow);
  const dayAfter = new Date(today);
  dayAfter.setDate(dayAfter.getDate() + 2);
  const dayAfterStr = formatIsoDate(dayAfter);

  return [
    {
      id: 'gcal-evt-1',
      title: 'Google Meet: Weekly Team Sync',
      date: todayStr,
      startTime: '10:00',
      endTime: '11:00',
      description: 'Sample demo event (Sign in & connect Google Calendar for two-way sync).',
      location: 'Google Meet',
      isGoogle: true,
      color: '#000000',
    },
    {
      id: 'gcal-evt-2',
      title: 'Sprint Demo & Review',
      date: tomorrowStr,
      startTime: '13:00',
      endTime: '14:30',
      description: 'Sample demo event.',
      location: 'Virtual',
      isGoogle: true,
      color: '#000000',
    },
    {
      id: 'gcal-evt-3',
      title: 'Product Design Crit',
      date: dayAfterStr,
      startTime: '11:00',
      endTime: '12:00',
      description: 'Sample demo event.',
      location: 'Google Meet',
      isGoogle: true,
      color: '#000000',
    },
  ];
};

function mapServerEvent(row) {
  return {
    id: row.google_event_id || row.id,
    googleEventId: row.google_event_id || row.id,
    title: row.title || '(Untitled Event)',
    date: String(row.event_date || row.date || '').slice(0, 10),
    startTime: row.start_time || null,
    endTime: row.end_time || null,
    description: row.description || '',
    location: row.location || '',
    htmlLink: row.html_link || null,
    isGoogle: true,
    isKairoManaged: Boolean(row.is_kairo_managed),
    color: '#000000',
  };
}

class GoogleCalendarManager {
  constructor() {
    this.listeners = new Set();
    this.clientId = GOOGLE_CLIENT_ID || '';
    this.apiKey = GOOGLE_API_KEY || '';
    this.enabled = true;
    this.wasConnectedBeforeOffline = false;
    this.realtimeChannel = null;
    this.realtimeUserId = null;
    this.realtimeDebounceTimer = null;
    this.pollIntervalId = null;
    this.syncInFlight = false;
    this.lastPollAt = 0;
    this.events = generateSampleGoogleEvents();
    this.syncState = {
      status: 'disconnected', // 'connected' | 'reconnect_required' | 'disconnected' | 'error'
      googleEmail: null,
      lastSyncedAt: null,
      channelExpiration: null,
      pendingOutboxCount: 0,
      conflicts: [],
      serverConfigured: false,
      lastError: null,
    };

    this.init();
  }

  init() {
    if (typeof window === 'undefined') return;
    try {
      const pref = localStorage.getItem(GCAL_PREF_KEY);
      if (pref) {
        const parsed = JSON.parse(pref);
        this.enabled = parsed.enabled !== false;
        this.wasConnectedBeforeOffline = Boolean(parsed.wasConnected);
      }
    } catch {}

    if (supabase?.auth) {
      supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || !session?.user?.id) {
          this.unsubscribeRealtime();
          this.wasConnectedBeforeOffline = false;
          this.events = generateSampleGoogleEvents();
          this.syncState = {
            status: 'disconnected',
            googleEmail: null,
            lastSyncedAt: null,
            channelExpiration: null,
            pendingOutboxCount: 0,
            conflicts: [],
            serverConfigured: this.syncState.serverConfigured,
            lastError: null,
          };
          this.notify();
        } else {
          this.subscribeRealtime(session.user.id);
          setTimeout(() => this.refreshFromServer(), 50);
        }
      });

      this.refreshFromServer();

      window.addEventListener('online', () => {
        if (this.syncState.status === 'connected' || this.wasConnectedBeforeOffline) {
          this.syncNow().catch(() => {});
        }
      });

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (
            document.visibilityState === 'visible' &&
            this.syncState.status === 'connected' &&
            Date.now() - this.lastPollAt > 20_000
          ) {
            this.syncNow().catch(() => {});
          }
        });
      }

      this.pollIntervalId = window.setInterval(() => {
        if (
          this.syncState.status === 'connected' &&
          !this.syncInFlight &&
          (typeof document === 'undefined' || document.visibilityState === 'visible')
        ) {
          this.syncNow().catch(() => {});
        }
      }, 45_000);
    }
  }

  subscribeRealtime(userId) {
    if (!supabase?.channel || !userId) return;
    if (this.realtimeUserId === userId && this.realtimeChannel) return;
    this.unsubscribeRealtime();

    const triggerRefresh = (alsoRefreshTasks = false) => {
      if (this.realtimeDebounceTimer) clearTimeout(this.realtimeDebounceTimer);
      this.realtimeDebounceTimer = setTimeout(async () => {
        await this.refreshFromServer();
        if (alsoRefreshTasks) {
          await storage.syncFromCloud?.();
        }
      }, 300);
    };

    try {
      const ch = supabase
        .channel(`gcal-live-${userId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'google_calendar_events', filter: `user_id=eq.${userId}` },
          () => triggerRefresh(false)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'google_calendar_sync_links', filter: `user_id=eq.${userId}` },
          () => triggerRefresh(true)
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${userId}` },
          () => triggerRefresh(true)
        )
        .subscribe();
      this.realtimeChannel = ch;
      this.realtimeUserId = userId;
    } catch {}
  }

  unsubscribeRealtime() {
    if (this.realtimeDebounceTimer) {
      clearTimeout(this.realtimeDebounceTimer);
      this.realtimeDebounceTimer = null;
    }
    if (this.realtimeChannel && supabase?.removeChannel) {
      try {
        supabase.removeChannel(this.realtimeChannel);
      } catch {}
    }
    this.realtimeChannel = null;
    this.realtimeUserId = null;
  }

  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notify() {
    const evts = this.getEvents();
    this.listeners.forEach((cb) => cb(evts, this.getStatus()));
  }

  getEvents() {
    if (!this.enabled) return [];
    return this.events;
  }

  getStatus() {
    return { ...this.syncState };
  }

  isGoogleConfigured() {
    return Boolean(this.syncState.serverConfigured || GOOGLE_CLIENT_ID);
  }

  getEnvStatus() {
    return {
      hasClientId: Boolean(GOOGLE_CLIENT_ID),
      hasApiKey: Boolean(GOOGLE_API_KEY),
      clientIdPreview: GOOGLE_CLIENT_ID ? GOOGLE_CLIENT_ID.substring(0, 15) + '...' : null,
      apiKeyPreview: GOOGLE_API_KEY ? GOOGLE_API_KEY.substring(0, 8) + '...' : null,
      connected: this.syncState.status === 'connected',
    };
  }

  savePref(updates) {
    try {
      const merged = { enabled: this.enabled, ...updates };
      localStorage.setItem(GCAL_PREF_KEY, JSON.stringify(merged));
      this.enabled = merged.enabled;
      this.notify();
    } catch {}
  }

  requireAuth(actionLabel = 'manage Google Calendar sync') {
    if (!supabase || !storage.currentUserId) {
      emitAuthPrompt(actionLabel);
      throw new Error(`Sign in required to ${actionLabel}.`);
    }
  }

  toggleEnabled() {
    this.requireAuth('change calendar overlay settings');
    this.savePref({ enabled: !this.enabled });
  }

  readClientOutbox(userId) {
    if (!userId || typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(`${GCAL_CLIENT_OUTBOX_KEY}_${userId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  writeClientOutbox(userId, items) {
    if (!userId || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(`${GCAL_CLIENT_OUTBOX_KEY}_${userId}`, JSON.stringify(items || []));
    } catch {}
  }

  queueClientOutboxItem(userId, op, task) {
    const incomingRev = Number(task?.sync_revision || Date.now());
    const prev = this.readClientOutbox(userId);
    const existingItem = prev.find((i) => i.task?.id === task.id);
    if (op === 'upsert' && existingItem?.op === 'delete') {
      // Never let a queued upsert overtake a pending delete for the same task
      return;
    }
    if (op === 'upsert' && existingItem?.op === 'upsert' && Number(existingItem.revision || 0) > incomingRev) {
      return;
    }
    const existing = prev.filter((i) => i.task?.id !== task.id);
    existing.push({ op, task, revision: incomingRev, queuedAt: Date.now() });
    this.writeClientOutbox(userId, existing);
    this.syncState.pendingOutboxCount = Math.max(this.syncState.pendingOutboxCount || 0, existing.length);
    this.notify();
  }

  async refreshFromServer() {
    const token = await getAccessToken(supabase);
    if (!token) {
      this.events = generateSampleGoogleEvents();
      this.notify();
      return null;
    }

    if (storage.currentUserId) {
      this.subscribeRealtime(storage.currentUserId);
    }

    try {
      const res = await fetch('/api/google-calendar?action=status', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) return null;

      const conn = data.connection || { status: 'disconnected' };
      const isActive = conn.status === 'connected' || conn.status === 'reconnect_required';
      this.wasConnectedBeforeOffline = isActive;
      try {
        localStorage.setItem(
          GCAL_PREF_KEY,
          JSON.stringify({ enabled: this.enabled, wasConnected: isActive })
        );
      } catch {}

      const clientQueued = this.readClientOutbox(storage.currentUserId).length;
      this.syncState = {
        status: conn.status || 'disconnected',
        googleEmail: conn.google_email || null,
        lastSyncedAt: conn.last_synced_at || null,
        channelExpiration: conn.channel_expiration || null,
        pendingOutboxCount: (data.pendingOutboxCount || 0) + clientQueued,
        conflicts: Array.isArray(data.conflicts) ? data.conflicts : [],
        serverConfigured: Boolean(data.serverConfigured),
        lastError: conn.last_error || null,
      };
      this.events = isActive ? (data.events || []).map(mapServerEvent) : [];
      this.notify();
      return this.syncState;
    } catch {
      return null;
    }
  }

  async startOAuthConnect() {
    const { accessToken } = await requireAuthenticatedUser(supabase, 'connect Google Calendar');
    const res = await fetch('/api/google-calendar?action=oauth_start', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.authUrl) {
      throw new Error(data.error || 'Could not start Google Calendar OAuth connection.');
    }
    window.location.href = data.authUrl;
  }

  async syncNow() {
    if (this.syncInFlight) return { skipped: true };
    this.syncInFlight = true;
    this.lastPollAt = Date.now();
    try {
      const { user, accessToken } = await requireAuthenticatedUser(supabase, 'sync Google Calendar');
      const tz =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
          : 'UTC';

      // Flush any offline client queue first in queued order
      const clientQueue = this.readClientOutbox(user.id);
      if (clientQueue.length > 0) {
        const remaining = [];
        for (const item of clientQueue) {
          try {
            const actionName = item.op === 'delete' ? 'delete_task' : 'push_task';
            const r = await fetch(`/api/google-calendar?action=${actionName}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({ task: item.task, timeZone: tz }),
            });
            // Remove from local outbox once server accepts (200) or durably stores in DB outbox (202), or permanent client error (400/403/404)
            if (!r.ok && r.status !== 202 && r.status >= 500) {
              remaining.push(item);
            }
          } catch {
            remaining.push(item);
          }
        }
        this.writeClientOutbox(user.id, remaining);
      }

      const res = await fetch('/api/google-calendar?action=sync_now', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ timeZone: tz }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'RECONNECT_REQUIRED') {
          this.syncState = { ...this.syncState, status: 'reconnect_required', lastError: data.error };
          this.notify();
        }
        throw new Error(data.error || `Sync failed (${res.status})`);
      }

      await Promise.all([this.refreshFromServer(), storage.syncFromCloud?.()]);
      return data;
    } finally {
      this.syncInFlight = false;
    }
  }

  canQueueOrPush() {
    return (
      this.syncState.status === 'connected' ||
      this.syncState.status === 'reconnect_required' ||
      this.syncState.status === 'error' ||
      this.wasConnectedBeforeOffline
    );
  }

  async pushTaskChange(task, { forceSyncCheck = false } = {}) {
    if (!task?.id) return { skipped: true };
    if (!task.sync_to_google && !forceSyncCheck) return { skipped: true };
    if (!this.canQueueOrPush()) return { skipped: true };
    const token = await getAccessToken(supabase);
    const userId = storage.currentUserId;
    if (!token || !userId) return { skipped: true };

    const tz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        : 'UTC';

    try {
      const res = await fetch('/api/google-calendar?action=push_task', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ task, timeZone: tz }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 202 || (res.status === 401 && data.code === 'RECONNECT_REQUIRED')) {
        if (data.reconnectRequired || data.code === 'RECONNECT_REQUIRED') {
          this.syncState = { ...this.syncState, status: 'reconnect_required', lastError: data.error };
        }
        if (res.status !== 202) {
          this.queueClientOutboxItem(userId, 'upsert', task);
        }
        await this.refreshFromServer();
        return { queued: true, ...data };
      }
      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) {
          this.queueClientOutboxItem(userId, 'upsert', task);
        }
        return { queued: res.status >= 500, error: data.error };
      }
      await this.refreshFromServer();
      return data;
    } catch {
      this.queueClientOutboxItem(userId, 'upsert', task);
      return { queued: true };
    }
  }

  async pushTaskChangesBulk(tasks = [], opts = {}) {
    const valid = (tasks || []).filter((t) => t && t.id && (t.sync_to_google || opts.forceSyncCheck));
    if (valid.length === 0 || !this.canQueueOrPush()) return { skipped: true };
    const token = await getAccessToken(supabase);
    const userId = storage.currentUserId;
    if (!token || !userId) return { skipped: true };
    const tz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        : 'UTC';

    try {
      const res = await fetch('/api/google-calendar?action=push_tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ tasks: valid, timeZone: tz }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 202) {
        valid.forEach((t) => this.queueClientOutboxItem(userId, 'upsert', t));
      }
      await this.refreshFromServer();
      return data;
    } catch {
      valid.forEach((t) => this.queueClientOutboxItem(userId, 'upsert', t));
      return { queued: true };
    }
  }

  async queuePreDelete(taskIds = []) {
    const ids = (Array.isArray(taskIds) ? taskIds : [taskIds]).filter(Boolean);
    if (ids.length === 0 || !this.canQueueOrPush()) return { queued: 0, links: [] };
    const token = await getAccessToken(supabase);
    if (!token || !storage.currentUserId) return { queued: 0, links: [] };

    try {
      const res = await fetch('/api/google-calendar?action=queue_delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ taskIds: ids }),
      });
      const data = await res.json().catch(() => null);
      return res.ok && data ? data : { queued: 0, links: [] };
    } catch {
      return { queued: 0, links: [] };
    }
  }

  async deleteTasksFromGoogle(tasksOrIds = []) {
    if (!this.canQueueOrPush()) return { skipped: true };
    const items = (Array.isArray(tasksOrIds) ? tasksOrIds : [tasksOrIds])
      .map((x) => (typeof x === 'object' ? x : { id: x }))
      .filter((x) => x && x.id);
    if (items.length === 0) return { skipped: true };

    const token = await getAccessToken(supabase);
    const userId = storage.currentUserId;
    if (!token || !userId) return { skipped: true };

    try {
      const res = await fetch('/api/google-calendar?action=delete_task', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(items.length === 1 ? { task: items[0] } : { tasks: items }),
      });
      const data = await res.json().catch(() => ({ ok: true }));
      if (!res.ok && res.status !== 202 && (res.status >= 500 || res.status === 401)) {
        items.forEach((t) => this.queueClientOutboxItem(userId, 'delete', t));
      }
      await this.refreshFromServer();
      return data;
    } catch {
      items.forEach((t) => this.queueClientOutboxItem(userId, 'delete', t));
      return { queued: true };
    }
  }

  async deleteTaskFromGoogle(taskOrId) {
    return this.deleteTasksFromGoogle(taskOrId ? [taskOrId] : []);
  }

  async resolveConflict(linkId, resolution) {
    const { accessToken } = await requireAuthenticatedUser(supabase, 'resolve sync conflict');
    const tz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        : 'UTC';
    const res = await fetch('/api/google-calendar?action=resolve_conflict', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ linkId, resolution, timeZone: tz }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not resolve conflict.');
    await Promise.all([this.refreshFromServer(), storage.syncFromCloud?.()]);
    return data;
  }

  async disconnect() {
    const { user, accessToken } = await requireAuthenticatedUser(
      supabase,
      'disconnect Google Calendar'
    );
    await fetch('/api/google-calendar?action=disconnect', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    this.writeClientOutbox(user.id, []);
    this.events = [];
    this.syncState = {
      status: 'disconnected',
      googleEmail: null,
      lastSyncedAt: null,
      channelExpiration: null,
      pendingOutboxCount: 0,
      conflicts: [],
      serverConfigured: this.syncState.serverConfigured,
      lastError: null,
    };
    this.notify();
  }

  importICS(icsText) {
    this.requireAuth('import .ics calendar files');
    try {
      const lines = icsText.split(/\r\n|\n|\r/);
      const events = [];
      let inEvent = false;
      let current = {};

      for (const line of lines) {
        if (line.startsWith('BEGIN:VEVENT')) {
          inEvent = true;
          current = {};
        } else if (line.startsWith('END:VEVENT')) {
          if (current.title && current.date) {
            events.push({
              id: 'ics-' + Math.random().toString(36).slice(2, 9),
              title: current.title,
              date: current.date,
              startTime: current.startTime || '09:00',
              endTime: current.endTime || '10:00',
              description: current.description || 'Imported from iCal/Google Calendar',
              location: current.location || '',
              isGoogle: true,
              color: '#000000',
            });
          }
          inEvent = false;
        } else if (inEvent) {
          if (line.startsWith('SUMMARY:')) current.title = line.replace('SUMMARY:', '').trim();
          else if (line.startsWith('DTSTART')) {
            const val = line.split(':')[1];
            if (val && val.length >= 8) {
              current.date = `${val.slice(0, 4)}-${val.slice(4, 6)}-${val.slice(6, 8)}`;
              if (val.includes('T')) current.startTime = `${val.slice(9, 11)}:${val.slice(11, 13)}`;
            }
          } else if (line.startsWith('DTEND')) {
            const val = line.split(':')[1];
            if (val && val.includes('T')) current.endTime = `${val.slice(9, 11)}:${val.slice(11, 13)}`;
          } else if (line.startsWith('DESCRIPTION:')) current.description = line.replace('DESCRIPTION:', '').trim();
          else if (line.startsWith('LOCATION:')) current.location = line.replace('LOCATION:', '').trim();
        }
      }

      if (events.length > 0) {
        this.events = [...events, ...this.events];
        this.savePref({ enabled: true });
        return events.length;
      }
      return 0;
    } catch {
      return 0;
    }
  }
}

export const googleCalendar = new GoogleCalendarManager();
