import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase, storage, normalizeTag } from './storage.js';
import { sound } from './audio.js';

const CLASSROOM_STORAGE_KEY = 'retrocal_classroom_v1';
const CHAT_CACHE_PREFIX = 'kairo_shared_chat_v1_';
const MAX_LOCAL_MESSAGES = 30;
const MAX_CONTEXT_CHARS = 1800;

export function getInitialTimezone() {
  try {
    if (typeof Intl !== 'undefined') {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && tz.trim()) return tz;
    }
  } catch {}
  return 'Asia/Kolkata';
}

export function getDefaultLearningProfile() {
  return {
    subject: '',
    level: 'beginner',
    objective: '',
    language: 'en',
    dailyMinutes: 45,
    timezone: getInitialTimezone(),
  };
}

export function createInitialMessages(mode = 'coach') {
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (mode === 'coach') {
    return [
      {
        id: 'msg-coach-init-1',
        role: 'system',
        text: 'KAI (KAI-01) // SARVAM SKILL COACH\nAsk concept questions in English, Malayalam, or Manglish, practice with quizzes, or request study tasks & topic schedules (all AI actions require confirmation).',
        time,
      },
    ];
  }
  return [
    {
      id: 'msg-gen-init-1',
      role: 'system',
      text: 'KAIRO AI TERMINAL // DUAL-ENGINE (GEMINI 2.5 FLASH | GROQ LLAMA 3.3)\nConnected to live tasks & classroom schedules. AI task/topic proposals require confirmation before saving.',
      time,
    },
  ];
}

export function findMatchingClassroomItem(rows = [], subjectInput = '', topicInput = '') {
  const norm = (v) => String(v || '').trim().toLowerCase();
  const sTarget = norm(subjectInput);
  const tTarget = norm(topicInput);
  if (!tTarget || !Array.isArray(rows)) return null;

  const subjectPool = sTarget
    ? rows.filter(
        (r) =>
          norm(r.subject) === sTarget ||
          norm(r.subject).includes(sTarget) ||
          sTarget.includes(norm(r.subject))
      )
    : rows;

  const searchPool = subjectPool.length > 0 ? subjectPool : rows;
  return (
    searchPool.find((r) => norm(r.topic) === tTarget) ||
    searchPool.find((r) => norm(r.topic).includes(tTarget) || tTarget.includes(norm(r.topic))) ||
    rows.find((r) => norm(r.topic) === tTarget) ||
    rows.find((r) => norm(r.topic).includes(tTarget) || tTarget.includes(norm(r.topic))) ||
    null
  );
}

/**
 * Compact, deterministic workspace context builder (keeps prompt size bounded & leak-free).
 * Never sends full syllabus databases, credentials, or private notes.
 */
export function buildCompactLearningContext({
  activeDeskTab = 'workspace',
  selectedDate = '',
  tasks = [],
  classroomItems = [],
  learningProfile = {},
} = {}) {
  const today = new Date().toISOString().split('T')[0];
  const targetDate = selectedDate || today;
  const maxDate = new Date(Date.now() + 7 * 86400_000).toISOString().split('T')[0];

  const pendingTasks = (tasks || [])
    .filter((t) => !t.completed && (!t.date || t.date <= maxDate))
    .sort((a, b) => String(a.date || today).localeCompare(String(b.date || today)))
    .slice(0, 8);

  const taskLines =
    pendingTasks.length > 0
      ? pendingTasks
          .map(
            (t) =>
              `- ${t.date || today} ${t.time || '10:00'} [${t.priority || 'MEDIUM'}] ${String(
                t.title || ''
              ).slice(0, 60)}`
          )
          .join('\n')
      : 'None in next 7 days.';

  const subjFocus = String(learningProfile?.subject || '').trim().toLowerCase();
  const relevantTopics = (classroomItems || []).filter((item) => {
    if (item.is_learned) return false;
    if (!subjFocus) return true;
    return (
      String(item.subject || '').toLowerCase().includes(subjFocus) ||
      String(item.topic || '').toLowerCase().includes(subjFocus)
    );
  });

  const topicLines =
    relevantTopics.length > 0
      ? relevantTopics
          .slice(0, 6)
          .map(
            (item) =>
              `- ${item.subject}: ${String(item.topic || '').slice(0, 60)} (sched: ${
                item.scheduled_date ? String(item.scheduled_date).slice(0, 10) : 'unscheduled'
              })`
          )
          .join('\n')
      : 'No matching unlearned topics.';

  const raw = [
    `Active Desk: ${activeDeskTab} | Selected Date: ${targetDate}`,
    '[UPCOMING PENDING TASKS (MAX 8)]:',
    taskLines,
    '[RELEVANT UNLEARNED TOPICS (MAX 6)]:',
    topicLines,
  ].join('\n');

  const trimmed = raw.length > MAX_CONTEXT_CHARS ? raw.slice(0, MAX_CONTEXT_CHARS) : raw;
  return {
    compressedContext: trimmed,
    stats: {
      tasks: pendingTasks.length,
      subjects: new Set((classroomItems || []).map((c) => c.subject).filter(Boolean)).size,
      relevantTopics: relevantTopics.slice(0, 6).length,
    },
  };
}

