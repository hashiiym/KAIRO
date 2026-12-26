import React, { useState, useEffect, useRef } from 'react';
import { sound } from './utils/audio';
import { useSharedKairoChat } from './utils/chatStore';
import { useVoiceRecorder } from './hooks/useVoiceRecorder';
import {
  Send,
  Terminal,
  Trash2,
  RotateCcw,
  Sparkles,
  Check,
  X,
  Edit3,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Paperclip,
  FileText,
  Upload,
  Mic,
  Square,
  Copy,
  BarChart2,
  CheckCircle2,
  HelpCircle,
  Calendar,
} from 'lucide-react';
import KairoLogo from './components/ui/KairoLogo';
import DocExtractionPreviewModal from './components/DocExtractionPreviewModal';
import LearningPlanPreviewCard from './components/LearningPlanPreviewCard';
import KaiCompanionSvg from './components/kai/KaiCompanionSvg';
import ProgressBar from './components/ui/ProgressBar';
import { DEFAULT_KAI_PREFERENCES } from './utils/kaiPreferences';
import { formatBytesCompact, CLIENT_MAX_PDF_PAGES } from './utils/pdfClient';
import { validateFileForImportTarget } from './utils/fileClassification';

function renderInlineTokens(text, keyPrefix = 'inl') {
  if (!text) return null;

  const tokenRegex =
    /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"'\]]+|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts = String(text).split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;
    const key = `${keyPrefix}-${idx}`;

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

    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={key} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }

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
        let listBuffer = null;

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

          const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
          if (bulletMatch) {
            if (!listBuffer || listBuffer.ordered) {
              flushList(lineIdx);
              listBuffer = { ordered: false, items: [] };
            }
            listBuffer.items.push(bulletMatch[1]);
            return;
          }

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

function formatEngineBadge(msg) {
  if (!msg?.usedProvider) return null;
  if (msg.usedProvider === 'sarvam') {
    const modeTag = msg.providerMode === 'live' ? 'LIVE' : 'MOCK';
    return `SARVAM ${msg.model || 'sarvam-105b'} · ${modeTag}`;
  }
  const label = String(msg.usedProvider).toUpperCase();
  return msg.fallbackTriggered ? `⚡ Auto-switched to ${label}` : `via ${label}`;
}

