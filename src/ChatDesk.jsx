import React, { useState, useEffect, useRef } from 'react';
import { supabase, storage, normalizeTag } from './utils/storage';
import { INITIAL_SYLLABUS } from './SyllabusDesk';
import { sound } from './utils/audio';
import { Send, Terminal, Trash2 } from 'lucide-react';

const SYLLABUS_STORAGE_KEY = 'retrocal_syllabus_v1';
const MAX_CONTEXT_CHARS = 2800; // Keeps total context safely under ~800 tokens

function sortSyllabusRows(rows) {
  return [...rows].sort((a, b) => {
    const ordA = typeof a.sort_order === 'number' ? a.sort_order : Number.MAX_SAFE_INTEGER;
    const ordB = typeof b.sort_order === 'number' ? b.sort_order : Number.MAX_SAFE_INTEGER;
    if (ordA !== ordB) return ordA - ordB;
    const modA = (a.module_name || '').toLowerCase();
    const modB = (b.module_name || '').toLowerCase();
    if (modA !== modB) return modA.localeCompare(modB, undefined, { numeric: true });
    return (a.topic || '').localeCompare(b.topic || '', undefined, { numeric: true });
  });
}

async function loadAllSyllabusRows() {
  let userId = null;
  if (supabase) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      userId = session?.user?.id || null;

      let query = supabase
        .from('syllabus')
        .select('id, subject, module_name, topic, is_learned, is_revised, scheduled_date, video_id, sort_order');
      if (userId) query = query.eq('user_id', userId);

      let { data, error } = await query;
      if (error) {
        let fallback = supabase.from('syllabus').select('*');
        if (userId) fallback = fallback.eq('user_id', userId);
        const fbRes = await fallback;
        data = fbRes.data;
        error = fbRes.error;
      }
      if (!error && Array.isArray(data) && data.length > 0) {
        return data;
      }
    } catch (err) {
      console.warn('ChatDesk Supabase syllabus read warning:', err);
    }
  }

  try {
    const saved = localStorage.getItem(SYLLABUS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}

  return INITIAL_SYLLABUS;
}

/**
 * Fetches and minifies the user's task and syllabus context under ~800 tokens:
 * - Pending tasks for next 7 days (max 20 items)
 * - Per-subject syllabus progress summary (learned & revised)
 * - Next 5 upcoming unlearned topics per active subject with scheduled_date & YouTube URL
 */