export function normalizeLegacyActionToProposal(data, defaultDate = '') {
  if (!data || data.type !== 'action') return null;
  const p = data.payload || {};
  const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (data.action === 'create_task') {
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? p.date : '';
    const validTime = /^\d{2}:\d{2}$/.test(String(p.time || '')) ? p.time : '';
    return {
      actionId,
      actionType: 'create_task',
      status: 'pending',
      title: String(p.title || 'Study Task').trim().slice(0, 140),
      subject: String(p.subject || '').trim(),
      topic: '',
      date: validDate || defaultDate || '',
      time: validTime || '10:00',
      dateAmbiguous: !validDate,
      timeAmbiguous: !validTime,
      priority: ['HIGH', 'MEDIUM', 'LOW'].includes(String(p.priority || '').toUpperCase())
        ? String(p.priority).toUpperCase()
        : 'MEDIUM',
      tag: String(p.tag || '#STUDY').trim(),
      reminder: p.reminder || '15m',
      notes: String(p.notes || '').trim(),
    };
  }

  if (data.action === 'schedule_topic') {
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(String(p.scheduled_date || ''))
      ? p.scheduled_date
      : '';
    return {
      actionId,
      actionType: 'schedule_topic',
      status: 'pending',
      title: `Schedule: ${String(p.topic || 'Topic').trim().slice(0, 100)}`,
      subject: String(p.subject || '').trim(),
      topic: String(p.topic || '').trim(),
      date: validDate || defaultDate || '',
      time: '19:00',
      dateAmbiguous: !validDate,
      timeAmbiguous: true,
      priority: 'MEDIUM',
      tag: '#STUDY',
      reminder: '15m',
      notes: '',
    };
  }

  return null;
}

function readAccountChatCache(ownerId) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${CHAT_CACHE_PREFIX}${ownerId || 'anon'}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeAccountChatCache(ownerId, state) {
  try {
    if (typeof localStorage === 'undefined') return;
    const safeMessages = (state.messages || []).slice(-MAX_LOCAL_MESSAGES);
    localStorage.setItem(
      `${CHAT_CACHE_PREFIX}${ownerId || 'anon'}`,
      JSON.stringify({
        mode: state.mode,
        learningProfile: state.learningProfile,
        confirmedActions: (state.confirmedActions || []).slice(-12),
        messages: safeMessages,
      })
    );
  } catch {}
}

/**
 * Shared application-level chat store consumed by ChatDesk (Phase 1)
 * and the future floating KAI-01 companion (Phase 6).
 */