function ActionProposalCard({ proposal, onConfirm, onCancel }) {
  const [isEditing, setIsEditing] = useState(Boolean(proposal.dateAmbiguous));
  const [title, setTitle] = useState(proposal.title || '');
  const [topic, setTopic] = useState(proposal.topic || '');
  const [date, setDate] = useState(proposal.date || '');
  const [time, setTime] = useState(proposal.time || '10:00');
  const [priority, setPriority] = useState(proposal.priority || 'MEDIUM');
  const [tag, setTag] = useState(proposal.tag || '#STUDY');
  const [reminder, setReminder] = useState(proposal.reminder || '15m');
  const [busy, setBusy] = useState(false);
  const [cardError, setCardError] = useState('');
  const [resultNote, setResultNote] = useState('');

  const handleConfirmClick = async () => {
    if (busy || proposal.status !== 'pending') return;
    setBusy(true);
    setCardError('');
    const res = await onConfirm(proposal, {
      title,
      topic,
      date,
      time,
      priority,
      tag,
      reminder,
    });
    setBusy(false);
    if (!res?.ok) {
      setCardError(res?.error || 'Unable to confirm action.');
    } else if (res?.resultLabel) {
      setResultNote(res.resultLabel);
      setIsEditing(false);
    }
  };

  const isConfirmed = proposal.status === 'confirmed';
  const isCancelled = proposal.status === 'cancelled';

  return (
    <div
      className={`mt-2.5 border rounded-[3px] p-3 font-mono text-xs space-y-2 ${
        isConfirmed
          ? 'border-emerald-500/70 bg-[#1B2621]'
          : isCancelled
            ? 'border-[#3A3A3A] bg-[#1E1E1E] opacity-65'
            : 'border-[#F3701E] bg-[#1B1B1B]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#F3701E]">
          {proposal.actionType === 'schedule_topic'
            ? 'PROPOSED TOPIC SCHEDULE'
            : 'PROPOSED TASK'}
        </span>
        <span
          className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold ${
            isConfirmed
              ? 'bg-emerald-600 text-white'
              : isCancelled
                ? 'bg-[#3A3A3A] text-[#C7B8AA]'
                : 'bg-[#4B607F] text-white'
          }`}
        >
          {isConfirmed ? 'CONFIRMED' : isCancelled ? 'CANCELLED' : 'PENDING REVIEW'}
        </span>
      </div>

      {!isEditing ? (
        <div className="space-y-1 text-[11px] text-[#E8D8C9]">
          <div className="font-semibold text-white">
            {proposal.actionType === 'schedule_topic' ? topic || title : title}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[#C7B8AA]">
            <span>
              Date:{' '}
              {date ? (
                <strong className="text-[#F7F0E8]">{date}</strong>
              ) : (
                <strong className="text-[#F3701E]">Unspecified (Edit to pick)</strong>
              )}
            </span>
            {proposal.actionType === 'create_task' && (
              <>
                <span>Time: {time || '10:00'}</span>
                <span>Priority: {priority}</span>
                <span>{tag}</span>
              </>
            )}
          </div>
          {resultNote && <div className="text-emerald-400 text-[11px]">{resultNote}</div>}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="sm:col-span-2">
            <label className="block text-[10px] text-[#A39A90] mb-0.5">
              {proposal.actionType === 'schedule_topic' ? 'Topic' : 'Task Title'}
            </label>
            <input
              type="text"
              value={proposal.actionType === 'schedule_topic' ? topic : title}
              onChange={(e) =>
                proposal.actionType === 'schedule_topic'
                  ? setTopic(e.target.value)
                  : setTitle(e.target.value)
              }
              className="w-full px-2 py-1 bg-[#282828] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[#A39A90] mb-0.5">
              Date {proposal.dateAmbiguous && !date ? '(Required)' : ''}
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-1 bg-[#282828] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
            />
          </div>
          {proposal.actionType === 'create_task' && (
            <>
              <div>
                <label className="block text-[10px] text-[#A39A90] mb-0.5">Time</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full px-2 py-1 bg-[#282828] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#A39A90] mb-0.5">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full px-2 py-1 bg-[#282828] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
                >
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[#A39A90] mb-0.5">Reminder</label>
                <select
                  value={reminder}
                  onChange={(e) => setReminder(e.target.value)}
                  className="w-full px-2 py-1 bg-[#282828] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
                >
                  <option value="none">None</option>
                  <option value="5m">5 min before</option>
                  <option value="15m">15 min before</option>
                  <option value="30m">30 min before</option>
                  <option value="1h">1 hour before</option>
                </select>
              </div>
            </>
          )}
        </div>
      )}

      {cardError && (
        <div role="alert" className="text-[11px] text-[#F97066] flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{cardError}</span>
        </div>
      )}

      {proposal.status === 'pending' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setIsEditing((v) => !v)}
            disabled={busy}
            className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#4B607F] bg-[#282828] hover:border-white text-[#F7F0E8] rounded-[2px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Edit3 className="w-3 h-3" />
            <span>{isEditing ? 'Done Editing' : 'Edit'}</span>
          </button>

          <button
            type="button"
            onClick={handleConfirmClick}
            disabled={busy}
            className="min-h-[34px] md:min-h-0 px-3 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] hover:brightness-95 disabled:opacity-50 font-bold rounded-[2px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3 h-3" />
            <span>{busy ? 'Saving…' : 'Confirm'}</span>
          </button>

          <button
            type="button"
            onClick={() => onCancel(proposal.actionId)}
            disabled={busy}
            className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F97066] text-[#C7B8AA] hover:text-white rounded-[2px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Cancel</span>
          </button>
        </div>
      )}
    </div>
  );
}

function InteractiveQuizCard({
  quiz,
  evaluation,
  messageId,
  onSubmitQuiz,
  onPracticeConcept,
  onProposeRevision,
}) {
  const [answers, setAnswers] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || evaluation) return;
    setSubmitting(true);
    setErr('');
    const res = await onSubmitQuiz({ messageId, quiz, answers });
    setSubmitting(false);
    if (!res?.ok) {
      setErr(res?.error || 'Could not evaluate quiz.');
    }
  };

  const resultMap = new Map(
    (evaluation?.questionResults || []).map((r) => [r.id, r])
  );

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-2.5 border border-[#4B607F] bg-[#1B1B1B] rounded-[3px] p-3 font-mono text-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3A3A3A] pb-2">
        <div className="flex items-center gap-1.5 font-bold text-[#F3701E]">
          <HelpCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{quiz.title || 'PRACTICE QUIZ'}</span>
        </div>
        <div className="flex items-center gap-1.5 text-[10px]">
          {quiz.sourcePage && (
            <span className="px-1.5 py-0.5 border border-[#4B607F] rounded-[2px] text-[#C7B8AA]">
              Page {quiz.sourcePage}
            </span>
          )}
          {evaluation ? (
            <span
              className={`px-2 py-0.5 rounded-[2px] font-bold ${
                evaluation.scorePct >= 70
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#F3701E] text-[#1B1B1B]'
              }`}
            >
              SCORE: {evaluation.correctCount}/{evaluation.totalQuestions} ({evaluation.scorePct}%)
            </span>
          ) : (
            <span className="px-1.5 py-0.5 bg-[#4B607F] text-white rounded-[2px]">
              {quiz.questions.length} Qs
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {quiz.questions.map((q, idx) => {
          const qr = resultMap.get(q.id);
          return (
            <div
              key={q.id}
              className={`p-2.5 border rounded-[2px] space-y-2 ${
                qr
                  ? qr.isCorrect
                    ? 'border-emerald-600/60 bg-[#1B2621]'
                    : 'border-[#F3701E]/80 bg-[#2A1E1B]'
                  : 'border-[#3A3A3A] bg-[#22252B]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-sans text-xs sm:text-[13px] font-medium text-[#F7F0E8]">
                  {idx + 1}. {q.prompt}
                </p>
                <span className="text-[9px] px-1.5 py-0.5 border border-[#3A3A3A] rounded-[2px] text-[#A39A90] shrink-0">
                  {q.conceptTag}
                </span>
              </div>

              {q.type === 'mcq' ? (
                <div className="space-y-1">
                  {q.options.map((opt, oi) => {
                    const selected = Number(answers[q.id]) === oi;
                    const isRightOpt = evaluation && Number(q.correctIndex) === oi;
                    return (
                      <label
                        key={oi}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-[2px] border text-[11px] cursor-pointer ${
                          evaluation
                            ? isRightOpt
                              ? 'border-emerald-500 bg-emerald-950/50 text-emerald-200'
                              : selected
                                ? 'border-[#F97066] bg-red-950/40 text-red-200'
                                : 'border-[#3A3A3A] text-[#C7B8AA]'
                            : selected
                              ? 'border-[#F3701E] bg-[#4B607F]/30 text-white'
                              : 'border-[#3A3A3A] bg-[#1B1B1B] text-[#E8D8C9] hover:border-[#4B607F]'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${messageId}-${q.id}`}
                          disabled={Boolean(evaluation)}
                          checked={selected}
                          onChange={() =>
                            setAnswers((prev) => ({ ...prev, [q.id]: oi }))
                          }
                          className="shrink-0"
                        />
                        <span className="font-sans break-words">{opt}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  rows={2}
                  disabled={Boolean(evaluation)}
                  value={answers[q.id] || ''}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder="Type your concise answer…"
                  aria-label={`Answer for question ${idx + 1}`}
                  className="w-full p-2 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] font-sans text-xs text-[#F7F0E8] outline-none disabled:opacity-75"
                />
              )}

              {qr && q.explanation && (
                <div className="text-[11px] font-sans text-[#E8D8C9] pt-1 border-t border-[#3A3A3A]">
                  <strong className={qr.isCorrect ? 'text-emerald-400' : 'text-[#F3701E]'}>
                    {qr.isCorrect ? 'Correct:' : 'Review:'}{' '}
                  </strong>
                  {q.explanation}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {err && <div className="text-[11px] text-[#F97066]">{err}</div>}

      {!evaluation ? (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[34px] md:min-h-0 px-3 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[11px] cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Evaluating…' : 'Submit Quiz'}
          </button>
        </div>
      ) : (
        <div className="space-y-2 border-t border-[#3A3A3A] pt-2">
          <div className="font-sans text-xs text-[#E8D8C9] leading-relaxed">
            {renderInlineTokens(evaluation.feedback, `${messageId}-fb`)}
          </div>
          {Array.isArray(evaluation.weakConcepts) && evaluation.weakConcepts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-[#F3701E] font-bold">WEAK CONCEPTS:</span>
              {evaluation.weakConcepts.map((wc) => (
                <span
                  key={wc}
                  className="px-1.5 py-0.5 border border-[#F3701E] text-[#F7F0E8] rounded-[2px] text-[10px]"
                >
                  {wc}
                </span>
              ))}
              <button
                type="button"
                onClick={() => onPracticeConcept?.(evaluation.weakConcepts[0])}
                className="px-2 py-0.5 bg-[#4B607F] text-white rounded-[2px] text-[10px] cursor-pointer"
              >
                Practice Weak Topic
              </button>
              <button
                type="button"
                onClick={() =>
                  onProposeRevision?.({
                    subject: quiz.subject,
                    topic: evaluation.weakConcepts[0],
                    reason: `Scored ${evaluation.scorePct}% on ${quiz.topic}`,
                  })
                }
                className="px-2 py-0.5 bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[10px] cursor-pointer"
              >
                + Propose Revision Task
              </button>
            </div>
          )}
        </div>
      )}
    </form>
  );
}

export default function ChatDesk({
  isOpen,
  onClose,
  chatState = null,
  onOpenClassroomSubject = null,
  kaiPreferences = DEFAULT_KAI_PREFERENCES,
}) {
  // Fallback standalone shared hook when mounted directly without App chatState prop
  const fallbackStore = useSharedKairoChat();
  const store = chatState || fallbackStore;

  const {
    mode,
    switchMode,
    preferredProvider,
    setPreferredProvider,
    learningProfile,
    updateLearningProfile,
    messages,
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
    kaiState,
    voiceState,
    setVoiceActivityState,
    transcribeVoiceBlob,
    updateVoiceTranscript,
    clearVoiceTranscript,
    confirmAndSendVoiceTranscript,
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
    isLoading,
    lastFailedPrompt,
    sarvamStatus,
    compactStats,
    refreshSarvamStatus,
    sendMessage,
    confirmProposal,
    cancelProposal,
    clearHistory,
  } = store;

  const [inputText, setInputText] = useState('');
  const [showPrefs, setShowPrefs] = useState(false);
  const [coachTab, setCoachTab] = useState('chat'); // 'chat' | 'progress'
  const [showPlanBuilder, setShowPlanBuilder] = useState(false);
  const [planGoal, setPlanGoal] = useState('');
  const [planStartDate, setPlanStartDate] = useState(() =>
    new Date(Date.now() + 86400_000).toISOString().split('T')[0]
  );
  const [planTargetDate, setPlanTargetDate] = useState('');
  const [planDailyMinutes, setPlanDailyMinutes] = useState(45);
  const [planPreferredTime, setPlanPreferredTime] = useState('19:00');
  const [planIncludeWeekends, setPlanIncludeWeekends] = useState(true);
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [pdfDropNotice, setPdfDropNotice] = useState('');
  const [copiedVoice, setCopiedVoice] = useState(false);
  const pdfDragDepthRef = useRef(0);

  const voiceRecorder = useVoiceRecorder({
    onActivityChange: (nextState) => setVoiceActivityState?.(nextState),
    onRecordingComplete: ({ blob, mimeType }) => {
      transcribeVoiceBlob?.({ blob, mimeType });
    },
  });

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const pdfInputRef = useRef(null);

  const handleCandidatePdfFile = async (f) => {
    if (!f) return;
    setPdfDropNotice('');
    let sampleText = '';
    const isPdfExt =
      /\.pdf$/i.test(f.name || '') || String(f.type || '').toLowerCase() === 'application/pdf';
    if (!isPdfExt && (f.size || 0) <= 512 * 1024) {
      try {
        sampleText = await f.slice(0, 8192).text();
      } catch {}
    } else if (isPdfExt) {
      try {
        const buf = await f.slice(0, 8).arrayBuffer();
        const headerBytes = new Uint8Array(buf);
        const check = validateFileForImportTarget({
          fileName: f.name,
          mimeType: f.type,
          sizeBytes: f.size,
          headerBytes,
          expectedTarget: 'coach_pdf',
        });
        if (!check.ok) {
          setPdfDropNotice(check.error);
          return;
        }
      } catch {}
    }

    if (!isPdfExt) {
      const check = validateFileForImportTarget({
        fileName: f.name,
        mimeType: f.type,
        sizeBytes: f.size,
        textContent: sampleText,
        expectedTarget: 'coach_pdf',
      });
      setPdfDropNotice(check.error || 'Only PDF syllabus documents are supported here.');
      return;
    }

    if (mode !== 'coach') switchMode('coach');
    selectPdfAttachment?.(f);
  };

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    refreshSarvamStatus();
    setTimeout(() => inputRef.current?.focus(), 100);

    const handleKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, refreshSarvamStatus]);

  const {
    isRecording: isMicRecording,
    cancelRecording: cancelMicRecording,
  } = voiceRecorder;

  // Stop active microphone tracks if ChatDesk closes while recording
  useEffect(() => {
    if (!isOpen && isMicRecording) {
      cancelMicRecording();
    }
  }, [isOpen, isMicRecording, cancelMicRecording]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!inputText.trim() || isLoading) return;
    const msg = inputText;
    setInputText('');
    sound.playClick();
    sendMessage(msg);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!inputText.trim() || isLoading) return;
      const msg = inputText;
      setInputText('');
      sound.playClick();
      sendMessage(msg);
    }
  };

  const activeModelLabel =
    mode === 'coach'
      ? `${sarvamStatus?.model || 'sarvam-105b'} · ${(sarvamStatus?.mode || 'mock').toUpperCase()}`
      : preferredProvider === 'gemini'
        ? 'gemini-2.5-flash'
        : 'llama-3.3-70b-versatile';

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-0 md:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="KAIRO AI & Sarvam Skill Coach"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleCandidatePdfFile(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="Upload Syllabus PDF"
      />
      <div
        onDragEnter={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();
            pdfDragDepthRef.current += 1;
            setIsDraggingPdf(true);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDragLeave={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();
            pdfDragDepthRef.current = Math.max(0, pdfDragDepthRef.current - 1);
            if (pdfDragDepthRef.current === 0) setIsDraggingPdf(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          pdfDragDepthRef.current = 0;
          setIsDraggingPdf(false);
          const f = e.dataTransfer?.files?.[0];
          if (f) handleCandidatePdfFile(f);
        }}
        className={`relative w-full h-[100dvh] md:h-[88vh] md:max-h-[780px] md:max-w-3xl flex flex-col font-mono shadow-none md:shadow-[8px_8px_0px_#1B1B1B] border-0 md:border-2 ${
          isDraggingPdf ? 'md:border-[#F3701E]' : 'md:border-[#1B1B1B]'
        } bg-[#1B1B1B] text-[#F7F0E8] rounded-none md:rounded-[3px] overflow-hidden`}
      >
        {isDraggingPdf && (
          <div className="absolute inset-0 z-30 bg-[#1B1B1B]/90 border-2 border-dashed border-[#F3701E] flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Upload className="w-8 h-8 text-[#F3701E]" />
            <div className="font-pixel text-sm font-bold text-[#F7F0E8]">
              DROP SYLLABUS PDF TO EXTRACT
            </div>
            <div className="text-xs text-[#C7B8AA]">
              PDF files · Up to {CLIENT_MAX_PDF_PAGES} pages per extraction
            </div>
          </div>
        )}
        {/* Terminal Header Bar */}
        <div className="border-b border-[#3A3A3A] bg-[#1B1B1B] text-[#F7F0E8] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'coach' ? (
              <KaiCompanionSvg
                expression={kaiState || 'idle'}
                size={32}
                preferences={kaiPreferences}
              />
            ) : (
              <KairoLogo size={22} />
            )}
            <span className="font-pixel text-xs sm:text-sm tracking-wider font-bold text-[#F7F0E8] truncate">
              {mode === 'coach' ? 'KAI // SKILL COACH' : 'KAIRO AI // TERMINAL'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Mode Switcher: Skill Coach (Sarvam 105B) vs General KAIRO AI */}
            <div
              role="tablist"
              aria-label="AI Assistant Mode"
              className="flex items-center border border-[#4B607F] bg-[#282828] rounded-[2px] text-[10px] font-mono overflow-hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'coach'}
                onClick={() => {
                  sound.playClick();
                  switchMode('coach');
                }}
                className={`min-h-[36px] md:min-h-0 px-2 py-1 cursor-pointer flex items-center gap-1 ${
                  mode === 'coach'
                    ? 'bg-[#F3701E] text-[#1B1B1B] font-bold'
                    : 'text-[#C7B8AA] hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>SKILL COACH</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'general'}
                onClick={() => {
                  sound.playClick();
                  switchMode('general');
                }}
                className={`min-h-[36px] md:min-h-0 px-2 py-1 cursor-pointer ${
                  mode === 'general'
                    ? 'bg-[#4B607F] text-white font-bold'
                    : 'text-[#C7B8AA] hover:text-white'
                }`}
              >
                <span>KAIRO AI</span>
              </button>
            </div>

            {mode === 'general' && (
              <div
                className="flex items-center border border-[#4B607F] bg-[#282828] rounded-[2px] text-[10px] font-mono overflow-hidden"
                title="Select general AI engine"
              >
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setPreferredProvider('gemini');
                  }}
                  className={`min-h-[36px] md:min-h-0 px-2 py-1 cursor-pointer ${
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
                  className={`min-h-[36px] md:min-h-0 px-2 py-1 cursor-pointer ${
                    preferredProvider === 'groq'
                      ? 'bg-[#4B607F] text-white font-bold'
                      : 'text-[#C7B8AA] hover:text-white'
                  }`}
                >
                  GROQ
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (
                  messages.length <= 1 ||
                  window.confirm('Clear AI conversation history?')
                ) {
                  sound.playClick();
                  clearHistory();
                }
              }}
              className="min-h-[36px] md:min-h-0 px-2 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F7F0E8] text-[11px] rounded-[2px] flex items-center gap-1 cursor-pointer"
              title="Clear conversation"
              aria-label="Clear conversation"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onClose?.();
              }}
              className="w-9 h-9 md:w-7 md:h-7 bg-[#282828] text-[#F7F0E8] hover:bg-[#F3701E] hover:text-[#1B1B1B] border border-[#3A3A3A] rounded-[2px] flex items-center justify-center font-bold text-sm cursor-pointer"
              title="Close Terminal Overlay"
              aria-label="Close AI Terminal"
            >
              ×
            </button>
          </div>
        </div>

        {/* Subheader Context, Provider & Budget Guard Status */}
        <div className="border-b border-[#3A3A3A] bg-[#282828] text-[#C7B8AA] px-3.5 py-1.5 text-[11px] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-block w-2 h-2 rounded-full bg-[#F3701E]" />
            <span className="text-[#F7F0E8] font-semibold">
              {mode === 'coach'
                ? `SARVAM (${activeModelLabel})`
                : `${preferredProvider.toUpperCase()} (${activeModelLabel})`}
            </span>
            {mode === 'coach' && sarvamStatus?.budget && (
              <span className="px-1.5 py-0.5 bg-[#1B1B1B] border border-[#3A3A3A] rounded-[2px] text-[10px]">
                Phase Budget Left: {sarvamStatus.budget.remainingSpendable} · Reserve Protected:{' '}
                {sarvamStatus.budget.protectedReserve}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {mode === 'coach' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setCoachTab((t) => (t === 'progress' ? 'chat' : 'progress'));
                  }}
                  className={`px-2 py-0.5 border rounded-[2px] text-[10px] flex items-center gap-1 cursor-pointer ${
                    coachTab === 'progress'
                      ? 'border-[#F3701E] bg-[#F3701E] text-[#1B1B1B] font-bold'
                      : 'border-[#4B607F] text-[#F7F0E8] hover:bg-[#4B607F]'
                  }`}
                >
                  <BarChart2 className="w-3 h-3" />
                  <span>
                    {coachTab === 'progress'
                      ? 'Back to Chat'
                      : `Progress${
                          coachAnalytics?.weakConcepts?.length
                            ? ` (${coachAnalytics.weakConcepts.length} weak)`
                            : ''
                        }`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setShowPrefs((v) => !v);
                  }}
                  className="px-2 py-0.5 border border-[#4B607F] rounded-[2px] text-[10px] text-[#F7F0E8] hover:bg-[#4B607F] flex items-center gap-1 cursor-pointer"
                >
                  <span>
                    {learningProfile.subject || 'Set Skill'} ·{' '}
                    {String(learningProfile.language || 'en').toUpperCase()}
                  </span>
                  {showPrefs ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              </>
            )}
            <span className="text-[10px]">
              KAI:{String(kaiState || 'idle').toUpperCase()} · {compactStats.tasks}t · {compactStats.subjects}s
              {activeDocument ? ` · 📄 ${activeDocument.filename}` : ''}
            </span>
          </div>
        </div>

        {/* Optional Lightweight Learning Preferences Panel (Skill Coach mode only) */}
        {mode === 'coach' && showPrefs && (
          <div className="border-b border-[#3A3A3A] bg-[#22252B] px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-5 gap-2 text-[11px]">
            <div>
              <label className="block text-[9px] text-[#A39A90] mb-0.5">Skill / Subject</label>
              <input
                type="text"
                value={learningProfile.subject}
                onChange={(e) => updateLearningProfile({ subject: e.target.value })}
                placeholder="e.g. Embedded C"
                className="w-full px-2 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
              />
            </div>
            <div>
              <label className="block text-[9px] text-[#A39A90] mb-0.5">Level</label>
              <select
                value={learningProfile.level}
                onChange={(e) => updateLearningProfile({ level: e.target.value })}
                className="w-full px-2 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div>
              <label className="block text-[9px] text-[#A39A90] mb-0.5">Language</label>
              <select
                value={learningProfile.language}
                onChange={(e) => updateLearningProfile({ language: e.target.value })}
                aria-label="Tutor Language"
                className="w-full px-2 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
              >
                <option value="en">English</option>
                <option value="ml">Malayalam (ml)</option>
                <option value="manglish">Mixed Manglish</option>
              </select>
            </div>
            <div>
              <label className="block text-[9px] text-[#A39A90] mb-0.5">Goal</label>
              <input
                type="text"
                value={learningProfile.objective}
                onChange={(e) => updateLearningProfile({ objective: e.target.value })}
                placeholder="e.g. Build fluency"
                className="w-full px-2 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
              />
            </div>
            <div>
              <label className="block text-[9px] text-[#A39A90] mb-0.5">Daily Time (min)</label>
              <input
                type="number"
                min={10}
                max={240}
                value={learningProfile.dailyMinutes}
                onChange={(e) =>
                  updateLearningProfile({ dailyMinutes: Number(e.target.value) || 45 })
                }
                className="w-full px-2 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
              />
            </div>
          </div>
        )}

        {/* Terminal Message Feed OR Phase 4 Evidence-Based Mastery & Weakness View */}
        {mode === 'coach' && coachTab === 'progress' ? (
          <div className="flex-1 bg-[#1B1B1B] p-3.5 sm:p-5 overflow-y-auto space-y-4 font-mono text-xs text-[#F7F0E8]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3A3A3A] pb-2">
              <div>
                <div className="font-pixel text-xs font-bold text-[#F3701E]">
                  EVIDENCE-BASED SKILL PROGRESS &amp; WEAKNESSES
                </div>
                <div className="text-[10px] text-[#A39A90]">
                  Calculated deterministically from quiz attempts &amp; Classroom/Syllabus completion
                </div>
              </div>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setCoachTab('chat');
                  generatePracticeQuiz({});
                }}
                className="px-2.5 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[11px] cursor-pointer"
              >
                + Take Diagnostic Quiz
              </button>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="border border-[#4B607F] bg-[#282828] p-2.5 rounded-[2px]">
                <div className="text-[10px] text-[#A39A90]">LEARNED</div>
                <div className="font-pixel text-base font-bold mt-1">
                  {coachAnalytics?.overall?.learnedPct ?? 0}%
                </div>
                <div className="text-[10px] text-[#C7B8AA]">
                  {coachAnalytics?.overall?.learnedCount ?? 0}/{coachAnalytics?.overall?.totalTopics ?? 0} topics
                </div>
              </div>
              <div className="border border-[#4B607F] bg-[#282828] p-2.5 rounded-[2px]">
                <div className="text-[10px] text-[#A39A90]">REVISED</div>
                <div className="font-pixel text-base font-bold mt-1">
                  {coachAnalytics?.overall?.revisedPct ?? 0}%
                </div>
                <div className="text-[10px] text-[#C7B8AA]">
                  {coachAnalytics?.overall?.revisedCount ?? 0}/{coachAnalytics?.overall?.totalTopics ?? 0} topics
                </div>
              </div>
              <div className="border border-[#4B607F] bg-[#282828] p-2.5 rounded-[2px]">
                <div className="text-[10px] text-[#A39A90]">QUIZ AVG</div>
                <div className="font-pixel text-base font-bold text-[#F3701E] mt-1">
                  {coachAnalytics?.overall?.avgQuizScorePct !== null &&
                  coachAnalytics?.overall?.avgQuizScorePct !== undefined
                    ? `${coachAnalytics.overall.avgQuizScorePct}%`
                    : 'N/A'}
                </div>
                <div className="text-[10px] text-[#C7B8AA]">
                  {coachAnalytics?.overall?.attemptCount ?? 0} attempt(s)
                </div>
              </div>
              <div className="border border-[#4B607F] bg-[#282828] p-2.5 rounded-[2px]">
                <div className="text-[10px] text-[#A39A90]">WEAK FLAGS</div>
                <div className="font-pixel text-base font-bold mt-1">
                  {coachAnalytics?.weakConcepts?.length ?? 0}
                </div>
                <div className="text-[10px] text-[#C7B8AA]">Evidence-backed</div>
              </div>
            </div>

            {/* Subject Mastery Breakdown */}
            {(coachAnalytics?.subjectMastery || []).length > 0 && (
              <div className="border border-[#3A3A3A] bg-[#282828] p-3 rounded-[3px] space-y-2.5">
                <div className="font-bold text-[11px] text-[#E8D8C9]">SUBJECT MASTERY</div>
                {coachAnalytics.subjectMastery.slice(0, 6).map((s) => (
                  <div key={s.subject} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="truncate font-semibold">{s.subject}</span>
                      <span className="text-[#C7B8AA]">
                        LRN {s.learnedCount}/{s.totalTopics} ({s.learnedPct}%) · REV {s.revisedCount}/{s.totalTopics}
                      </span>
                    </div>
                    <ProgressBar value={s.learnedPct} tone="primary" height="h-1.5" />
                  </div>
                ))}
              </div>
            )}

            {/* Weak Concepts & Revision Recommendations */}
            <div className="border border-[#3A3A3A] bg-[#282828] p-3 rounded-[3px] space-y-2.5">
              <div className="font-bold text-[11px] text-[#F3701E]">
                WEAK CONCEPTS &amp; REVISION RECOMMENDATIONS
              </div>
              {(coachAnalytics?.recommendations || []).length === 0 ? (
                <p className="text-[11px] text-[#C7B8AA]">
                  No weaknesses flagged yet. Take a practice quiz or schedule Classroom topics so KAI can track accuracy &amp; revision gaps!
                </p>
              ) : (
                <div className="space-y-2">
                  {coachAnalytics.recommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="border border-[#4B607F] bg-[#1B1B1B] p-2.5 rounded-[2px] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1 py-0.5 rounded-[2px] text-[9px] font-bold ${
                              rec.severity === 'high'
                                ? 'bg-[#F3701E] text-[#1B1B1B]'
                                : 'bg-[#4B607F] text-white'
                            }`}
                          >
                            {rec.severity.toUpperCase()}
                          </span>
                          <span className="font-semibold text-[#F7F0E8] truncate">
                            {rec.topic}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#C7B8AA]">
                          {rec.subject} · {rec.reason}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setCoachTab('chat');
                            sendMessage(`Explain "${rec.topic}" clearly with a practical example.`);
                          }}
                          className="px-2 py-1 border border-[#4B607F] bg-[#282828] hover:bg-[#4B607F] text-[10px] rounded-[2px] cursor-pointer"
                        >
                          Explain
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCoachTab('chat');
                            generatePracticeQuiz({ topic: rec.topic });
                          }}
                          className="px-2 py-1 border border-[#4B607F] bg-[#282828] hover:bg-[#4B607F] text-[10px] rounded-[2px] cursor-pointer"
                        >
                          Quiz
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCoachTab('chat');
                            proposeRevisionTaskForConcept(rec);
                          }}
                          className="px-2 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold text-[10px] rounded-[2px] cursor-pointer"
                        >
                          + Revise Task
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
        <div className="flex-1 bg-[#1B1B1B] p-3.5 sm:p-5 overflow-y-auto space-y-3.5 select-text">
          {messages.map((msg) => {
            const engineBadge = formatEngineBadge(msg);

            if (msg.role === 'system') {
              return (
                <div
                  key={msg.id}
                  className="p-3 border border-[#3A3A3A] bg-[#282828] rounded-[3px] text-[#F7F0E8]"
                >
                  <div className="text-[10px] font-mono text-[#A39A90] mb-1.5 flex items-center justify-between gap-2">
                    <span>SYSTEM</span>
                    <span>{msg.time}</span>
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
                      onClick={() => sendMessage(lastFailedPrompt)}
                      className="px-2.5 py-1 border border-[#F3701E] text-[#F3701E] hover:bg-[#F3701E] hover:text-[#1B1B1B] rounded-[2px] text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex flex-col items-start">
                <div className="max-w-[92%] border border-[#3A3A3A] bg-[#282828] text-[#F7F0E8] rounded-[3px] p-3.5 shadow-[2px_2px_0px_#0D0D0D]">
                  <div className="text-[10px] font-mono text-[#A39A90] mb-2 flex items-center justify-between gap-3 border-b border-[#3A3A3A] pb-1.5">
                    <span className="flex items-center gap-1.5 text-[#F7F0E8] font-semibold">
                      <Terminal className="w-3 h-3 text-[#F3701E]" />
                      <span>{msg.usedProvider === 'sarvam' ? 'KAI · SARVAM' : 'KAIRO AI'}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {engineBadge && (
                        <span
                          className={`px-1.5 py-0.5 border rounded-[2px] text-[9px] ${
                            msg.usedProvider === 'sarvam' && msg.providerMode !== 'live'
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

                  {msg.quiz && (
                    <InteractiveQuizCard
                      quiz={msg.quiz}
                      evaluation={msg.quizEvaluation}
                      messageId={msg.id}
                      onSubmitQuiz={submitQuizAttempt}
                      onPracticeConcept={(wc) => generatePracticeQuiz({ topic: wc })}
                      onProposeRevision={(rec) => proposeRevisionTaskForConcept(rec)}
                    />
                  )}

                  {msg.learningPlanPreview && (
                    <LearningPlanPreviewCard
                      preview={msg.learningPlanPreview}
                      messageId={msg.id}
                      existingTasks={tasks}
                      classroomItems={classroomItems}
                      syllabusItems={syllabusItems}
                      googleEvents={googleEvents}
                      onUpdatePreview={updateLearningPlanPreviewLocal}
                      onConfirm={confirmLearningPlanPreview}
                      onCancel={cancelLearningPlanPreview}
                      onRegenerate={(mid) => {
                        const prevObj = msg.learningPlanPreview;
                        generateLearningPlan({
                          goalPrompt: prevObj?.goalPrompt || prevObj?.plan?.objective,
                          planConfig: prevObj?.scheduleState?.effectiveConfig,
                          replaceMessageId: mid,
                        });
                      }}
                      onOpenPlan={(seriesId) => openPlanFromCoach?.(seriesId)}
                      onExplainTopic={(topicTitle) =>
                        sendMessage(`Explain "${topicTitle}" clearly with one practical example.`)
                      }
                      onQuizTopic={(topicTitle) => generatePracticeQuiz({ topic: topicTitle })}
                      onOpenClassroom={(subj) => {
                        onOpenClassroomSubject?.(subj);
                        onClose?.();
                      }}
                      onOpenProgress={() => setCoachTab('progress')}
                    />
                  )}

                  {Array.isArray(msg.proposals) &&
                    msg.proposals.map((prop) => (
                      <ActionProposalCard
                        key={prop.actionId}
                        proposal={prop}
                        onConfirm={confirmProposal}
                        onCancel={cancelProposal}
                      />
                    ))}
                </div>
              </div>
            );
          })}

          {isLoading && (
            <div className="flex flex-col items-start">
              <div className="border border-[#4B607F] bg-[#282828] px-3.5 py-2.5 rounded-[3px] text-[#F7F0E8] flex items-center gap-2.5">
                <span className="inline-block w-2 h-2 rounded-full bg-[#F3701E] animate-ping" />
                <span className="font-mono text-xs">
                  {mode === 'coach'
                    ? `KAI thinking via Sarvam (${activeModelLabel})…`
                    : `Thinking via ${preferredProvider.toUpperCase()}…`}
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
        )}

        {/* Coach Action Helpers (Skill Coach mode only — keeps composer clean in general mode) */}
        {mode === 'coach' && (
          <div className="border-t border-[#3A3A3A] bg-[#22252B] px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
              {[
                { label: 'Simpler', prompt: 'Explain this more simply with an everyday analogy.' },
                { label: 'Example', prompt: 'Give a concrete step-by-step example.' },
                { label: 'Practice Q', prompt: 'Give me one short practice question to check understanding.' },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    sound.playClick();
                    setCoachTab('chat');
                    sendMessage(btn.prompt);
                  }}
                  className="px-2 py-0.5 border border-[#4B607F] bg-[#282828] hover:bg-[#4B607F] text-[#E8D8C9] rounded-[2px] cursor-pointer disabled:opacity-40"
                >
                  {btn.label}
                </button>
              ))}
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  sound.playClick();
                  setCoachTab('chat');
                  generatePracticeQuiz({});
                }}
                className="px-2 py-0.5 border border-[#F3701E] bg-[#282828] hover:bg-[#F3701E] hover:text-[#1B1B1B] text-[#F3701E] font-bold rounded-[2px] cursor-pointer disabled:opacity-40"
              >
                Quiz Me
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  sound.playClick();
                  setCoachTab('chat');
                  setPlanDailyMinutes(learningProfile.dailyMinutes || 45);
                  setShowPlanBuilder((v) => !v);
                }}
                className={`px-2 py-0.5 border rounded-[2px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                  showPlanBuilder
                    ? 'border-[#F3701E] bg-[#F3701E] text-[#1B1B1B]'
                    : 'border-[#4B607F] bg-[#1B1B1B] hover:border-[#F3701E] text-[#F7F0E8]'
                }`}
              >
                <Calendar className="w-3 h-3" />
                <span>Plan My Learning</span>
              </button>
            </div>
            <div className="flex items-center gap-1 text-[10px]">
              {[
                { id: 'en', label: 'EN' },
                { id: 'ml', label: 'ML' },
                { id: 'manglish', label: 'ML+EN' },
              ].map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    updateLearningProfile({ language: l.id });
                  }}
                  className={`px-1.5 py-0.5 border rounded-[2px] cursor-pointer ${
                    learningProfile.language === l.id
                      ? 'border-[#F3701E] bg-[#F3701E] text-[#1B1B1B] font-bold'
                      : 'border-[#3A3A3A] text-[#C7B8AA]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Compact Learning Plan Builder Strip (Skill Coach mode) */}
        {mode === 'coach' && showPlanBuilder && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (isLoading) return;
              const goal =
                planGoal.trim() ||
                learningProfile.objective ||
                learningProfile.subject ||
                'Improve weak topics from recent progress';
              setShowPlanBuilder(false);
              await generateLearningPlan({
                goalPrompt: goal,
                planConfig: {
                  startDate: planStartDate,
                  targetDate: planTargetDate,
                  dailyMinutes: Number(planDailyMinutes) || 45,
                  preferredTime: planPreferredTime || '19:00',
                  includeWeekends: planIncludeWeekends,
                },
              });
            }}
            className="border-t border-[#F3701E]/60 bg-[#22252B] px-3 py-2.5 space-y-2 text-[11px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#F3701E] text-[10px]">
                PERSONALIZED LEARNING PLAN GENERATOR
              </span>
              <button
                type="button"
                onClick={() => setShowPlanBuilder(false)}
                className="text-[10px] text-[#C7B8AA] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
              <div className="sm:col-span-2">
                <label className="block text-[9px] text-[#A39A90] mb-0.5">
                  Learning Goal (optional if profile set)
                </label>
                <input
                  type="text"
                  aria-label="Learning goal prompt"
                  value={planGoal}
                  onChange={(e) => setPlanGoal(e.target.value)}
                  placeholder="e.g. Teach me Embedded C in 14 days"
                  className="w-full px-2 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8] outline-none"
                />
              </div>
              <div>
                <label className="block text-[9px] text-[#A39A90] mb-0.5">Start Date</label>
                <input
                  type="date"
                  value={planStartDate}
                  onChange={(e) => setPlanStartDate(e.target.value)}
                  className="w-full px-1.5 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
                />
              </div>
              <div>
                <label className="block text-[9px] text-[#A39A90] mb-0.5">Target Date</label>
                <input
                  type="date"
                  value={planTargetDate}
                  onChange={(e) => setPlanTargetDate(e.target.value)}
                  className="w-full px-1.5 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
                />
              </div>
              <div>
                <label className="block text-[9px] text-[#A39A90] mb-0.5">Daily / Time</label>
                <div className="flex gap-1">
                  <select
                    value={String(planDailyMinutes)}
                    onChange={(e) => setPlanDailyMinutes(Number(e.target.value))}
                    className="w-1/2 px-1 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
                  >
                    {[30, 45, 60, 90, 120].map((m) => (
                      <option key={m} value={String(m)}>
                        {m}m
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    value={planPreferredTime}
                    onChange={(e) => setPlanPreferredTime(e.target.value)}
                    className="w-1/2 px-1 py-1 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] text-[#F7F0E8]"
                  />
                </div>
              </div>
              <div className="flex items-end justify-between gap-1.5">
                <label className="flex items-center gap-1 text-[10px] text-[#E8D8C9] pb-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planIncludeWeekends}
                    onChange={(e) => setPlanIncludeWeekends(e.target.checked)}
                  />
                  <span>Wknds</span>
                </label>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="px-2.5 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[10px] cursor-pointer disabled:opacity-40"
                >
                  Generate
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Document Attachment, Page Range Selector & Extraction Progress Strip (Skill Coach) */}
        {pdfDropNotice && (
          <div
            role="alert"
            className="border-t border-[#3A3A3A] bg-[#2D1B1E] px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-[#F97066]"
          >
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{pdfDropNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setPdfDropNotice('')}
              className="underline text-[10px] text-[#E8D8C9] cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
        {mode === 'coach' &&
          (attachedPdf || docJobState.error || activeDocument) && (
            <div className="border-t border-[#3A3A3A] bg-[#22252B] px-3 py-2 space-y-1.5 text-[11px]">
              {attachedPdf && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[#F3701E] shrink-0" />
                    <span className="font-semibold text-[#F7F0E8] truncate max-w-[180px] sm:max-w-[260px]">
                      {attachedPdf.filename}
                    </span>
                    <span className="text-[10px] text-[#A39A90] shrink-0">
                      {formatBytesCompact(attachedPdf.fileSize)} · {attachedPdf.pageCount} pg
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {attachedPdf.pageCount > CLIENT_MAX_PDF_PAGES && (
                      <div className="flex items-center gap-1 text-[10px] bg-[#1B1B1B] border border-[#4B607F] px-1.5 py-0.5 rounded-[2px]">
                        <span className="text-[#C7B8AA]">Pages:</span>
                        <input
                          type="number"
                          min={1}
                          max={attachedPdf.pageCount}
                          value={attachedPdf.startPage}
                          onChange={(e) =>
                            updatePdfPageRange(e.target.value, attachedPdf.endPage)
                          }
                          aria-label="PDF start page"
                          className="w-10 bg-transparent text-center text-[#F7F0E8] outline-none"
                        />
                        <span>-</span>
                        <input
                          type="number"
                          min={attachedPdf.startPage}
                          max={Math.min(
                            attachedPdf.pageCount,
                            attachedPdf.startPage + CLIENT_MAX_PDF_PAGES - 1
                          )}
                          value={attachedPdf.endPage}
                          onChange={(e) =>
                            updatePdfPageRange(attachedPdf.startPage, e.target.value)
                          }
                          aria-label="PDF end page"
                          className="w-10 bg-transparent text-center text-[#F7F0E8] outline-none"
                        />
                      </div>
                    )}

                    {['uploading', 'polling', 'organizing'].includes(docJobState.stage) ? (
                      <button
                        type="button"
                        onClick={cancelPdfExtraction}
                        className="px-2 py-1 border border-[#F97066] text-[#F97066] rounded-[2px] text-[10px] font-bold cursor-pointer"
                      >
                        Cancel ({docJobState.progressPct}%)
                      </button>
                    ) : docJobState.curriculum ? (
                      <button
                        type="button"
                        onClick={() => setDocPreviewOpen(true)}
                        className="px-2.5 py-1 border border-[#1B1B1B] bg-[#4B607F] text-white rounded-[2px] text-[10px] font-bold cursor-pointer"
                      >
                        Open Curriculum Preview
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startPdfExtractionAndOrganize()}
                        className="px-2.5 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] rounded-[2px] text-[10px] font-bold cursor-pointer"
                      >
                        Extract &amp; Preview ({attachedPdf.endPage - attachedPdf.startPage + 1}p)
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={removePdfAttachment}
                      aria-label="Remove PDF attachment"
                      className="p-1 text-[#C7B8AA] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {['uploading', 'polling', 'organizing'].includes(docJobState.stage) && (
                <div className="space-y-1">
                  <div className="w-full h-1.5 bg-[#1B1B1B] border border-[#3A3A3A] overflow-hidden rounded-[2px]">
                    <div
                      className="h-full bg-[#F3701E] transition-all duration-300"
                      style={{ width: `${docJobState.progressPct}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[#C7B8AA]">
                    {docJobState.stage === 'uploading'
                      ? 'Uploading selected PDF pages to Sarvam Document AI…'
                      : docJobState.stage === 'polling'
                        ? 'Extracting text & page structure…'
                        : 'Organizing topics into KAIRO Classroom format via Sarvam 105B…'}
                  </div>
                </div>
              )}

              {docJobState.error && (
                <div role="alert" className="text-[10px] text-[#F97066] flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>{docJobState.error}</span>
                </div>
              )}

              {activeDocument && !attachedPdf && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <span className="text-[#E8D8C9] flex items-center gap-1.5">
                    <FileText className="w-3 h-3 text-[#F3701E]" />
                    <span>
                      Grounded in <strong>{activeDocument.filename}</strong> ({activeDocument.pageCount}{' '}
                      pg) — ask page-specific questions!
                    </span>
                  </span>
                  <div className="flex items-center gap-2">
                    {docJobState.curriculum && (
                      <button
                        type="button"
                        onClick={() => setDocPreviewOpen(true)}
                        className="underline text-[#F3701E] cursor-pointer"
                      >
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={deleteActiveDocument}
                      className="underline text-[#C7B8AA] hover:text-white cursor-pointer"
                    >
                      Clear Doc
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

        {/* Phase 3 Voice Recording, Transcription & Editable Transcript Confirmation Strip */}
        {mode === 'coach' &&
          (voiceRecorder.isRecording ||
            voiceRecorder.micError ||
            voiceState.status !== 'idle') && (
            <div className="border-t border-[#3A3A3A] bg-[#22252B] px-3 py-2 space-y-2 text-[11px]">
              {voiceRecorder.isRecording && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#F3701E] animate-ping shrink-0" />
                    <span className="font-bold text-[#F3701E]">
                      MIC ACTIVE · {String(Math.floor(voiceRecorder.elapsedSec)).padStart(2, '0')}s /{' '}
                      {voiceRecorder.maxDurationSec}s
                    </span>
                    <div
                      aria-label="Live microphone audio level"
                      className="w-20 h-2 bg-[#1B1B1B] border border-[#4B607F] rounded-[2px] overflow-hidden"
                    >
                      <div
                        className="h-full bg-[#F3701E] transition-all duration-75"
                        style={{ width: `${Math.max(6, voiceRecorder.audioLevel)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => voiceRecorder.cancelRecording()}
                      className="px-2.5 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F97066] text-[#C7B8AA] hover:text-white rounded-[2px] text-[10px] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => voiceRecorder.stopRecording()}
                      className="px-2.5 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop &amp; Transcribe</span>
                    </button>
                  </div>
                </div>
              )}

              {voiceState.status === 'transcribing' && !voiceRecorder.isRecording && (
                <div className="flex items-center gap-2 text-[#E8D8C9]">
                  <span className="inline-block w-2 h-2 rounded-full bg-[#F3701E] animate-ping" />
                  <span>Transcribing speech via Sarvam Saaras v4…</span>
                </div>
              )}

              {(voiceRecorder.micError || voiceState.error) && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 text-[#F97066]"
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{voiceRecorder.micError || voiceState.error}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      voiceRecorder.setMicError('');
                      clearVoiceTranscript();
                    }}
                    className="underline text-[10px] text-[#C7B8AA] hover:text-white cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {voiceState.status === 'review' && !voiceRecorder.isRecording && (
                <div className="space-y-2 border border-[#4B607F] bg-[#1B1B1B] p-2.5 rounded-[3px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-[#F3701E]">VOICE TRANSCRIPT REVIEW</span>
                      <span className="px-1.5 py-0.5 border border-[#4B607F] rounded-[2px] text-[#E8D8C9]">
                        {voiceState.model} · {String(voiceState.mode || 'mock').toUpperCase()}
                      </span>
                      {voiceState.detectedLanguage && (
                        <span className="px-1.5 py-0.5 bg-[#4B607F] text-white rounded-[2px]">
                          {voiceState.detectedLanguage}
                        </span>
                      )}
                      {voiceState.sttMode === 'codemix' && (
                        <span className="px-1.5 py-0.5 border border-[#3A3A3A] text-[#C7B8AA] rounded-[2px]">
                          ML+EN Mix
                        </span>
                      )}
                    </div>
                    {voiceRecorder.previewUrl && (
                      <audio
                        controls
                        src={voiceRecorder.previewUrl}
                        className="h-6 max-w-[180px]"
                        aria-label="Recorded voice preview"
                      />
                    )}
                  </div>

                  <textarea
                    rows={2}
                    value={voiceState.transcript}
                    onChange={(e) => updateVoiceTranscript(e.target.value)}
                    aria-label="Edit voice transcript"
                    className="w-full resize-y bg-[#282828] text-[#F7F0E8] font-sans text-sm md:text-xs p-2 border border-[#4B607F] rounded-[2px] outline-none"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(voiceState.transcript || '');
                          setCopiedVoice(true);
                          setTimeout(() => setCopiedVoice(false), 1800);
                        }}
                        className="px-2 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-white text-[#C7B8AA] hover:text-white rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedVoice ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearVoiceTranscript();
                          voiceRecorder.clearAudioPreview();
                          voiceRecorder.startRecording();
                        }}
                        className="px-2 py-1 border border-[#4B607F] bg-[#282828] hover:border-white text-[#E8D8C9] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Mic className="w-3 h-3" />
                        <span>Re-record</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearVoiceTranscript();
                          voiceRecorder.clearAudioPreview();
                        }}
                        className="px-2 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F97066] text-[#C7B8AA] hover:text-white rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>Cancel</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={!String(voiceState.transcript || '').trim() || isLoading}
                      onClick={() => {
                        const finalText = voiceState.transcript;
                        voiceRecorder.clearAudioPreview();
                        confirmAndSendVoiceTranscript(finalText);
                      }}
                      className="px-3 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-3 h-3" />
                      <span>Send to KAI</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

        {/* Multiline Message Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-[#3A3A3A] bg-[#F7F0E8] text-[#1B1B1B] p-2.5 flex items-end gap-2"
        >
          {mode === 'coach' && (
            <>
              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                disabled={isLoading || ['uploading', 'polling', 'organizing'].includes(docJobState.stage)}
                title="Attach Syllabus PDF (max 5 pages per extraction)"
                aria-label="Attach Syllabus PDF"
                className="min-h-[40px] h-10 px-2.5 border border-[#1B1B1B] bg-[#FFF9F2] hover:bg-[#E8D8C9] text-[#1B1B1B] rounded-[3px] flex items-center gap-1 text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Paperclip className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">PDF</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (voiceRecorder.isRecording) voiceRecorder.stopRecording();
                  else {
                    clearVoiceTranscript();
                    voiceRecorder.startRecording();
                  }
                }}
                disabled={isLoading || voiceState.status === 'transcribing'}
                title={
                  voiceRecorder.isRecording
                    ? 'Stop & Transcribe voice recording'
                    : 'Record voice question (max 20s, English / Malayalam / Manglish)'
                }
                aria-label={voiceRecorder.isRecording ? 'Stop Recording' : 'Record Voice Question'}
                className={`min-h-[40px] h-10 px-2.5 border border-[#1B1B1B] rounded-[3px] flex items-center gap-1 text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-40 ${
                  voiceRecorder.isRecording
                    ? 'bg-[#F3701E] text-[#1B1B1B] animate-pulse'
                    : 'bg-[#FFF9F2] hover:bg-[#E8D8C9] text-[#1B1B1B]'
                }`}
              >
                {voiceRecorder.isRecording ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {voiceRecorder.isRecording ? `${voiceRecorder.elapsedSec}s` : 'Mic'}
                </span>
              </button>
            </>
          )}

          <textarea
            ref={inputRef}
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            aria-label="Message KAIRO AI"
            className="flex-1 resize-none bg-[#FFF9F2] text-[#1B1B1B] font-sans text-base md:text-sm py-2 px-3 border border-[#C7B8AA] focus:border-[#1B1B1B] rounded-[3px] outline-none"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            className="min-h-[40px] h-10 px-4 border-[1.5px] border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] hover:brightness-95 disabled:opacity-40 font-mono font-bold text-xs rounded-[3px] flex items-center gap-1.5 shadow-[2px_2px_0px_#1B1B1B] cursor-pointer shrink-0 transition-all duration-150"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>

      <DocExtractionPreviewModal
        isOpen={Boolean(docJobState.previewOpen)}
        onClose={() => setDocPreviewOpen(false)}
        job={docJobState.job}
        initialCurriculum={docJobState.curriculum}
        onConfirmImport={confirmCurriculumImport}
        onOpenClassroomSubject={(subj) => {
          onOpenClassroomSubject?.(subj);
          onClose?.();
        }}
      />
    </div>
  );
}