async function fetchMinifiedContext() {
  let allTasks = [];
  let allSyllabus = [];

  try {
    let userId = null;
    if (supabase) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        userId = session?.user?.id || null;
      } catch (err) {
        console.warn('Supabase auth session read error:', err);
      }
    }

    if (supabase) {
      try {
        let taskQuery = supabase
          .from('tasks')
          .select('title, date, time, priority, tag, completed')
          .eq('completed', false);

        if (userId) {
          taskQuery = taskQuery.eq('user_id', userId);
        }

        const { data, error } = await taskQuery;
        if (!error && Array.isArray(data) && data.length > 0) {
          allTasks = data;
        }
      } catch (err) {
        console.warn('Supabase tasks fetch error:', err);
      }
    }

    if (allTasks.length === 0) {
      const localTasks = storage.getTasks() || [];
      allTasks = localTasks
        .filter((t) => !t.completed)
        .map((t) => ({
          title: t.title,
          date: t.date,
          time: t.time,
          priority: t.priority,
          tag: t.tag,
          completed: false,
        }));
    }

    allSyllabus = await loadAllSyllabusRows();
  } catch (err) {
    console.error('Failed to compile minified context:', err);
  }

  // Pending tasks for next 7 days, capped at 20 items
  const today = new Date().toISOString().split('T')[0];
  const maxDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

  const filteredTasks = allTasks
    .filter((t) => !t.completed && (!t.date || t.date <= maxDate))
    .sort((a, b) => {
      const dateA = a.date || today;
      const dateB = b.date || today;
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return (a.time || '').localeCompare(b.time || '');
    })
    .slice(0, 20);

  const minifiedTasksText =
    filteredTasks.length > 0
      ? filteredTasks
          .map(
            (t) =>
              `${t.date || today} ${t.time || '10:00'} | ${t.priority || 'MEDIUM'} | ${
                t.tag || '#WORK'
              } | ${String(t.title || '').slice(0, 70)}`
          )
          .join('\n')
      : 'NO PENDING TASKS FOR NEXT 7 DAYS.';

  // Group syllabus by subject
  const syllabusBySubject = {};
  sortSyllabusRows(allSyllabus).forEach((item) => {
    const subj = (item.subject || 'GENERAL STUDIES').toUpperCase().trim();
    if (!syllabusBySubject[subj]) {
      syllabusBySubject[subj] = { total: 0, learned: 0, revised: 0, unlearned: [] };
    }
    syllabusBySubject[subj].total += 1;
    if (item.is_learned) {
      syllabusBySubject[subj].learned += 1;
    } else {
      syllabusBySubject[subj].unlearned.push(item);
    }
    if (item.is_revised) {
      syllabusBySubject[subj].revised += 1;
    }
  });

  const subjectEntries = Object.entries(syllabusBySubject);

  const syllabusSummaryText =
    subjectEntries.length > 0
      ? subjectEntries
          .map(
            ([subj, stats]) =>
              `${subj}: ${stats.learned}/${stats.total} learned, ${stats.revised} revised`
          )
          .join('\n')
      : 'NO SYLLABUS TOPICS LOGGED.';

  // Next 5 upcoming unlearned syllabus topics per active subject
  const upcomingLines = [];
  subjectEntries.forEach(([subj, stats]) => {
    if (stats.unlearned.length === 0) return;
    upcomingLines.push(`${subj}:`);
    stats.unlearned.slice(0, 5).forEach((item) => {
      const sched = item.scheduled_date ? String(item.scheduled_date).slice(0, 10) : 'unscheduled';
      const ytUrl = item.video_id ? `https://youtu.be/${item.video_id}` : 'Not fetched yet';
      upcomingLines.push(`- ${String(item.topic || '').slice(0, 65)} | sched:${sched} | yt:${ytUrl}`);
    });
  });

  const upcomingTopicsText =
    upcomingLines.length > 0 ? upcomingLines.join('\n') : 'ALL SYLLABUS TOPICS LEARNED.';

  let compressedContext = `[PENDING TASKS (NEXT 7 DAYS, MAX 20)]:
${minifiedTasksText}

[SYLLABUS PROGRESS SUMMARY]:
${syllabusSummaryText}

[NEXT UPCOMING UNLEARNED TOPICS (MAX 5/SUBJECT)]:
${upcomingTopicsText}`;

  if (compressedContext.length > MAX_CONTEXT_CHARS) {
    compressedContext = compressedContext.slice(0, MAX_CONTEXT_CHARS) + '\n[...TRUNCATED FOR TOKEN BUDGET]';
  }

  return {
    compressedContext,
    stats: {
      tasks: filteredTasks.length,
      subjects: subjectEntries.length,
      totalTopics: allSyllabus.length,
    },
  };
}

