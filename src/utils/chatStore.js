import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase, storage, normalizeTag } from './storage.js';
import { sound } from './audio.js';
import { emitAuthPrompt } from './authGuard.js';
import {
  CLIENT_MAX_PDF_PAGES,
  extractPdfPageRange,
  inspectPdfFile,
} from './pdfClient.js';
import { computeEvidenceBasedProgress } from './skillCoachAnalytics.js';
import { emitKaiAchievement } from './kaiBehavior.js';
import {
  buildConfirmedLearningPlanPayload,
  scheduleLearningPlanMilestones,
} from './learningPlanScheduler.js';
import { createLearningPlanAtomically } from './taskSeries.js';

const CLASSROOM_STORAGE_KEY = 'retrocal_classroom_v1';
const CHAT_CACHE_PREFIX = 'kairo_shared_chat_v1_';
const MAX_LOCAL_MESSAGES = 30;
const MAX_CONTEXT_CHARS = 2600;
const MAX_DOC_EXCERPT_CHARS = 850;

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

export function buildRelevantDocumentExcerpts(activeDocument, queryText = '') {
  if (!activeDocument || !Array.isArray(activeDocument.pageTexts) || activeDocument.pageTexts.length === 0) {
    return '';
  }

  const terms = String(queryText || '')
    .toLowerCase()
    .split(/[^a-z0-9\u0D00-\u0D7F]+/)
    .filter((w) => w.length >= 3);

  const scored = activeDocument.pageTexts.map((pg, idx) => {
    const txt = String(pg?.text || '');
    const lower = txt.toLowerCase();
    let score = idx === 0 ? 1 : 0;
    for (const t of terms) {
      if (lower.includes(t)) score += 3;
    }
    return { pg, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 2);

  const chunk = picked
    .map(
      ({ pg }) =>
        `[DOC · ${activeDocument.filename} · Page ${pg.pageNum}${pg.partial ? ' (Partial)' : ''}]:\n${String(
          pg.text || ''
        ).slice(0, 380)}`
    )
    .join('\n');

  return chunk.slice(0, MAX_DOC_EXCERPT_CHARS);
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
  activeDocument = null,
  queryText = '',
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

  const docExcerpts = buildRelevantDocumentExcerpts(activeDocument, queryText);

  const raw = [
    `Active Desk: ${activeDeskTab} | Selected Date: ${targetDate}`,
    '[UPCOMING PENDING TASKS (MAX 8)]:',
    taskLines,
    '[RELEVANT UNLEARNED TOPICS (MAX 6)]:',
    topicLines,
    ...(docExcerpts ? ['[BOUNDED UPLOADED SYLLABUS EXCERPTS]:', docExcerpts] : []),
  ].join('\n');

  const trimmed = raw.length > MAX_CONTEXT_CHARS ? raw.slice(0, MAX_CONTEXT_CHARS) : raw;
  return {
    compressedContext: trimmed,
    stats: {
      tasks: pendingTasks.length,
      subjects: new Set((classroomItems || []).map((c) => c.subject).filter(Boolean)).size,
      relevantTopics: relevantTopics.slice(0, 6).length,
      hasDoc: Boolean(activeDocument),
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
        quizAttempts: (state.quizAttempts || []).slice(0, 20),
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
  syllabusItems = [],
  tasks = [],
  googleEvents = [],
  taskSeries = [],
  onTaskSeriesChange = null,
  onClassroomImported = null,
  onOpenPlanInTaskDesk = null,
} = {}) {
  const ownerKey = authUserId || 'anon';
  const [mode, setMode] = useState('coach'); // 'coach' (Sarvam 105B) | 'general' (Gemini/Groq)
  const [preferredProvider, setPreferredProvider] = useState('gemini');
  const [learningProfile, setLearningProfile] = useState(() => getDefaultLearningProfile());
  const [messages, setMessages] = useState(() => createInitialMessages('coach'));
  const [confirmedActions, setConfirmedActions] = useState([]);
  const [quizAttempts, setQuizAttempts] = useState([]);
  const [attachedPdf, setAttachedPdf] = useState(null); // { filename, fileSize, pageCount, startPage, endPage, needsPageSelection, file }
  const [activeDocument, setActiveDocument] = useState(null); // { jobId, filename, pageCount, pageTexts, importedSubject }
  const [docJobState, setDocJobState] = useState({
    job: null,
    stage: 'idle', // 'idle' | 'uploading' | 'polling' | 'organizing' | 'ready' | 'error'
    progressPct: 0,
    error: '',
    curriculum: null,
    previewOpen: false,
  });
  const [kaiState, setKaiState] = useState('idle'); // 'idle' | 'recording' | 'listening' | 'transcribing' | 'thinking' | 'responding' | 'success' | 'error'
  const [voiceState, setVoiceState] = useState({
    status: 'idle', // 'idle' | 'transcribing' | 'review' | 'error'
    transcript: '',
    detectedLanguage: null,
    sttMode: 'transcribe',
    model: 'saaras:v4',
    mode: 'mock',
    requestId: null,
    audioSeconds: 0,
    duplicate: false,
    error: '',
  });
  const [isLoading, setIsLoading] = useState(false);
  const [pendingRequestId, setPendingRequestId] = useState(null);
  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [sarvamStatus, setSarvamStatus] = useState({
    provider: 'sarvam',
    model: 'sarvam-105b',
    mode: 'syncing',
    enabled: true,
    budget: null,
  });

  const inFlightRef = useRef(false);
  const docCancelRef = useRef(false);
  const docAbortRef = useRef(null);
  const executedActionIdsRef = useRef(new Set());
  const generateLearningPlanRef = useRef(null);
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
      setQuizAttempts(Array.isArray(cached.quizAttempts) ? cached.quizAttempts : []);
      executedActionIdsRef.current = new Set(nextConfirmed.map((a) => a.actionId).filter(Boolean));
    } else if (prevOwnerRef.current !== ownerKey) {
      setMode('coach');
      setLearningProfile(getDefaultLearningProfile());
      setMessages(createInitialMessages('coach'));
      setConfirmedActions([]);
      setQuizAttempts([]);
      setAttachedPdf(null);
      setActiveDocument(null);
      setDocJobState({
        job: null,
        stage: 'idle',
        progressPct: 0,
        error: '',
        curriculum: null,
        previewOpen: false,
      });
      setVoiceState({
        status: 'idle',
        transcript: '',
        detectedLanguage: null,
        sttMode: 'transcribe',
        model: 'saaras:v4',
        mode: 'mock',
        requestId: null,
        audioSeconds: 0,
        duplicate: false,
        error: '',
      });
      setKaiState('idle');
      executedActionIdsRef.current = new Set();
    }
    setError('');
    setLastFailedPrompt('');
    prevOwnerRef.current = ownerKey;
  }, [ownerKey]);

  // Hydrate persisted learning profile & quiz attempts from Supabase when signed in
  useEffect(() => {
    if (!supabase || !authUserId || authUserId === 'anon') return;
    let active = true;
    (async () => {
      try {
        const [{ data: prof }, { data: attempts }] = await Promise.all([
          supabase
            .from('skill_learning_profiles')
            .select('*')
            .eq('user_id', authUserId)
            .maybeSingle(),
          supabase
            .from('skill_quiz_attempts')
            .select('*')
            .eq('user_id', authUserId)
            .order('created_at', { ascending: false })
            .limit(20),
        ]);
        if (!active) return;
        if (prof) {
          setLearningProfile((prev) => ({
            ...prev,
            subject: prof.subject || prev.subject,
            level: prof.level || prev.level,
            objective: prof.objective || prev.objective,
            language: prof.language || prev.language,
            dailyMinutes: prof.daily_minutes || prev.dailyMinutes,
            timezone: prof.timezone || prev.timezone,
          }));
        }
        if (Array.isArray(attempts) && attempts.length > 0) {
          setQuizAttempts(
            attempts.map((a) => ({
              id: a.id,
              subject: a.subject,
              topic: a.topic,
              mode: a.mode,
              scorePct: a.score_pct,
              correctCount: a.correct_count,
              totalQuestions: a.total_questions,
              weakConcepts: a.weak_concepts || [],
              questionResults: a.question_results || [],
              feedback: a.feedback || '',
              createdAt: a.created_at,
            }))
          );
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, [authUserId]);

  // Persist account-scoped conversation snapshot
  useEffect(() => {
    writeAccountChatCache(ownerKey, {
      mode,
      learningProfile,
      confirmedActions,
      quizAttempts,
      messages,
    });
  }, [ownerKey, mode, learningProfile, confirmedActions, quizAttempts, messages]);

  const refreshSarvamStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/skill-coach', { method: 'GET' });
      if (!res.ok) return;
      const data = await res.json();
      setSarvamStatus(data);
    } catch {}
  }, []);

  useEffect(() => {
    refreshSarvamStatus();
  }, [refreshSarvamStatus]);

  const updateLearningProfile = useCallback((patch) => {
    setLearningProfile((prev) => {
      const next = { ...prev, ...patch };
      if (supabase && authUserId && authUserId !== 'anon') {
        supabase.auth
          .getSession()
          .then(({ data }) => {
            const token = data?.session?.access_token;
            if (!token) return;
            fetch('/api/skill-coach', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                intent: 'save_profile',
                learningProfile: next,
              }),
            }).catch(() => {});
          })
          .catch(() => {});
      }
      return next;
    });
  }, [authUserId]);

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

  const getAuthToken = async () => {
    if (!supabase) return null;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      return session?.access_token || null;
    } catch {
      return null;
    }
  };

  const requireSignedInToken = useCallback(
    async (actionLabel = 'use KAIRO AI') => {
      if (!supabase || !authUserId || authUserId === 'anon') {
        emitAuthPrompt(actionLabel);
        return null;
      }
      const token = await getAuthToken();
      if (!token) {
        emitAuthPrompt(actionLabel);
        return null;
      }
      return token;
    },
    [authUserId]
  );

  const sendMessage = useCallback(
    async (rawText, { simulateState = '' } = {}) => {
      const prompt = String(rawText || '').trim();
      if (!prompt || inFlightRef.current) return;

      const verifiedToken = await requireSignedInToken('ask KAIRO AI or Skill Coach');
      if (!verifiedToken) {
        setError('Sign in required to send prompts to KAIRO AI.');
        return;
      }

      // Natural-language multi-day learning plan routing (Skill Coach mode -> structured editable plan preview)
      if (
        mode === 'coach' &&
        !simulateState &&
        /\b(learning plan|study plan|revision plan|create a .* plan|teach me .* in \d+\s+days|prepare for my .* exam|schedule .* every evening|improve .* weak topics)\b/i.test(
          prompt
        ) &&
        typeof generateLearningPlanRef.current === 'function'
      ) {
        const lower = prompt.toLowerCase();
        const planConfig = {};
        if (/\bevening\b/.test(lower)) planConfig.preferredTime = '19:00';
        else if (/\bmorning\b/.test(lower)) planConfig.preferredTime = '08:00';
        if (/\b(one|1)\s*hour\b/.test(lower)) planConfig.dailyMinutes = 60;
        else {
          const minMatch = lower.match(/\b(\d{2,3})\s*min/);
          if (minMatch) planConfig.dailyMinutes = Math.max(15, Math.min(240, Number(minMatch[1])));
        }
        const dayMatch = lower.match(/\b(seven|7|\d{1,2})[- ]day/);
        const inDaysMatch = lower.match(/\bin\s+(\d{1,2})\s+days\b/);
        const spanDays = inDaysMatch
          ? Number(inDaysMatch[1])
          : dayMatch
            ? dayMatch[1] === 'seven'
              ? 7
              : Number(dayMatch[1])
            : 0;
        if (spanDays >= 2 && spanDays <= 90) {
          planConfig.targetDate = new Date(Date.now() + spanDays * 86400_000)
            .toISOString()
            .split('T')[0];
        }
        return await generateLearningPlanRef.current({ goalPrompt: prompt, planConfig });
      }

      inFlightRef.current = true;
      setIsLoading(true);
      setKaiState('thinking');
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
          activeDocument,
          queryText: prompt,
        });

        const accessToken = verifiedToken;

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
          setKaiState('responding');
          setTimeout(() => setKaiState((curr) => (curr === 'responding' ? 'idle' : curr)), 1200);
          sound.playClick?.();
        } else {
          // General KAIRO AI (Gemini / Groq failover; tool calls become confirmation proposals)
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: JSON.stringify({
              messages: historyTurns,
              contextData: ctx.compressedContext,
              preferredProvider,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            if (res.status === 401) emitAuthPrompt('use KAIRO AI');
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
          setKaiState('responding');
          setTimeout(() => setKaiState((curr) => (curr === 'responding' ? 'idle' : curr)), 1200);
          sound.playClick?.();
        }
      } catch (err) {
        const errMsg = err?.message || 'Unable to reach AI service right now.';
        setError(errMsg);
        setKaiState('error');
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
      activeDocument,
      mode,
      preferredProvider,
    ]
  );

  // ── Phase 2 Document Intelligence Actions ──────────────────────────────────
  const selectPdfAttachment = useCallback(
    async (file) => {
      if (!file) return;
      const token = await requireSignedInToken('attach and extract syllabus PDFs');
      if (!token) {
        setDocJobState((prev) => ({
          ...prev,
          stage: 'error',
          error: 'Sign in required before attaching or uploading syllabus PDFs.',
        }));
        return;
      }
      setDocJobState((prev) => ({ ...prev, error: '', stage: 'idle', progressPct: 0 }));
      const info = await inspectPdfFile(file);
      if (!info.valid) {
        setAttachedPdf(null);
        setDocJobState((prev) => ({ ...prev, stage: 'error', error: info.error }));
        return;
      }
      setAttachedPdf({
        file,
        filename: info.filename,
        fileSize: info.sizeBytes,
        pageCount: info.pageCount,
        startPage: info.defaultStartPage,
        endPage: info.defaultEndPage,
        needsPageSelection: info.needsPageSelection,
      });
      sound.playClick?.();
    },
    [requireSignedInToken]
  );

  const updatePdfPageRange = useCallback((startPage, endPage) => {
    setAttachedPdf((prev) => {
      if (!prev) return null;
      const total = prev.pageCount || 1;
      const s = Math.max(1, Math.min(total, Math.trunc(Number(startPage) || 1)));
      const rawE = Math.max(s, Math.min(total, Math.trunc(Number(endPage) || s)));
      const clampedE = Math.min(rawE, s + CLIENT_MAX_PDF_PAGES - 1);
      return { ...prev, startPage: s, endPage: clampedE };
    });
  }, []);

  const removePdfAttachment = useCallback(() => {
    docCancelRef.current = true;
    docAbortRef.current?.abort();
    setAttachedPdf(null);
    setDocJobState({
      job: null,
      stage: 'idle',
      progressPct: 0,
      error: '',
      curriculum: null,
      previewOpen: false,
    });
  }, []);

  const cancelPdfExtraction = useCallback(() => {
    docCancelRef.current = true;
    docAbortRef.current?.abort();
    setDocJobState((prev) => ({
      ...prev,
      stage: 'idle',
      progressPct: 0,
      error: 'Extraction cancelled by user.',
    }));
  }, []);

  const startPdfExtractionAndOrganize = useCallback(
    async ({ simulateScenario = '' } = {}) => {
      if (!attachedPdf?.file) return { ok: false, error: 'Attach a PDF document first.' };
      if (['uploading', 'polling', 'organizing'].includes(docJobState.stage)) {
        return { ok: false, error: 'An extraction job is already running.' };
      }

      docCancelRef.current = false;
      const controller = new AbortController();
      docAbortRef.current = controller;

      setDocJobState({
        job: null,
        stage: 'uploading',
        progressPct: 15,
        error: '',
        curriculum: null,
        previewOpen: false,
      });

      try {
        const sliced = await extractPdfPageRange(
          attachedPdf.file,
          attachedPdf.startPage,
          attachedPdf.endPage
        );
        if (docCancelRef.current) return { ok: false, cancelled: true };

        setDocJobState((prev) => ({ ...prev, stage: 'uploading', progressPct: 30 }));

        const token = await getAuthToken();
        const form = new FormData();
        form.append('file', sliced.blob, attachedPdf.filename);
        form.append('filename', attachedPdf.filename);
        form.append('language', learningProfile.language === 'ml' ? 'ml-IN' : 'en-IN');
        form.append('selected_pages', sliced.selectedPagesLabel);
        form.append('original_page_count', String(sliced.originalPageCount));
        if (simulateScenario) form.append('simulate_scenario', simulateScenario);

        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;

        const submitRes = await fetch('/api/doc-ai/jobs', {
          method: 'POST',
          headers,
          body: form,
          signal: controller.signal,
        });
        const submitJson = await submitRes.json().catch(() => ({}));
        if (!submitRes.ok) {
          if (submitJson.budgetSnapshot) {
            setSarvamStatus((prev) => ({ ...prev, budget: submitJson.budgetSnapshot }));
          }
          throw new Error(submitJson.error || `Document upload failed (${submitRes.status})`);
        }

        let currentJob = submitJson.job;
        let cacheHit = Boolean(submitJson.cacheHit);

        setDocJobState((prev) => ({
          ...prev,
          job: currentJob,
          stage: 'polling',
          progressPct: cacheHit ? 75 : 48,
        }));

        // Bounded polling until job reaches terminal status (0 new extraction charges)
        let polls = 0;
        while (
          currentJob &&
          !['completed', 'partially_completed', 'failed', 'rejected'].includes(currentJob.status) &&
          polls < 20
        ) {
          if (docCancelRef.current) return { ok: false, cancelled: true };
          await new Promise((r) => setTimeout(r, currentJob.mode === 'mock' ? 250 : 1600));
          if (docCancelRef.current) return { ok: false, cancelled: true };
          polls += 1;

          const pollRes = await fetch(`/api/doc-ai/jobs?jobId=${encodeURIComponent(currentJob.id)}`, {
            method: 'GET',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            signal: controller.signal,
          });
          const pollJson = await pollRes.json().catch(() => ({}));
          if (!pollRes.ok) {
            throw new Error(pollJson.error || `Extraction failed (${pollRes.status})`);
          }
          currentJob = pollJson.job;
          cacheHit = cacheHit || Boolean(pollJson.cacheHit);
          setDocJobState((prev) => ({
            ...prev,
            job: currentJob,
            progressPct: Math.min(78, 48 + polls * 6),
          }));
        }

        if (!currentJob || !['completed', 'partially_completed'].includes(currentJob.status)) {
          throw new Error(currentJob?.errorMessage || 'Document extraction did not finish.');
        }

        if (docCancelRef.current) return { ok: false, cancelled: true };
        setDocJobState((prev) => ({ ...prev, stage: 'organizing', progressPct: 84 }));

        const orgRes = await fetch('/api/doc-ai/organize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            jobId: currentJob.id,
            subjectHint: learningProfile.subject || '',
            simulateScenario,
            existingClassroomRows: (classroomItems || []).map((c) => ({
              id: c.id,
              subject: c.subject,
              module_name: c.module_name,
              topic: c.topic,
            })),
          }),
          signal: controller.signal,
        });
        const orgJson = await orgRes.json().catch(() => ({}));
        if (!orgRes.ok) {
          throw new Error(orgJson.error || `Curriculum organization failed (${orgRes.status})`);
        }

        if (orgJson.budgetSnapshot) {
          setSarvamStatus((prev) => ({ ...prev, budget: orgJson.budgetSnapshot }));
        }

        const completedDoc = {
          jobId: currentJob.id,
          filename: currentJob.filename,
          pageCount: currentJob.processedPageCount,
          pageTexts: currentJob.pageTexts || [],
          warnings: orgJson.curriculum?.warnings || currentJob.warnings || [],
          cacheHit: cacheHit || Boolean(orgJson.cacheHit),
        };
        setActiveDocument(completedDoc);

        const jobWithCache = { ...currentJob, cacheHit: completedDoc.cacheHit };
        setDocJobState({
          job: jobWithCache,
          stage: 'ready',
          progressPct: 100,
          error: '',
          curriculum: orgJson.curriculum,
          previewOpen: true,
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `msg-doc-ready-${Date.now()}`,
            role: 'system',
            text: `Extracted ${currentJob.processedPageCount} page(s) from "${currentJob.filename}" (${
              completedDoc.cacheHit ? 'CACHED · 0 extra credits' : String(currentJob.mode || 'mock').toUpperCase()
            }). Review subjects/topics in the Curriculum Preview before importing.`,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);

        sound.playComplete?.();
        return { ok: true, job: jobWithCache, curriculum: orgJson.curriculum };
      } catch (err) {
        if (docCancelRef.current || err?.name === 'AbortError') {
          return { ok: false, cancelled: true };
        }
        const msg = err?.message || 'Unable to extract syllabus document.';
        setDocJobState((prev) => ({
          ...prev,
          stage: 'error',
          progressPct: 0,
          error: msg,
        }));
        return { ok: false, error: msg };
      }
    },
    [attachedPdf, docJobState.stage, learningProfile, classroomItems]
  );

  const setDocPreviewOpen = useCallback((isOpen) => {
    setDocJobState((prev) => ({ ...prev, previewOpen: Boolean(isOpen) }));
  }, []);

  const confirmCurriculumImport = useCallback(
    async (editedCurriculum, { importId, skippedDuplicates = 0, simulateScenario = '' } = {}) => {
      const token = await getAuthToken();
      const maxOrder = (classroomItems || []).reduce(
        (max, item) =>
          typeof item.sort_order === 'number' && Number.isFinite(item.sort_order)
            ? Math.max(max, item.sort_order)
            : max,
        0
      );
      const startingOrder = Math.max(maxOrder + 1, (classroomItems || []).length + 1);

      const res = await fetch('/api/doc-ai/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          jobId: docJobState.job?.id || null,
          importId,
          startingOrder,
          skippedDuplicates,
          curriculum: editedCurriculum,
          simulateScenario,
        }),
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: payload.error || `Import failed (${res.status})` };
      }

      let finalNewRows = payload.rows || [];
      let cloudWritten = Boolean(payload.cloudWritten);

      // If server didn't write directly (e.g. SUPABASE_SERVICE_ROLE_KEY unset locally),
      // use the authenticated browser Supabase client for real cloud persistence!
      if (!cloudWritten && supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user?.id) {
          const rowsWithOwner = finalNewRows.map((r) => ({ ...r, user_id: user.id }));
          const { data: inserted, error: insErr } = await supabase
            .from('classroom')
            .insert(rowsWithOwner)
            .select();
          if (insErr) {
            return {
              ok: false,
              error: `Classroom database insert failed: ${insErr.message}`,
            };
          }
          finalNewRows = inserted || rowsWithOwner;
          cloudWritten = true;
        }
      }

      const nextClassroom = [...(classroomItems || []), ...finalNewRows];
      try {
        localStorage.setItem(CLASSROOM_STORAGE_KEY, JSON.stringify(nextClassroom));
        window.dispatchEvent(
          new CustomEvent('retrocal_classroom_updated', { detail: nextClassroom })
        );
      } catch {}

      onClassroomImported?.(nextClassroom, finalNewRows[0]?.subject || '');

      const subjectLabel = finalNewRows[0]?.subject || 'Imported Course';
      setActiveDocument((prev) =>
        prev ? { ...prev, importedSubject: subjectLabel } : prev
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-doc-imported-${Date.now()}`,
          role: 'system',
          text: `Classroom import confirmed: added ${finalNewRows.length} topic(s) into "${subjectLabel}". Existing progress & scheduled dates were preserved.`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);

      return {
        ok: true,
        insertedCount: finalNewRows.length,
        cloudWritten,
        subject: subjectLabel,
      };
    },
    [classroomItems, docJobState.job, onClassroomImported]
  );

  const deleteActiveDocument = useCallback(async () => {
    const jobId = activeDocument?.jobId || docJobState.job?.id;
    if (jobId) {
      const token = await getAuthToken();
      await fetch(`/api/doc-ai/jobs?jobId=${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).catch(() => {});
    }
    setActiveDocument(null);
    setAttachedPdf(null);
    setDocJobState({
      job: null,
      stage: 'idle',
      progressPct: 0,
      error: '',
      curriculum: null,
      previewOpen: false,
    });
  }, [activeDocument, docJobState.job]);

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
        setKaiState('success');
        setTimeout(() => setKaiState((curr) => (curr === 'success' ? 'idle' : curr)), 1500);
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

  // ── Phase 3 Multilingual Voice Intelligence (Saaras v4) ────────────────────
  const voiceReqCounterRef = useRef(0);

  const setVoiceActivityState = useCallback((nextKaiState) => {
    setKaiState(nextKaiState);
  }, []);

  const clearVoiceTranscript = useCallback(() => {
    setVoiceState((prev) => ({
      ...prev,
      status: 'idle',
      transcript: '',
      detectedLanguage: null,
      sttMode: 'transcribe',
      model: 'saaras:v4',
      mode: sarvamStatus.mode || prev.mode || 'live',
      requestId: null,
      audioSeconds: 0,
      duplicate: false,
      error: '',
    }));
    setKaiState((curr) => (['recording', 'listening', 'transcribing', 'error'].includes(curr) ? 'idle' : curr));
  }, [sarvamStatus.mode]);

  const updateVoiceTranscript = useCallback((nextText) => {
    setVoiceState((prev) => ({ ...prev, transcript: String(nextText ?? '') }));
  }, []);

  const transcribeVoiceBlob = useCallback(
    async ({ blob, mimeType = 'audio/webm', simulateScenario = '' } = {}) => {
      if (!blob) return { ok: false, error: 'No audio recording captured.' };
      if (voiceState.status === 'transcribing') {
        return { ok: false, error: 'Transcription already in progress.' };
      }

      const token = await requireSignedInToken('transcribe voice questions');
      if (!token) {
        const msg = 'Sign in required before recording or transcribing voice questions.';
        setVoiceState((prev) => ({ ...prev, status: 'error', error: msg }));
        setKaiState('error');
        return { ok: false, error: msg };
      }

      voiceReqCounterRef.current += 1;
      const reqId = `stt_${Date.now()}_${voiceReqCounterRef.current}`;

      setVoiceState((prev) => ({
        ...prev,
        status: 'transcribing',
        error: '',
        requestId: reqId,
      }));
      setKaiState('transcribing');

      try {
        const form = new FormData();
        const ext = String(mimeType || '').includes('mp4')
          ? 'mp4'
          : String(mimeType || '').includes('ogg')
            ? 'ogg'
            : String(mimeType || '').includes('wav')
              ? 'wav'
              : 'webm';
        form.append('file', blob, `voice-question.${ext}`);
        form.append('mime_type', mimeType || 'audio/webm');
        form.append('language', learningProfile.language || 'en');
        form.append('subject_hint', learningProfile.subject || '');
        form.append('request_id', reqId);
        if (simulateScenario) form.append('simulate_scenario', simulateScenario);

        const res = await fetch('/api/sarvam/stt', {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
        const data = await res.json().catch(() => ({}));

        if (data.budgetSnapshot) {
          setSarvamStatus((prev) => ({ ...prev, budget: data.budgetSnapshot }));
        }

        if (!res.ok) {
          const errMsg = data.error || `Speech transcription failed (${res.status})`;
          setVoiceState((prev) => ({
            ...prev,
            status: 'error',
            transcript: '',
            mode: data.mode || sarvamStatus.mode || prev.mode,
            error: errMsg,
          }));
          setKaiState('error');
          return { ok: false, error: errMsg };
        }

        setVoiceState({
          status: 'review',
          transcript: data.transcript || '',
          detectedLanguage: data.detectedLanguage || null,
          sttMode: data.sttMode || 'transcribe',
          model: data.model || 'saaras:v4',
          mode: data.mode || 'mock',
          requestId: data.requestId || reqId,
          audioSeconds: data.usage?.audioSeconds || data.audioSeconds || 1,
          duplicate: Boolean(data.duplicate),
          error: '',
        });
        setKaiState('idle');
        sound.playClick?.();
        return { ok: true, transcript: data.transcript };
      } catch (err) {
        const msg = err?.message || 'Unable to transcribe audio recording.';
        setVoiceState((prev) => ({
          ...prev,
          status: 'error',
          error: msg,
        }));
        setKaiState('error');
        return { ok: false, error: msg };
      }
    },
    [voiceState.status, learningProfile.language, learningProfile.subject]
  );

  const confirmAndSendVoiceTranscript = useCallback(
    async (explicitText = null) => {
      const text = String(explicitText ?? voiceState.transcript ?? '').trim();
      if (!text) return { ok: false, error: 'Transcript is empty.' };
      clearVoiceTranscript();
      await sendMessage(text);
      return { ok: true };
    },
    [voiceState.transcript, clearVoiceTranscript, sendMessage]
  );

  // ── Phase 4 Intelligent Quiz, Evaluation & Weakness Progress Actions ───────
  const coachAnalytics = computeEvidenceBasedProgress({
    classroomItems,
    syllabusItems,
    quizAttempts,
    subjectFilter: learningProfile.subject,
  });

  const generatePracticeQuiz = useCallback(
    async ({ topic = '', questionCount = 3 } = {}) => {
      if (inFlightRef.current) return { ok: false, error: 'Request already in progress.' };
      const token = await requireSignedInToken('generate practice quizzes');
      if (!token) {
        return { ok: false, error: 'Sign in required to generate AI practice quizzes.' };
      }
      inFlightRef.current = true;
      setIsLoading(true);
      setKaiState('thinking');
      setError('');

      const reqId = `quizreq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const focusTopic =
        topic ||
        coachAnalytics.weakConcepts[0]?.concept ||
        learningProfile.objective ||
        learningProfile.subject ||
        'Core Concepts';

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-user-quiz-${Date.now()}`,
          role: 'user',
          text: `Generate a ${questionCount}-question practice quiz on "${focusTopic}"`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);

      try {
        const ctx = buildCompactLearningContext({
          activeDeskTab,
          selectedDate,
          tasks,
          classroomItems,
          learningProfile,
          activeDocument,
          queryText: focusTopic,
        });
        const token = await getAuthToken();

        const res = await fetch('/api/skill-coach', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            intent: 'generate_quiz',
            requestId: reqId,
            topic: focusTopic,
            questionCount,
            weakConcepts: coachAnalytics.weakConcepts.map((w) => w.concept),
            contextData: ctx.compressedContext,
            learningProfile,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Quiz generation failed (${res.status})`);
        }
        if (data.budgetSnapshot) {
          setSarvamStatus((prev) => ({
            ...prev,
            mode: data.mode || prev.mode,
            model: data.model || prev.model,
            budget: data.budgetSnapshot,
          }));
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `msg-quiz-${Date.now()}`,
            role: 'assistant',
            text: `Ready when you are! Complete this diagnostic quiz on **${data.quiz.topic}** to track mastery & surface weak concepts.`,
            usedProvider: 'sarvam',
            model: data.model || 'sarvam-105b',
            providerMode: data.mode || 'mock',
            quiz: data.quiz,
            quizEvaluation: null,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        setKaiState('responding');
        setTimeout(() => setKaiState((curr) => (curr === 'responding' ? 'idle' : curr)), 1200);
        sound.playClick?.();
        return { ok: true, quiz: data.quiz };
      } catch (err) {
        const msg = err?.message || 'Unable to generate quiz.';
        setError(msg);
        setKaiState('error');
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: 'error',
            text: msg,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return { ok: false, error: msg };
      } finally {
        inFlightRef.current = false;
        setIsLoading(false);
      }
    },
    [
      coachAnalytics.weakConcepts,
      learningProfile,
      activeDeskTab,
      selectedDate,
      tasks,
      classroomItems,
      activeDocument,
    ]
  );

  const submitQuizAttempt = useCallback(
    async ({ messageId, quiz, answers }) => {
      const token = await requireSignedInToken('evaluate quiz answers');
      if (!token) {
        return { ok: false, error: 'Sign in required to submit quizzes.' };
      }
      const reqId = `eval_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setKaiState('thinking');
      try {
        const res = await fetch('/api/skill-coach', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            intent: 'evaluate_quiz',
            requestId: reqId,
            quiz,
            answers,
            learningProfile,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Quiz evaluation failed (${res.status})`);
        }
        if (data.budgetSnapshot) {
          setSarvamStatus((prev) => ({ ...prev, budget: data.budgetSnapshot }));
        }

        const evalRec = data.evaluation;
        setQuizAttempts((prev) => [evalRec, ...prev].slice(0, 20));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId ? { ...m, quizEvaluation: evalRec } : m
          )
        );
        setKaiState(evalRec.scorePct >= 70 ? 'success' : 'responding');
        setTimeout(() => setKaiState((curr) => (curr === 'success' || curr === 'responding' ? 'idle' : curr)), 1400);
        if (evalRec.scorePct >= 70) {
          emitKaiAchievement({
            type: 'celebrate',
            reason: 'quiz_passed',
            dedupKey: `quiz:${messageId}`,
            major: evalRec.scorePct === 100,
          });
          sound.playComplete?.();
        } else {
          emitKaiAchievement({
            type: 'encouraging',
            reason: 'quiz_encouragement',
            dedupKey: `quiz:${messageId}`,
            major: false,
          });
        }
        return { ok: true, evaluation: evalRec };
      } catch (err) {
        setKaiState('error');
        return { ok: false, error: err?.message || 'Unable to grade quiz.' };
      }
    },
    [learningProfile]
  );

  const proposeRevisionTaskForConcept = useCallback(
    ({ subject = '', topic = '', reason = '' } = {}) => {
      const cleanTopic = String(topic || 'Core Concept').trim();
      const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const tomorrowIso = new Date(Date.now() + 86400_000).toLocaleDateString('en-CA', {
        timeZone: learningProfile.timezone || 'Asia/Kolkata',
      });

      const proposal = {
        actionId,
        actionType: 'create_task',
        status: 'pending',
        title: `Revise: ${cleanTopic}`,
        subject: String(subject || learningProfile.subject || '').trim(),
        topic: '',
        date: tomorrowIso,
        time: '19:00',
        dateAmbiguous: false,
        timeAmbiguous: false,
        priority: 'HIGH',
        tag: '#REVISION',
        reminder: '15m',
        notes: reason ? `Evidence: ${reason}` : 'Recommended revision session from KAI Skill Coach.',
      };

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-rev-prop-${Date.now()}`,
          role: 'assistant',
          usedProvider: 'sarvam',
          model: 'sarvam-105b',
          providerMode: sarvamStatus.mode || 'mock',
          text: `I prepared a revision task for **${cleanTopic}**. Adjust the date/time or click **Confirm** to add it to Task Desk & Calendar.`,
          proposals: [proposal],
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      sound.playClick?.();
    },
    [learningProfile.timezone, learningProfile.subject, sarvamStatus.mode]
  );

  // ── Phase 5 Personalized Learning Plan Generation & Local Preview Editing ─
  const generateLearningPlan = useCallback(
    async ({
      goalPrompt = '',
      planConfig = {},
      replaceMessageId = null,
    } = {}) => {
      if (inFlightRef.current) return { ok: false, error: 'Request already in progress.' };
      const token = await requireSignedInToken('generate personalized learning plans');
      if (!token) {
        return { ok: false, error: 'Sign in required to generate personalized learning plans.' };
      }
      const cleanGoal = String(
        goalPrompt || learningProfile.objective || learningProfile.subject || ''
      ).trim();
      if (!cleanGoal) {
        return { ok: false, error: 'Describe what you want to learn or revise first.' };
      }

      inFlightRef.current = true;
      setIsLoading(true);
      setKaiState('thinking');
      setError('');

      const reqId = `planreq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const todayIso = new Date().toLocaleDateString('en-CA', {
        timeZone: learningProfile.timezone || 'Asia/Kolkata',
      });
      const defaultStart = new Date(Date.now() + 86400_000).toLocaleDateString('en-CA', {
        timeZone: learningProfile.timezone || 'Asia/Kolkata',
      });
      const mergedConfig = {
        startDate: defaultStart,
        preferredTime: '19:00',
        dailyMinutes: learningProfile.dailyMinutes || 45,
        includeWeekends: true,
        priority: 'MEDIUM',
        reminder: '15m',
        ...planConfig,
      };

      if (!replaceMessageId) {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-user-plan-${Date.now()}`,
            role: 'user',
            text: `Plan my learning: ${cleanGoal}`,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      }

      try {
        const ctx = buildCompactLearningContext({
          activeDeskTab,
          selectedDate: selectedDate || todayIso,
          tasks,
          classroomItems,
          learningProfile,
          activeDocument,
          queryText: cleanGoal,
        });

        // Summarize verified Phase 4 evidence without sending noisy logs or full DB dumps
        const weakList = (coachAnalytics.weakConcepts || []).map((w) => w.concept);
        const analyticsLines = [
          coachAnalytics.overall.totalTopics > 0
            ? `Curriculum mastery: ${coachAnalytics.overall.learnedCount}/${coachAnalytics.overall.totalTopics} learned (${coachAnalytics.overall.learnedPct}%), ${coachAnalytics.overall.revisedCount} revised.`
            : 'Curriculum mastery: no imported topics yet.',
          coachAnalytics.overall.attemptCount > 0
            ? `Verified quiz average: ${coachAnalytics.overall.avgQuizScorePct}% across ${coachAnalytics.overall.attemptCount} attempt(s).`
            : 'No quiz history recorded yet.',
          weakList.length > 0 ? `Weak concepts flagged: ${weakList.join(', ')}.` : '',
        ].filter(Boolean);

        // Pass bounded known topics so AI references stay grounded to real DB rows only
        const knownTopics = [
          ...(classroomItems || []).slice(0, 25).map((r) => ({
            sourceTable: 'classroom',
            id: r.id,
            subject: r.subject,
            module_name: r.module_name,
            topic: r.topic,
          })),
          ...(syllabusItems || []).slice(0, 15).map((r) => ({
            sourceTable: 'syllabus',
            id: r.id,
            subject: r.subject,
            module_name: r.module_name,
            topic: r.topic,
          })),
        ];

        const token = await getAuthToken();
        const res = await fetch('/api/skill-coach', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            intent: 'generate_learning_plan',
            requestId: reqId,
            goalPrompt: cleanGoal,
            planConfig: mergedConfig,
            weakConcepts: weakList,
            analyticsSummary: analyticsLines.join(' '),
            contextData: ctx.compressedContext,
            knownTopics,
            learningProfile,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Learning plan generation failed (${res.status})`);
        }
        if (data.budgetSnapshot) {
          setSarvamStatus((prev) => ({
            ...prev,
            mode: data.mode || prev.mode,
            model: data.model || prev.model,
            budget: data.budgetSnapshot,
          }));
        }

        const scheduleState = scheduleLearningPlanMilestones({
          plan: data.plan,
          planConfig: mergedConfig,
          existingTasks: tasks,
          classroomItems,
          syllabusItems,
          googleEvents,
          todayStr: todayIso,
        });

        const previewObj = {
          previewId: `planprev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          actionId: `planact_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          status: 'pending',
          goalPrompt: cleanGoal,
          plan: data.plan,
          scheduleState,
          providerMode: data.mode || 'mock',
          confirmedSeriesId: null,
        };

        if (replaceMessageId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === replaceMessageId ? { ...m, learningPlanPreview: previewObj } : m
            )
          );
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-plan-${Date.now()}`,
              role: 'assistant',
              usedProvider: 'sarvam',
              model: data.model || 'sarvam-105b',
              providerMode: data.mode || 'mock',
              text: `I structured **${data.plan.title}** (${scheduleState.sessions.length} study sessions). Review or tweak dates below, then click **Confirm & Schedule** when ready.`,
              learningPlanPreview: previewObj,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
        }

        setKaiState('responding');
        setTimeout(
          () => setKaiState((curr) => (curr === 'responding' ? 'idle' : curr)),
          1200
        );
        sound.playClick?.();
        return { ok: true, preview: previewObj };
      } catch (err) {
        const msg = err?.message || 'Unable to generate learning plan.';
        setError(msg);
        setKaiState('error');
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: 'error',
            text: msg,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return { ok: false, error: msg };
      } finally {
        inFlightRef.current = false;
        setIsLoading(false);
      }
    },
    [
      learningProfile,
      activeDeskTab,
      selectedDate,
      tasks,
      classroomItems,
      syllabusItems,
      googleEvents,
      activeDocument,
      coachAnalytics,
    ]
  );

  // Purely local UI updates for dates/times/milestones (ZERO Sarvam calls)
  const updateLearningPlanPreviewLocal = useCallback((messageId, updater) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId || !m.learningPlanPreview) return m;
        const nextPreview =
          typeof updater === 'function'
            ? updater(m.learningPlanPreview)
            : { ...m.learningPlanPreview, ...updater };
        return { ...m, learningPlanPreview: nextPreview };
      })
    );
  }, []);

  const cancelLearningPlanPreview = useCallback((messageId) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.learningPlanPreview
          ? {
              ...m,
              learningPlanPreview: { ...m.learningPlanPreview, status: 'cancelled' },
            }
          : m
      )
    );
    sound.playClick?.();
  }, []);

  const confirmLearningPlanPreview = useCallback(
    async (messageId) => {
      const targetMsg = messages.find((m) => m.id === messageId);
      const preview = targetMsg?.learningPlanPreview;
      if (!preview) return { ok: false, error: 'Learning plan preview not found.' };
      if (
        preview.status === 'confirmed' ||
        executedActionIdsRef.current.has(preview.actionId)
      ) {
        return { ok: false, error: 'This learning plan has already been scheduled.' };
      }

      const { seriesInput, taskRows } = buildConfirmedLearningPlanPayload({
        plan: preview.plan,
        scheduleState: preview.scheduleState,
        actionId: preview.actionId,
        timezone: learningProfile.timezone || 'Asia/Kolkata',
      });

      if (taskRows.length === 0) {
        return { ok: false, error: 'Select at least one milestone to schedule.' };
      }

      executedActionIdsRef.current.add(preview.actionId);

      try {
        // Record server-side idempotency when using client-orchestrated fallback & signed in
        if (supabase) {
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
                actionId: preview.actionId,
                actionType: 'create_learning_plan',
                targetId: seriesInput.id,
              }),
            }).catch(() => null);
            if (idempRes && idempRes.status === 409) {
              throw new Error('This learning plan was already scheduled previously.');
            }
          }
        }

        const result = await createLearningPlanAtomically({
          actionId: preview.actionId,
          seriesInput,
          taskRows,
        });

        onTaskSeriesChange?.((prev) => {
          const filtered = (prev || []).filter((s) => s.id !== result.series.id);
          return [result.series, ...filtered];
        });

        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId && m.learningPlanPreview
              ? {
                  ...m,
                  learningPlanPreview: {
                    ...m.learningPlanPreview,
                    status: 'confirmed',
                    confirmedSeriesId: result.series.id,
                  },
                }
              : m
          )
        );
        setConfirmedActions((prev) => [
          ...prev.slice(-11),
          {
            actionId: preview.actionId,
            actionType: 'create_learning_plan',
            topic: result.series.name,
            date: result.series.start_date,
          },
        ]);
        setKaiState('success');
        setTimeout(
          () => setKaiState((curr) => (curr === 'success' ? 'idle' : curr)),
          1400
        );
        sound.playComplete?.();
        return { ok: true, series: result.series, tasks: result.tasks };
      } catch (err) {
        executedActionIdsRef.current.delete(preview.actionId);
        return { ok: false, error: err?.message || 'Unable to schedule learning plan.' };
      }
    },
    [messages, learningProfile.timezone, onTaskSeriesChange]
  );

  const openPlanFromCoach = useCallback(
    (seriesId) => {
      onOpenPlanInTaskDesk?.(seriesId);
    },
    [onOpenPlanInTaskDesk]
  );

  useEffect(() => {
    generateLearningPlanRef.current = generateLearningPlan;
  }, [generateLearningPlan]);

  const compactStats = buildCompactLearningContext({
    activeDeskTab,
    selectedDate,
    tasks,
    classroomItems,
    learningProfile,
    activeDocument,
  }).stats;

  return {
    mode,
    switchMode,
    preferredProvider,
    setPreferredProvider,
    learningProfile,
    updateLearningProfile,
    kaiState,
    voiceState,
    setVoiceActivityState,
    transcribeVoiceBlob,
    updateVoiceTranscript,
    clearVoiceTranscript,
    confirmAndSendVoiceTranscript,
    quizAttempts,
    coachAnalytics,
    generatePracticeQuiz,
    submitQuizAttempt,
    proposeRevisionTaskForConcept,
    generateLearningPlan,
    updateLearningPlanPreviewLocal,
    confirmLearningPlanPreview,
    cancelLearningPlanPreview,
    openPlanFromCoach,
    tasks,
    classroomItems,
    syllabusItems,
    googleEvents,
    taskSeries,
    messages,
    confirmedActions,
    attachedPdf,
    activeDocument,
    docJobState,
    selectPdfAttachment,
    updatePdfPageRange,
    removePdfAttachment,
    cancelPdfExtraction,
    startPdfExtractionAndOrganize,
    setDocPreviewOpen,
    confirmCurriculumImport,
    deleteActiveDocument,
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
