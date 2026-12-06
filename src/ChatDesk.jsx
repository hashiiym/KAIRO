import React, { useState, useEffect, useRef } from 'react';
import { supabase, storage, normalizeTag } from './utils/storage';
import { INITIAL_SYLLABUS } from './SyllabusDesk';
import { sound } from './utils/audio';
import { Send, Terminal, Trash2, RotateCcw } from 'lucide-react';
import KairoLogo from './components/ui/KairoLogo';

const SYLLABUS_STORAGE_KEY = 'retrocal_syllabus_v1';
const MAX_CONTEXT_CHARS = 2800;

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
      } catch {}
    }

    if (supabase) {
      try {
        let taskQuery = supabase
          .from('tasks')
          .select('title, date, time, priority, tag, completed')
          .eq('completed', false);
        if (userId) taskQuery = taskQuery.eq('user_id', userId);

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

  const syllabusBySubject = {};
  sortSyllabusRows(allSyllabus).forEach((item) => {
    const subj = (item.subject || 'GENERAL STUDIES').toUpperCase().trim();
    if (!syllabusBySubject[subj]) {
      syllabusBySubject[subj] = { total: 0, learned: 0, revised: 0, unlearned: [] };
    }
    syllabusBySubject[subj].total += 1;
    if (item.is_learned) syllabusBySubject[subj].learned += 1;
    else syllabusBySubject[subj].unlearned.push(item);
    if (item.is_revised) syllabusBySubject[subj].revised += 1;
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

  const upcomingLines = [];
  subjectEntries.forEach(([subj, stats]) => {
    if (stats.unlearned.length === 0) return;
    upcomingLines.push(`${subj}:`);
    stats.unlearned.slice(0, 5).forEach((item) => {
      const sched = item.scheduled_date ? String(item.scheduled_date).slice(0, 10) : 'unscheduled';
      const ytUrl = item.video_id ? `https://youtu.be/${item.video_id}` : 'Not fetched yet';
      upcomingLines.push(
        `- ${String(item.topic || '').slice(0, 65)} | sched:${sched} | yt:${ytUrl}`
      );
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
    compressedContext =
      compressedContext.slice(0, MAX_CONTEXT_CHARS) + '\n[...TRUNCATED FOR TOKEN BUDGET]';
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

// ── Safe Inline Markdown + URL Renderer (Zero raw HTML injection) ────────────
function renderInlineTokens(text, keyPrefix = 'inl') {
  if (!text) return null;

  // Split by markdown links [label](https://...), bare URLs, inline code, bold, italic
  const tokenRegex =
    /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"'\]]+|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts = String(text).split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;
    const key = `${keyPrefix}-${idx}`;

    // Markdown link [label](url)
    const mdLinkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (mdLinkMatch) {
      return (
        <a
          key={key}
          href={mdLinkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="underline text-[#F3701E] hover:text-white break-all font-medium"
        >
          {mdLinkMatch[1]}
        </a>
      );
    }

    // Bare HTTP/HTTPS URL
    if (/^https?:\/\//i.test(part)) {
      const cleaned = part.replace(/[.,);!?]+$/, '');
      const trailing = part.slice(cleaned.length);
      return (
        <React.Fragment key={key}>
          <a
            href={cleaned}
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-[#F3701E] hover:text-white break-all font-medium"
          >
            {cleaned}
          </a>
          {trailing}
        </React.Fragment>
      );
    }

    // Inline code
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={key}
          className="font-mono text-[12px] px-1.5 py-0.5 bg-[#1B1B1B] border border-[#4B607F]/50 rounded-[2px] text-[#F7F0E8]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    // Bold
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={key} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }

    // Italic
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return (
        <em key={key} className="italic opacity-95">
          {part.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

function SafeMarkdown({ text }) {
  if (!text) return null;

  // Separate fenced code blocks ```...```
  const segments = String(text).split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed font-sans text-[#F7F0E8]">
      {segments.map((seg, segIdx) => {
        if (!seg) return null;

        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
          return (
            <pre
              key={`code-${segIdx}`}
              className="p-3 bg-[#121212] border border-[#4B607F]/50 rounded-[3px] font-mono text-xs overflow-x-auto text-[#F7F0E8] whitespace-pre"
            >
              <code>{inner.trim()}</code>
            </pre>
          );
        }

        const lines = seg.split('\n');
        const blocks = [];
        let listBuffer = null; // { ordered: boolean, items: string[] }

        const flushList = (keySuffix) => {
          if (!listBuffer) return;
          const Tag = listBuffer.ordered ? 'ol' : 'ul';
          blocks.push(
            <Tag
              key={`list-${segIdx}-${keySuffix}`}
              className={`${
                listBuffer.ordered ? 'list-decimal' : 'list-disc'
              } pl-5 space-y-1 text-[#F7F0E8]`}
            >
              {listBuffer.items.map((item, i) => (
                <li key={i}>{renderInlineTokens(item, `li-${segIdx}-${keySuffix}-${i}`)}</li>
              ))}
            </Tag>
          );
          listBuffer = null;
        };

        lines.forEach((rawLine, lineIdx) => {
          const trimmed = rawLine.trim();

          if (!trimmed) {
            flushList(lineIdx);
            return;
          }

          // Headings
          const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
          if (headingMatch) {
            flushList(lineIdx);
            const level = headingMatch[1].length;
            const cls =
              level === 1
                ? 'text-base font-bold text-[#F3701E] font-mono pt-1'
                : level === 2
                  ? 'text-sm font-bold text-white font-mono pt-0.5'
                  : 'text-xs font-bold uppercase tracking-wide text-[#9BB1D0] font-mono';
            blocks.push(
              <div key={`h-${segIdx}-${lineIdx}`} className={cls}>
                {renderInlineTokens(headingMatch[2], `h-${segIdx}-${lineIdx}`)}
              </div>
            );
            return;
          }

          // Bullet list item
          const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
          if (bulletMatch) {
            if (!listBuffer || listBuffer.ordered) {
              flushList(lineIdx);
              listBuffer = { ordered: false, items: [] };
            }
            listBuffer.items.push(bulletMatch[1]);
            return;
          }

          // Numbered list item
          const numMatch = trimmed.match(/^\d+\.\s+(.+)$/);
          if (numMatch) {
            if (!listBuffer || !listBuffer.ordered) {
              flushList(lineIdx);
              listBuffer = { ordered: true, items: [] };
            }
            listBuffer.items.push(numMatch[1]);
            return;
          }

          flushList(lineIdx);
          blocks.push(
            <p key={`p-${segIdx}-${lineIdx}`} className="break-words">
              {renderInlineTokens(trimmed, `p-${segIdx}-${lineIdx}`)}
            </p>
          );
        });

        flushList('end');
        return <React.Fragment key={`seg-${segIdx}`}>{blocks}</React.Fragment>;
      })}
    </div>
  );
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
    text: 'KAIRO AI TERMINAL // DUAL-ENGINE (GEMINI 2.5 FLASH | GROQ LLAMA 3.3)\nConnected to live tasks, syllabus mastery & cached lecture links.\nAsk for study recommendations, lecture links, task creation, or topic scheduling.',
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  },
];

export default function ChatDesk({ isOpen, onClose, setTasks }) {
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [contextStats, setContextStats] = useState(null);
  const [preferredProvider, setPreferredProvider] = useState('gemini');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (!isOpen) return;
    scrollToBottom();
    setTimeout(() => inputRef.current?.focus(), 100);
    fetchMinifiedContext().then((ctx) => setContextStats(ctx.stats));

    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  if (!isOpen) return null;

  const handleSendMessage = async (textToSend) => {
    const prompt = (textToSend || inputText).trim();
    if (!prompt || isLoading) return;

    sound.playClick();
    setLastFailedPrompt('');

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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyTurns,
          contextData: contextInfo.compressedContext,
          preferredProvider,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status})`);
      }

      const usedProvider = data.usedProvider || preferredProvider;
      const fallbackTriggered = Boolean(data.fallbackTriggered);

      if (data.type === 'action' && data.action === 'create_task') {
        const payload = data.payload || {};
        const taskTitle = payload.title || 'Untitled Task';

        let activeUserId = null;
        if (supabase) {
          try {
            const { data: sessionData } = await supabase.auth.getSession();
            activeUserId = sessionData?.session?.user?.id || null;
          } catch {}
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
          if (insertError) console.error('Supabase task insert error:', insertError);
        }

        storage.addTask(newTaskRecord);

        if (typeof setTasks === 'function') {
          setTasks((prev) => {
            const list = Array.isArray(prev) ? prev : [];
            const filtered = list.filter((t) => t.id !== newTaskRecord.id);
            return [newTaskRecord, ...filtered];
          });
        }

        setMessages((prev) => [
          ...prev,
          {
            id: 'msg-task-created-' + Date.now(),
            role: 'system',
            usedProvider,
            fallbackTriggered,
            text: `Task created: ${taskTitle}\nDate: ${newTaskRecord.date} · Time: ${newTaskRecord.time} · Priority: ${newTaskRecord.priority} · Tag: ${newTaskRecord.tag}`,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        sound.playComplete?.();
      } else if (data.type === 'action' && data.action === 'schedule_topic') {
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
              text: `Could not match topic "${targetTopic}" (${targetSubject || 'any subject'}) in your syllabus.`,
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
          } catch {}

          setMessages((prev) => [
            ...prev,
            {
              id: 'msg-topic-sched-' + Date.now(),
              role: 'system',
              usedProvider,
              fallbackTriggered,
              text: `Topic scheduled: ${matched.topic}\nSubject: ${matched.subject} · Scheduled Date: ${targetDate}`,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          sound.playComplete?.();
        }
      } else {
        const textContent = data.text || data.reply || 'No response received from AI engine.';
        setMessages((prev) => [
          ...prev,
          {
            id: 'msg-ai-' + Date.now(),
            role: 'assistant',
            text: textContent,
            usedProvider,
            fallbackTriggered,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        sound.playClick?.();
      }
    } catch (err) {
      console.error('Chat error:', err);
      setLastFailedPrompt(prompt);
      setMessages((prev) => [
        ...prev,
        {
          id: 'msg-err-' + Date.now(),
          role: 'error',
          text: err.message || 'Unable to reach AI engines right now.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleSendMessage(inputText);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(inputText);
    }
  };

  const handleClearHistory = () => {
    if (messages.length > 1) {
      const confirmed = window.confirm('Clear AI conversation history?');
      if (!confirmed) return;
    }
    sound.playClick();
    setLastFailedPrompt('');
    setMessages([
      {
        id: 'msg-init-' + Date.now(),
        role: 'system',
        text: 'Conversation buffer cleared. Ready for your next prompt.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const quickPrompts = [
    'Report my syllabus progress by subject',
    'Share YouTube link for my next unlearned topic',
    'Add task: Revise Calculus tomorrow 10AM HIGH #STUDY',
    'Schedule my next Computer Architecture topic tomorrow',
  ];

  const activeModelLabel =
    preferredProvider === 'gemini' ? 'gemini-2.5-flash' : 'llama-3.3-70b-versatile';

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="KAIRO AI Terminal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full h-full sm:h-[88vh] sm:max-h-[780px] sm:max-w-3xl flex flex-col font-mono shadow-[8px_8px_0px_#1B1B1B] border-2 border-[#1B1B1B] bg-[#1B1B1B] text-[#F7F0E8] rounded-none sm:rounded-[3px] overflow-hidden">
        {/* Terminal Header Bar */}
        <div className="border-b border-[#3A3A3A] bg-[#1B1B1B] text-[#F7F0E8] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2.5">
            <KairoLogo size={22} />
            <span className="font-pixel text-xs sm:text-sm tracking-wider font-bold text-[#F7F0E8]">
              KAIRO AI // STUDY COACH
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Engine Switcher */}
            <div
              className="flex items-center border border-[#4B607F] bg-[#282828] rounded-[2px] text-[10px] font-mono overflow-hidden"
              title="Select primary AI engine (auto-falls back on errors)"
            >
              <span className="px-2 py-1 text-[#A39A90] hidden sm:inline">ENGINE:</span>
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setPreferredProvider('gemini');
                }}
                className={`px-2 py-1 cursor-pointer transition-colors duration-150 ${
                  preferredProvider === 'gemini'
                    ? 'bg-[#4B607F] text-white font-bold'
                    : 'text-[#C7B8AA] hover:text-white'
                }`}
              >
                GEMINI
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  setPreferredProvider('groq');
                }}
                className={`px-2 py-1 cursor-pointer transition-colors duration-150 ${
                  preferredProvider === 'groq'
                    ? 'bg-[#4B607F] text-white font-bold'
                    : 'text-[#C7B8AA] hover:text-white'
                }`}
              >
                GROQ
              </button>
            </div>

            <button
              type="button"
              onClick={handleClearHistory}
              className="px-2 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F7F0E8] text-[11px] rounded-[2px] flex items-center gap-1 cursor-pointer"
              title="Clear conversation"
              aria-label="Clear conversation"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>

            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onClose?.();
              }}
              className="w-7 h-7 bg-[#282828] text-[#F7F0E8] hover:bg-[#F3701E] hover:text-[#1B1B1B] border border-[#3A3A3A] rounded-[2px] flex items-center justify-center font-bold text-sm cursor-pointer transition-colors duration-150"
              title="Close Terminal Overlay"
              aria-label="Close AI Terminal"
            >
              ×
            </button>
          </div>
        </div>

        {/* Subheader Context Bar */}
        <div className="border-b border-[#3A3A3A] bg-[#282828] text-[#C7B8AA] px-3.5 py-1.5 text-[11px] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-[#F3701E]" />
            <span className="text-[#F7F0E8] font-semibold">
              {preferredProvider.toUpperCase()} ({activeModelLabel})
            </span>
          </div>
          <div className="text-[11px]">
            {contextStats ? (
              <span>
                Context: <strong className="text-[#F7F0E8]">{contextStats.tasks}</strong> tasks (7d) ·{' '}
                <strong className="text-[#F7F0E8]">{contextStats.subjects}</strong> subjects
              </span>
            ) : (
              <span>Loading workspace context…</span>
            )}
          </div>
        </div>

        {/* Terminal Message Feed */}
        <div className="flex-1 bg-[#1B1B1B] p-3.5 sm:p-5 overflow-y-auto space-y-3.5 select-text">
          {messages.map((msg) => {
            const engineBadge = formatEngineBadge(msg.usedProvider, msg.fallbackTriggered);

            if (msg.role === 'system') {
              return (
                <div
                  key={msg.id}
                  className="p-3 border border-[#3A3A3A] bg-[#282828] rounded-[3px] text-[#F7F0E8]"
                >
                  <div className="text-[10px] font-mono text-[#A39A90] mb-1.5 flex items-center justify-between gap-2">
                    <span>SYSTEM</span>
                    <div className="flex items-center gap-2">
                      {engineBadge && (
                        <span
                          className={`px-1.5 py-0.5 rounded-[2px] border text-[9px] ${
                            msg.fallbackTriggered
                              ? 'border-[#F3701E] text-[#F3701E]'
                              : 'border-[#3A3A3A] text-[#C7B8AA]'
                          }`}
                        >
                          {engineBadge}
                        </span>
                      )}
                      <span>{msg.time}</span>
                    </div>
                  </div>
                  <div className="font-mono whitespace-pre-wrap text-xs leading-relaxed text-[#E8D8C9]">
                    {renderInlineTokens(msg.text, msg.id)}
                  </div>
                </div>
              );
            }

            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex flex-col items-end">
                  <div className="max-w-[85%] border border-[#1B1B1B] bg-[#4B607F] text-white rounded-[3px] p-3 shadow-[2px_2px_0px_#0D0D0D]">
                    <div className="text-[10px] font-mono opacity-80 mb-1 flex items-center justify-between gap-4">
                      <span>YOU</span>
                      <span>{msg.time}</span>
                    </div>
                    <p className="font-sans text-sm whitespace-pre-wrap break-words leading-relaxed">
                      {msg.text}
                    </p>
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div
                  key={msg.id}
                  className="border border-[#F3701E] bg-[#282828] text-[#F7F0E8] rounded-[3px] p-3 space-y-2"
                >
                  <div className="text-[10px] font-mono text-[#F3701E] flex items-center justify-between">
                    <span>[!] REQUEST ERROR</span>
                    <span>{msg.time}</span>
                  </div>
                  <p className="font-sans text-sm break-words">{msg.text}</p>
                  {lastFailedPrompt && (
                    <button
                      type="button"
                      onClick={() => handleSendMessage(lastFailedPrompt)}
                      className="px-2.5 py-1 border border-[#F3701E] text-[#F3701E] hover:bg-[#F3701E] hover:text-[#1B1B1B] rounded-[2px] text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              );
            }

            // Assistant Response (Charcoal surface, Cream IBM Plex Sans body, Markdown rendered safely)
            return (
              <div key={msg.id} className="flex flex-col items-start">
                <div className="max-w-[92%] border border-[#3A3A3A] bg-[#282828] text-[#F7F0E8] rounded-[3px] p-3.5 shadow-[2px_2px_0px_#0D0D0D]">
                  <div className="text-[10px] font-mono text-[#A39A90] mb-2 flex items-center justify-between gap-3 border-b border-[#3A3A3A] pb-1.5">
                    <span className="flex items-center gap-1.5 text-[#F7F0E8] font-semibold">
                      <Terminal className="w-3 h-3 text-[#F3701E]" />
                      <span>KAIRO AI</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {engineBadge && (
                        <span
                          className={`px-1.5 py-0.5 border rounded-[2px] text-[9px] ${
                            msg.fallbackTriggered
                              ? 'border-[#F3701E] text-[#F3701E]'
                              : 'border-[#4B607F] text-[#C7B8AA]'
                          }`}
                        >
                          {engineBadge}
                        </span>
                      )}
                      <span>{msg.time}</span>
                    </div>
                  </div>
                  <SafeMarkdown text={msg.text} />
                </div>
              </div>
            );
          })}

          {isLoading && (
            <div className="flex flex-col items-start">
              <div className="border border-[#4B607F] bg-[#282828] px-3.5 py-2.5 rounded-[3px] text-[#F7F0E8] flex items-center gap-2.5">
                <span className="inline-block w-2 h-2 rounded-full bg-[#F3701E] animate-ping" />
                <span className="font-mono text-xs">
                  Thinking via {preferredProvider.toUpperCase()} ({activeModelLabel})…
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Wrapped Contextual Quick Prompts (No Horizontal Overflow) */}
        <div className="border-t border-[#3A3A3A] bg-[#222222] px-3.5 py-2 flex flex-wrap items-center gap-1.5 select-none">
          <span className="text-[#A39A90] font-mono text-[10px] mr-1">Prompts:</span>
          {quickPrompts.map((q, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSendMessage(q)}
              disabled={isLoading}
              className="px-2 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F3701E] hover:text-white text-[#E8D8C9] text-[11px] rounded-[2px] cursor-pointer disabled:opacity-40 transition-colors duration-150 text-left"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Multiline Message Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-[#3A3A3A] bg-[#F7F0E8] text-[#1B1B1B] p-2.5 flex items-end gap-2"
        >
          <textarea
            ref={inputRef}
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isLoading
                ? 'Awaiting AI response…'
                : 'Ask about syllabus progress, lecture links, or schedule tasks/topics… (Enter to send, Shift+Enter for newline)'
            }
            disabled={isLoading}
            aria-label="Message KAIRO AI"
            className="flex-1 resize-none bg-[#FFF9F2] text-[#1B1B1B] font-sans text-sm py-2 px-3 border border-[#C7B8AA] focus:border-[#1B1B1B] rounded-[3px] outline-none placeholder:text-[#6B6259]"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            className="h-10 px-4 border-[1.5px] border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] hover:brightness-95 disabled:opacity-40 font-mono font-bold text-xs rounded-[3px] flex items-center gap-1.5 shadow-[2px_2px_0px_#1B1B1B] cursor-pointer shrink-0 transition-all duration-150"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