function findMatchingSyllabusItem(rows, subjectInput, topicInput) {
  const norm = (v) => String(v || '').trim().toLowerCase();
  const sTarget = norm(subjectInput);
  const tTarget = norm(topicInput);
  if (!tTarget) return null;

  const subjectPool = sTarget
    ? rows.filter(
        (r) => norm(r.subject) === sTarget || norm(r.subject).includes(sTarget) || sTarget.includes(norm(r.subject))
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

function renderMessageWithLinks(text) {
  if (!text) return null;
  const parts = String(text).split(/(https?:\/\/[^\s<>"'\]]+)/g);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      const cleaned = part.replace(/[.,);!?]+$/, '');
      const trailing = part.slice(cleaned.length);
      return (
        <React.Fragment key={idx}>
          <a
            href={cleaned}
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-green-300 hover:text-white break-all"
          >
            {cleaned}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatEngineBadge(usedProvider, fallbackTriggered) {
  if (!usedProvider) return null;
  const label = String(usedProvider).toUpperCase();
  return fallbackTriggered ? `⚡ Auto-switched to ${label}` : `via ${label}`;
}

const INITIAL_MESSAGES = [
  {
    id: 'msg-init-1',
    role: 'system',
    text: 'RETROCAL AI TERMINAL v2.0 [DUAL-ENGINE: GEMINI 2.5 FLASH | GROQ LLAMA-3.3]\nONLINE. Multi-turn memory & syllabus study coach ready.\nAsk for study plans, lecture YouTube links, create tasks, or schedule syllabus topics.',
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  },
];

export default function ChatDesk({ isOpen, onClose, setTasks }) {
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [contextStats, setContextStats] = useState(null);
  const [preferredProvider, setPreferredProvider] = useState('gemini');

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setTimeout(() => inputRef.current?.focus(), 100);
      fetchMinifiedContext().then((ctx) => {
        setContextStats(ctx.stats);
      });
    }
  }, [isOpen]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  if (!isOpen) return null;

  const handleSendMessage = async (textToSend) => {
    const prompt = (textToSend || inputText).trim();
    if (!prompt || isLoading) return;

    sound.playClick();

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg = {
      id: 'msg-' + Date.now(),
      role: 'user',
      text: prompt,
      time: timestamp,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInputText('');
    setIsLoading(true);

    // Send the last 6 conversation turns (user & assistant) for multi-turn memory
    const historyTurns = nextMessages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.text,
      }));

    try {
      const contextInfo = await fetchMinifiedContext();
      setContextStats(contextInfo.stats);

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: historyTurns,
          contextData: contextInfo.compressedContext,
          preferredProvider,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || `HTTP ${response.status}: Failed to reach AI endpoint`);
      }

      const usedProvider = data.usedProvider || preferredProvider;
      const fallbackTriggered = Boolean(data.fallbackTriggered);

      // Action 1: create_task
      if (data.type === 'action' && data.action === 'create_task') {
        const payload = data.payload || {};
        const taskTitle = payload.title || 'Untitled Task';

        let activeUserId = null;
        if (supabase) {
          try {
            const { data: sessionData } = await supabase.auth.getSession();
            activeUserId = sessionData?.session?.user?.id || null;
          } catch (authErr) {
            console.warn('Error fetching active auth session:', authErr);
          }
        }

        const newTaskRecord = {
          id: 'task-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
          title: taskTitle,
          date: payload.date || new Date().toISOString().split('T')[0],
          time: payload.time || '10:00',
          priority: payload.priority || 'MEDIUM',
          tag: normalizeTag(payload.tag || '#STUDY'),
          notes: payload.notes || '',
          reminder: payload.reminder || '15m',
          completed: false,
          createdAt: Date.now(),
          user_id: activeUserId,
        };

        if (supabase && activeUserId) {
          const { error: insertError } = await supabase.from('tasks').insert([newTaskRecord]);
          if (insertError) {
            console.error('Supabase task insert error:', insertError);
          }
        }

        storage.addTask(newTaskRecord);

        if (typeof setTasks === 'function') {
          setTasks((prev) => {
            const list = Array.isArray(prev) ? prev : [];
            const filtered = list.filter((t) => t.id !== newTaskRecord.id);
            return [newTaskRecord, ...filtered];
          });
        }

        const systemMsg = {
          id: 'msg-task-created-' + Date.now(),
          role: 'system',
          usedProvider,
          fallbackTriggered,
          text: `✅ Task created: [${taskTitle}]\n📅 Date: ${newTaskRecord.date} | ⏰ Time: ${newTaskRecord.time} | ⚡ Priority: ${newTaskRecord.priority} | 🏷️ Tag: ${newTaskRecord.tag}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setMessages((prev) => [...prev, systemMsg]);
        sound.playComplete?.();
      } else if (data.type === 'action' && data.action === 'schedule_topic') {
        // Action 2: schedule_topic
        const payload = data.payload || {};
        const targetSubject = payload.subject || '';
        const targetTopic = payload.topic || '';
        const targetDate = payload.scheduled_date || new Date().toISOString().split('T')[0];

        const currentSyllabus = await loadAllSyllabusRows();
        const matched = findMatchingSyllabusItem(currentSyllabus, targetSubject, targetTopic);

        if (!matched) {
          setMessages((prev) => [
            ...prev,
            {
              id: 'msg-sched-miss-' + Date.now(),
              role: 'system',
              usedProvider,
              fallbackTriggered,
              text: `⚠️ Could not match topic "${targetTopic}" (${targetSubject || 'any subject'}) in your syllabus.`,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
        } else {
          if (supabase) {
            try {
              const { error: updErr } = await supabase
                .from('syllabus')
                .update({ scheduled_date: targetDate })
                .eq('id', matched.id);
              if (updErr) console.error('Supabase syllabus schedule update error:', updErr);
            } catch (updEx) {
              console.error('Supabase schedule_topic exception:', updEx);
            }
          }

          const updatedSyllabus = currentSyllabus.map((item) =>
            item.id === matched.id ? { ...item, scheduled_date: targetDate } : item
          );

          try {
            localStorage.setItem(SYLLABUS_STORAGE_KEY, JSON.stringify(updatedSyllabus));
            window.dispatchEvent(
              new CustomEvent('retrocal_syllabus_updated', { detail: updatedSyllabus })
            );
          } catch (lsErr) {
            console.warn('Local syllabus update warning:', lsErr);
          }

          setMessages((prev) => [
            ...prev,
            {
              id: 'msg-topic-sched-' + Date.now(),
              role: 'system',
              usedProvider,
              fallbackTriggered,
              text: `✅ Syllabus topic scheduled: [${matched.topic}]\n📚 Subject: ${matched.subject} | 📅 Scheduled Date: ${targetDate}`,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          sound.playComplete?.();
        }
      } else {
        // Standard text response
        const textContent = data.text || data.reply || 'NO DATA RETURNED FROM AI CORE.';
        const aiMsg = {
          id: 'msg-ai-' + Date.now(),
          role: 'assistant',
          text: textContent,
          usedProvider,
          fallbackTriggered,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setMessages((prev) => [...prev, aiMsg]);
        sound.playClick?.();
      }
    } catch (err) {
      console.error('Chat error:', err);
      const errorMsg = {
        id: 'msg-err-' + Date.now(),
        role: 'error',
        text: `[SYSTEM ALERT] ${err.message || 'Unable to reach AI engines right now.'}`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleSendMessage(inputText);
  };

  const handleClearHistory = () => {
    sound.playClick();
    setMessages([
      {
        id: 'msg-init-' + Date.now(),
        role: 'system',
        text: 'TERMINAL MEMORY PURGED. CONTEXT BUFFERS REINITIALIZED.\nReady for next operator prompt.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const quickPrompts = [
    'Report my exact syllabus progress by subject.',
    'Share the YouTube link for my next unlearned topic.',
    'Add task: Revise Calculus tomorrow 10AM HIGH priority #STUDY',
    'Schedule my next unlearned Computer Architecture topic for tomorrow.',
  ];

  const activeModelLabel =
    preferredProvider === 'gemini' ? 'gemini-2.5-flash' : 'llama-3.3-70b-versatile';

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4 backdrop-blur-[1px] select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl h-[88vh] max-h-[780px] flex flex-col font-mono animate-in fade-in zoom-in-95 duration-100 shadow-[8px_8px_0px_#000]">
        {/* Terminal Header Bar */}
        <div className="border-2 border-black bg-black text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 bg-white border border-black inline-block"></span>
            <span className="font-pixel text-xs sm:text-sm tracking-wider font-bold">
              [&gt;] AI TERMINAL // DUAL-ENGINE
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Engine Switcher Toggle */}
            <div
              className="flex items-center border border-neutral-500 bg-neutral-900 text-[10px] font-pixel"
              title="Select primary AI engine (auto-falls back on errors)"
            >
              <span className="px-1.5 py-0.5 text-neutral-400 hidden sm:inline">ENGINE:</span>
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setPreferredProvider('gemini');
                }}
                className={`px-2 py-0.5 cursor-pointer transition-none ${
                  preferredProvider === 'gemini'
                    ? 'bg-white text-black font-bold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                GEMINI
              </button>
              <span className="text-neutral-600">|</span>
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setPreferredProvider('groq');
                }}
                className={`px-2 py-0.5 cursor-pointer transition-none ${
                  preferredProvider === 'groq'
                    ? 'bg-white text-black font-bold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                GROQ
              </button>
            </div>

            <button
              onClick={handleClearHistory}
              className="px-1.5 py-0.5 border border-neutral-500 bg-neutral-900 hover:bg-white hover:text-black text-[10px] flex items-center gap-1 cursor-pointer"
              title="Clear terminal buffer"
            >
              <Trash2 className="w-3 h-3" />
              <span className="hidden sm:inline">CLR</span>
            </button>
            <button
              onClick={() => {
                sound.playClick();
                onClose();
              }}
              className="w-5 h-5 bg-white text-black hover:bg-neutral-300 border border-black flex items-center justify-center font-pixel text-xs font-bold cursor-pointer"
              title="Close Terminal Overlay"
            >
              ×
            </button>
          </div>
        </div>

        {/* Terminal Subheader Context Bar */}
        <div className="border-x-2 border-b-2 border-black bg-neutral-900 text-neutral-300 px-3 py-1 text-[11px] flex items-center justify-between flex-wrap gap-1">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-green-400 animate-pulse"></span>
            <span className="text-green-400 font-bold">READY</span>
            <span className="text-neutral-500">|</span>
            <span>
              PRIMARY: {preferredProvider.toUpperCase()} ({activeModelLabel})
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-neutral-400">
            {contextStats ? (
              <span>
                LIVE CONTEXT: <strong className="text-white">{contextStats.tasks}</strong> TASKS (7D),{' '}
                <strong className="text-white">{contextStats.subjects}</strong> SUBJECTS
              </span>
            ) : (
              <span>FETCHING CONTEXT BUFFERS...</span>
            )}
          </div>
        </div>

        {/* Terminal Screen Body */}
        <div className="flex-1 bg-neutral-950 border-x-2 border-black p-3 sm:p-4 overflow-y-auto space-y-3 text-xs sm:text-sm select-text crt-effect">
          {messages.map((msg) => {
            const engineBadge = formatEngineBadge(msg.usedProvider, msg.fallbackTriggered);

            if (msg.role === 'system') {
              return (
                <div key={msg.id} className="p-2 border border-neutral-700 bg-neutral-900/80 text-neutral-300">
                  <div className="text-[10px] text-neutral-500 font-pixel mb-1 flex items-center justify-between gap-2">
                    <span>// SYSTEM CONSOLE</span>
                    <div className="flex items-center gap-2">
                      {engineBadge && (
                        <span
                          className={`px-1 border text-[9px] ${
                            msg.fallbackTriggered
                              ? 'border-yellow-400 text-yellow-300'
                              : 'border-neutral-600 text-neutral-400'
                          }`}
                        >
                          {engineBadge}
                        </span>
                      )}
                      <span>{msg.time}</span>
                    </div>
                  </div>
                  <pre className="font-mono whitespace-pre-wrap text-neutral-300 leading-relaxed text-xs">
                    {renderMessageWithLinks(msg.text)}
                  </pre>
                </div>
              );
            }

            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex flex-col items-end">
                  <div className="max-w-[85%] border-2 border-white bg-white text-black p-2.5 shadow-[3px_3px_0px_#555]">
                    <div className="text-[10px] font-bold font-pixel mb-1 flex items-center justify-between gap-4 text-neutral-700">
                      <span>OPERATOR &gt;&gt;</span>
                      <span>{msg.time}</span>
                    </div>
                    <p className="font-mono whitespace-pre-wrap break-words leading-relaxed font-semibold">
                      {msg.text}
                    </p>
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div key={msg.id} className="border-2 border-red-500 bg-red-950/60 text-red-200 p-2.5">
                  <div className="text-[10px] font-pixel text-red-400 mb-1 flex items-center justify-between">
                    <span>[!] RUNTIME EXCEPTION</span>
                    <span>{msg.time}</span>
                  </div>
                  <p className="font-mono whitespace-pre-wrap break-words">{msg.text}</p>
                </div>
              );
            }

            // Assistant Response
            return (
              <div key={msg.id} className="flex flex-col items-start">
                <div className="max-w-[92%] border-2 border-neutral-600 bg-black text-green-400 p-3 shadow-[3px_3px_0px_#222]">
                  <div className="text-[10px] font-pixel text-neutral-400 mb-1.5 flex items-center justify-between gap-3 border-b border-neutral-800 pb-1">
                    <span className="flex items-center gap-1 text-green-300">
                      <Terminal className="w-3 h-3" />
                      <span>STUDY COACH &gt;&gt;</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {engineBadge && (
                        <span
                          className={`px-1 border text-[9px] ${
                            msg.fallbackTriggered
                              ? 'border-yellow-400 text-yellow-300'
                              : 'border-neutral-700 text-neutral-400'
                          }`}
                        >
                          {engineBadge}
                        </span>
                      )}
                      <span className="text-neutral-500">{msg.time}</span>
                    </div>
                  </div>
                  <div className="font-mono whitespace-pre-wrap break-words leading-relaxed text-neutral-100 text-xs sm:text-[13px]">
                    {renderMessageWithLinks(msg.text)}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Loading Indicator */}
          {isLoading && (
            <div className="flex flex-col items-start">
              <div className="border border-green-500/50 bg-black/80 px-3 py-2 text-green-400 flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 bg-green-400 animate-pulse"></span>
                <span className="font-mono text-xs">
                  QUERYING {preferredProvider.toUpperCase()} ({activeModelLabel.toUpperCase()})
                </span>
                <span className="inline-block animate-pulse font-bold text-base text-green-400">_</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Quick Suggestion Chips */}
        <div className="border-x-2 border-black bg-neutral-900 px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto text-[11px] select-none">
          <span className="text-neutral-500 font-pixel text-[9px] shrink-0">QUICK:</span>
          {quickPrompts.map((q, idx) => (
            <button
              key={idx}
              onClick={() => handleSendMessage(q)}
              disabled={isLoading}
              className="px-2 py-0.5 border border-neutral-700 bg-neutral-800 hover:bg-neutral-200 hover:text-black text-neutral-300 text-[10px] shrink-0 cursor-pointer disabled:opacity-40 transition-none"
            >
              &gt; {q.length > 36 ? q.substring(0, 36) + '...' : q}
            </button>
          ))}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="border-2 border-black bg-white p-2 flex items-center gap-2">
          <div className="flex items-center gap-1 text-black font-pixel text-xs shrink-0 select-none px-1">
            <span>&gt;</span>
          </div>

          <div className="flex-1 relative flex items-center">
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                isLoading
                  ? 'Awaiting AI response...'
                  : 'Ask about syllabus progress, lecture links, or schedule tasks/topics...'
              }
              disabled={isLoading}
              className="w-full bg-transparent text-black font-mono text-xs sm:text-sm py-1.5 px-1 outline-none border-b-2 border-black focus:border-neutral-700 placeholder:text-neutral-400"
            />
            {!inputText && !isLoading && (
              <span className="absolute left-[430px] hidden md:inline-block w-2 h-4 bg-black animate-pulse pointer-events-none"></span>
            )}
          </div>

          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            className="px-3 py-1.5 border-2 border-black bg-black text-white hover:bg-neutral-800 disabled:opacity-40 font-pixel text-xs flex items-center gap-1 shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer"
          >
            <span>SEND</span>
            <Send className="w-3 h-3" />
          </button>
        </form>
      </div>
    </div>
  );
}