export function useSharedKairoChat({
  authUserId = 'anon',
  activeDeskTab = 'workspace',
  selectedDate = '',
  classroomItems = [],
  tasks = [],
} = {}) {
  const ownerKey = authUserId || 'anon';
  const [mode, setMode] = useState('coach'); // 'coach' (Sarvam 105B) | 'general' (Gemini/Groq)
  const [preferredProvider, setPreferredProvider] = useState('gemini');
  const [learningProfile, setLearningProfile] = useState(() => getDefaultLearningProfile());
  const [messages, setMessages] = useState(() => createInitialMessages('coach'));
  const [confirmedActions, setConfirmedActions] = useState([]);
  const [attachments] = useState([]); // Reserved for Phases 2 & 3 (Document AI & Saaras STT)
  const [isLoading, setIsLoading] = useState(false);
  const [pendingRequestId, setPendingRequestId] = useState(null);
  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [sarvamStatus, setSarvamStatus] = useState({
    provider: 'sarvam',
    model: 'sarvam-105b',
    mode: 'mock',
    enabled: true,
    budget: null,
  });

  const inFlightRef = useRef(false);
  const executedActionIdsRef = useRef(new Set());
  const prevOwnerRef = useRef(ownerKey);

  // Isolate chat state cleanly when account logs in/out or switches
  useEffect(() => {
    const cached = readAccountChatCache(ownerKey);
    if (cached && Array.isArray(cached.messages) && cached.messages.length > 0) {
      setMode(cached.mode === 'general' ? 'general' : 'coach');
      setLearningProfile({ ...getDefaultLearningProfile(), ...(cached.learningProfile || {}) });
      setMessages(cached.messages);
      const nextConfirmed = Array.isArray(cached.confirmedActions) ? cached.confirmedActions : [];
      setConfirmedActions(nextConfirmed);
      executedActionIdsRef.current = new Set(nextConfirmed.map((a) => a.actionId).filter(Boolean));
    } else if (prevOwnerRef.current !== ownerKey) {
      setMode('coach');
      setLearningProfile(getDefaultLearningProfile());
      setMessages(createInitialMessages('coach'));
      setConfirmedActions([]);
      executedActionIdsRef.current = new Set();
    }
    setError('');
    setLastFailedPrompt('');
    prevOwnerRef.current = ownerKey;
  }, [ownerKey]);

  // Persist account-scoped conversation snapshot
  useEffect(() => {
    writeAccountChatCache(ownerKey, {
      mode,
      learningProfile,
      confirmedActions,
      messages,
    });
  }, [ownerKey, mode, learningProfile, confirmedActions, messages]);

  const refreshSarvamStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/skill-coach', { method: 'GET' });
      if (!res.ok) return;
      const data = await res.json();
      setSarvamStatus(data);
    } catch {}
  }, []);

  const updateLearningProfile = useCallback((patch) => {
    setLearningProfile((prev) => ({ ...prev, ...patch }));
  }, []);

  const switchMode = useCallback((nextMode) => {
    const clean = nextMode === 'general' ? 'general' : 'coach';
    setMode(clean);
    setError('');
  }, []);

  const clearHistory = useCallback(() => {
    setLastFailedPrompt('');
    setError('');
    setMessages(createInitialMessages(mode));
  }, [mode]);

  const sendMessage = useCallback(
    async (rawText, { simulateState = '' } = {}) => {
      const prompt = String(rawText || '').trim();
      if (!prompt || inFlightRef.current) return;

      inFlightRef.current = true;
      setIsLoading(true);
      setError('');
      setLastFailedPrompt('');

      const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setPendingRequestId(reqId);

      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const userMsg = {
        id: `msg-user-${Date.now()}`,
        role: 'user',
        text: prompt,
        time: timeStr,
      };

      const nextMessages = [...messages, userMsg];
      setMessages(nextMessages);

      const historyTurns = nextMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.text }));

      try {
        const ctx = buildCompactLearningContext({
          activeDeskTab,
          selectedDate,
          tasks,
          classroomItems,
          learningProfile,
        });

        let accessToken = null;
        if (supabase) {
          try {
            const {
              data: { session },
            } = await supabase.auth.getSession();
            accessToken = session?.access_token || null;
          } catch {}
        }

        if (mode === 'coach') {
          const headers = { 'Content-Type': 'application/json' };
          if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

          const res = await fetch('/api/skill-coach', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              requestId: reqId,
              messages: historyTurns,
              contextData: ctx.compressedContext,
              learningProfile,
              confirmedActions,
              ...(simulateState ? { simulateState } : {}),
            }),
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            if (data.budgetSnapshot) {
              setSarvamStatus((prev) => ({ ...prev, budget: data.budgetSnapshot }));
            }
            throw new Error(data.error || `Skill Coach request failed (${res.status})`);
          }

          setSarvamStatus((prev) => ({
            ...prev,
            mode: data.mode || prev.mode,
            model: data.model || prev.model,
            budget: data.budgetSnapshot || prev.budget,
          }));

          setMessages((prev) => [
            ...prev,
            {
              id: `msg-coach-${Date.now()}`,
              role: 'assistant',
              text: data.reply || 'Response received.',
              usedProvider: 'sarvam',
              model: data.model || 'sarvam-105b',
              providerMode: data.mode || 'mock',
              proposals: Array.isArray(data.proposals) ? data.proposals : [],
              usage: data.usage || null,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          sound.playClick?.();
        } else {
          // General KAIRO AI (Gemini / Groq failover; tool calls become confirmation proposals)
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messages: historyTurns,
              contextData: ctx.compressedContext,
              preferredProvider,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || `AI request failed (${res.status})`);
          }

          const proposal = normalizeLegacyActionToProposal(data, selectedDate);
          const replyText =
            proposal
              ? `I prepared an action proposal below (${proposal.title}). Review or edit details and click Confirm to save.`
              : data.text || data.reply || 'No response received.';

          setMessages((prev) => [
            ...prev,
            {
              id: `msg-gen-${Date.now()}`,
              role: 'assistant',
              text: replyText,
              usedProvider: data.usedProvider || preferredProvider,
              fallbackTriggered: Boolean(data.fallbackTriggered),
              proposals: proposal ? [proposal] : [],
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          sound.playClick?.();
        }
      } catch (err) {
        const errMsg = err?.message || 'Unable to reach AI service right now.';
        setError(errMsg);
        setLastFailedPrompt(prompt);
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: 'error',
            text: errMsg,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } finally {
        inFlightRef.current = false;
        setPendingRequestId(null);
        setIsLoading(false);
      }
    },
    [
      messages,
      activeDeskTab,
      selectedDate,
      tasks,
      classroomItems,
      learningProfile,
      confirmedActions,
      mode,
      preferredProvider,
    ]
  );

  const updateProposalStatus = useCallback((actionId, updater) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (!Array.isArray(m.proposals) || m.proposals.length === 0) return m;
        return {
          ...m,
          proposals: m.proposals.map((p) => (p.actionId === actionId ? updater(p) : p)),
        };
      })
    );
  }, []);

  const confirmProposal = useCallback(
    async (proposal, editedValues = {}) => {
      if (!proposal?.actionId) return { ok: false, error: 'Missing action ID.' };
      if (
        proposal.status === 'confirmed' ||
        executedActionIdsRef.current.has(proposal.actionId)
      ) {
        return { ok: false, error: 'This action has already been confirmed.' };
      }

      const merged = { ...proposal, ...editedValues };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(merged.date || ''))) {
        return {
          ok: false,
          error: 'Select a valid target date (YYYY-MM-DD) before confirming.',
        };
      }

      executedActionIdsRef.current.add(proposal.actionId);

      try {
        // Server-side idempotency guard when signed in with Supabase
        if (supabase) {
          try {
            const {
              data: { session },
            } = await supabase.auth.getSession();
            if (session?.access_token) {
              const idempRes = await fetch('/api/skill-coach', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({
                  intent: 'record_action',
                  actionId: proposal.actionId,
                  actionType: merged.actionType,
                }),
              });
              if (idempRes.status === 409) {
                throw new Error('Action already executed previously.');
              }
            }
          } catch (idempErr) {
            if (/already executed/i.test(idempErr?.message || '')) throw idempErr;
          }
        }

        if (merged.actionType === 'schedule_topic') {
          const matched = findMatchingClassroomItem(
            classroomItems,
            merged.subject,
            merged.topic || merged.title
          );
          if (!matched) {
            throw new Error(
              `Could not find topic "${merged.topic || merged.title}" in your Classroom list.`
            );
          }

          if (supabase) {
            const {
              data: { user },
            } = await supabase.auth.getUser();
            if (user?.id && matched.user_id && user.id !== matched.user_id) {
              throw new Error('Ownership mismatch: cannot update another user topic.');
            }
            if (user?.id) {
              const { error: updErr } = await supabase
                .from('classroom')
                .update({ scheduled_date: merged.date })
                .eq('id', matched.id)
                .eq('user_id', user.id);
              if (updErr) throw new Error(updErr.message);
            }
          }

          const updatedClassroom = (classroomItems || []).map((item) =>
            item.id === matched.id ? { ...item, scheduled_date: merged.date } : item
          );
          try {
            localStorage.setItem(CLASSROOM_STORAGE_KEY, JSON.stringify(updatedClassroom));
            window.dispatchEvent(
              new CustomEvent('retrocal_classroom_updated', { detail: updatedClassroom })
            );
          } catch {}

          updateProposalStatus(proposal.actionId, (p) => ({
            ...p,
            ...merged,
            status: 'confirmed',
            confirmedAt: new Date().toISOString(),
          }));
          setConfirmedActions((prev) => [
            ...prev.slice(-11),
            {
              actionId: proposal.actionId,
              actionType: 'schedule_topic',
              topic: matched.topic,
              date: merged.date,
            },
          ]);
          sound.playComplete?.();
          return { ok: true, resultLabel: `Scheduled "${matched.topic}" on ${merged.date}` };
        }

        // Default: create_task via unified storage.addTask() so Task Desk & Calendar sync immediately
        const created = await storage.addTask({
          title: String(merged.title || 'Study Task').trim(),
          date: merged.date,
          time: merged.time || '10:00',
          priority: ['HIGH', 'MEDIUM', 'LOW'].includes(merged.priority)
            ? merged.priority
            : 'MEDIUM',
          tag: normalizeTag(merged.tag || '#STUDY'),
          notes: String(merged.notes || '').trim(),
          reminder: merged.reminder || '15m',
          completed: false,
        });

        updateProposalStatus(proposal.actionId, (p) => ({
          ...p,
          ...merged,
          status: 'confirmed',
          confirmedTaskId: created?.id || null,
          confirmedAt: new Date().toISOString(),
        }));
        setConfirmedActions((prev) => [
          ...prev.slice(-11),
          {
            actionId: proposal.actionId,
            actionType: 'create_task',
            title: created?.title || merged.title,
            date: merged.date,
          },
        ]);
        sound.playComplete?.();
        return {
          ok: true,
          resultLabel: `Created "${created?.title || merged.title}" on ${merged.date}`,
        };
      } catch (err) {
        executedActionIdsRef.current.delete(proposal.actionId);
        return { ok: false, error: err?.message || 'Unable to confirm action.' };
      }
    },
    [classroomItems, updateProposalStatus]
  );

  const cancelProposal = useCallback(
    (actionId) => {
      if (!actionId) return;
      sound.playClick?.();
      updateProposalStatus(actionId, (p) => ({
        ...p,
        status: 'cancelled',
      }));
    },
    [updateProposalStatus]
  );

  const compactStats = buildCompactLearningContext({
    activeDeskTab,
    selectedDate,
    tasks,
    classroomItems,
    learningProfile,
  }).stats;

  return {
    mode,
    switchMode,
    preferredProvider,
    setPreferredProvider,
    learningProfile,
    updateLearningProfile,
    messages,
    confirmedActions,
    attachments,
    isLoading,
    pendingRequestId,
    error,
    lastFailedPrompt,
    sarvamStatus,
    compactStats,
    refreshSarvamStatus,
    sendMessage,
    confirmProposal,
    cancelProposal,
    clearHistory,
  };
}
