import React, { useState } from 'react';
import {
  Calendar,
  Check,
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  BookOpen,
  HelpCircle,
  BarChart2,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import {
  recalculatePlanScheduleMetrics,
  scheduleLearningPlanMilestones,
} from '../utils/learningPlanScheduler';

const ACTIVITY_COLORS = {
  Learn: 'bg-[#4B607F] text-white',
  Practise: 'bg-[#2E6F40] text-white',
  Quiz: 'bg-[#F3701E] text-[#1B1B1B]',
  Revise: 'bg-[#8B5CF6] text-white',
  Project: 'bg-[#0F766E] text-white',
  Assessment: 'bg-[#B91C1C] text-white',
};

export default function LearningPlanPreviewCard({
  preview,
  messageId,
  existingTasks = [],
  classroomItems = [],
  syllabusItems = [],
  googleEvents = [],
  onUpdatePreview,
  onConfirm,
  onCancel,
  onRegenerate,
  onOpenPlan,
  onExplainTopic,
  onQuizTopic,
  onOpenClassroom,
  onOpenProgress,
}) {
  const [showPrefs, setShowPrefs] = useState(false);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneActivity, setNewMilestoneActivity] = useState('Practise');
  const [busy, setBusy] = useState(false);
  const [cardError, setCardError] = useState('');

  if (!preview || !preview.plan || !preview.scheduleState) return null;

  const { plan, scheduleState, status, confirmedSeriesId, providerMode } = preview;
  const sessions = scheduleState.sessions || [];
  const cfg = scheduleState.effectiveConfig || {};
  const isConfirmed = status === 'confirmed';
  const isCancelled = status === 'cancelled';
  const isEditable = !isConfirmed && !isCancelled;

  const applyScheduleRecompute = (nextSessions, nextCfg = cfg) => {
    const recalculated = recalculatePlanScheduleMetrics({
      sessions: nextSessions,
      targetDate: nextCfg.targetDate || '',
      startDate: nextCfg.startDate,
      preferredTime: nextCfg.preferredTime || '19:00',
      dailyMinutes: nextCfg.dailyMinutes || 45,
      includeWeekends: nextCfg.includeWeekends !== false,
      preferredWeekdays: nextCfg.preferredWeekdays || [0, 1, 2, 3, 4, 5, 6],
      priority: nextCfg.priority || 'MEDIUM',
      reminder: nextCfg.reminder || '15m',
      existingTasks,
      classroomItems,
      syllabusItems,
      googleEvents,
    });
    onUpdatePreview(messageId, (curr) => ({
      ...curr,
      scheduleState: recalculated,
    }));
  };

  const handlePreferenceChange = (patch) => {
    if (!isEditable) return;
    const mergedCfg = { ...cfg, ...patch };
    // Clear manual overrides if changing startDate/dailyMinutes/weekends globally so dates reflow cleanly
    const cleanMilestones = sessions.map((s) => ({
      ...s,
      manualDate: undefined,
      manualTime: undefined,
    }));
    const nextSchedule = scheduleLearningPlanMilestones({
      plan: { ...plan, milestones: cleanMilestones },
      planConfig: mergedCfg,
      existingTasks,
      classroomItems,
      syllabusItems,
      googleEvents,
    });
    onUpdatePreview(messageId, (curr) => ({
      ...curr,
      scheduleState: nextSchedule,
    }));
  };

  const handleSessionChange = (idx, patch) => {
    if (!isEditable) return;
    const next = sessions.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    applyScheduleRecompute(next);
  };

  const handleMoveSession = (idx, dir) => {
    if (!isEditable) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= sessions.length) return;
    const copy = [...sessions];
    const tmp = copy[idx];
    copy[idx] = copy[targetIdx];
    copy[targetIdx] = tmp;
    // Swap their assigned slots sequentially when reordering unless locked
    applyScheduleRecompute(copy);
  };

  const handleRemoveSession = (idx) => {
    if (!isEditable || sessions.length <= 1) return;
    const next = sessions.filter((_, i) => i !== idx);
    applyScheduleRecompute(next);
  };

  const handleAddMilestone = (e) => {
    e.preventDefault();
    if (!isEditable || !newMilestoneTitle.trim()) return;
    const lastDate = sessions[sessions.length - 1]?.date || cfg.startDate;
    const next = [
      ...sessions,
      {
        id: `ms_custom_${Date.now()}`,
        title: newMilestoneTitle.trim().slice(0, 120),
        activityType: newMilestoneActivity,
        durationMinutes: Math.min(60, cfg.dailyMinutes || 45),
        prerequisites: [],
        expectedOutcome: 'Custom study milestone added during preview.',
        weaknessRef: null,
        linkedTopicRef: null,
        included: true,
        date: lastDate,
        time: cfg.preferredTime || '19:00',
      },
    ];
    setNewMilestoneTitle('');
    applyScheduleRecompute(next);
  };

  const handleApplySuggestedPace = () => {
    if (!isEditable) return;
    const bumped = Math.min(240, Math.max((cfg.dailyMinutes || 45) + 30, 90));
    handlePreferenceChange({ dailyMinutes: bumped });
  };

  const handleConfirmClick = async () => {
    if (!isEditable || busy) return;
    setCardError('');
    setBusy(true);
    const res = await onConfirm(messageId);
    setBusy(false);
    if (!res?.ok) {
      setCardError(res?.error || 'Could not confirm learning plan.');
    }
  };

  const includedCount = sessions.filter((s) => s.included !== false).length;
  const totalHoursLabel =
    scheduleState.totalMinutes >= 60
      ? `${(scheduleState.totalMinutes / 60).toFixed(1)}h`
      : `${scheduleState.totalMinutes}m`;
  const firstSession = sessions.find((s) => s.included !== false) || sessions[0];
  const firstLinkedSubject = sessions.find((s) => s.linkedTopicRef?.subject)?.linkedTopicRef?.subject;

  return (
    <div
      data-testid="learning-plan-preview-card"
      className={`mt-2.5 border rounded-[3px] p-3 font-mono text-xs space-y-2.5 ${
        isConfirmed
          ? 'border-emerald-500/70 bg-[#1B2621]'
          : isCancelled
            ? 'border-[#3A3A3A] bg-[#1E1E1E] opacity-70'
            : 'border-[#F3701E] bg-[#181A1F]'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3A3A3A] pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#F3701E]">
              LEARNING PLAN PREVIEW
            </span>
            <span className="px-1.5 py-0.5 border border-[#4B607F] rounded-[2px] text-[9px] text-[#C7B8AA]">
              {String(providerMode || 'mock').toUpperCase()}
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
              {isConfirmed ? 'SCHEDULED' : isCancelled ? 'CANCELLED' : 'EDITABLE PREVIEW'}
            </span>
          </div>
          <h4 className="font-pixel text-xs sm:text-[13px] font-bold text-[#F7F0E8] mt-1 break-words">
            {plan.title}
          </h4>
        </div>

        {isEditable && (
          <button
            type="button"
            onClick={() => setShowPrefs((v) => !v)}
            className="min-h-[34px] md:min-h-0 px-2 py-1 border border-[#4B607F] bg-[#22252B] hover:border-[#F3701E] text-[#E8D8C9] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>{showPrefs ? 'Hide Schedule Rules' : 'Schedule Rules'}</span>
          </button>
        )}
      </div>

      {/* Objective + Rationale + Focus Areas */}
      <div className="space-y-1.5 text-[11px] font-sans text-[#E8D8C9]">
        {plan.objective && (
          <div>
            <strong className="text-[#F7F0E8] font-mono text-[10px] uppercase">Objective: </strong>
            {plan.objective}
          </div>
        )}
        {plan.rationale && (
          <div className="text-[#C7B8AA] text-[11px] leading-snug">{plan.rationale}</div>
        )}
        {Array.isArray(plan.focusAreas) && plan.focusAreas.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <span className="font-mono text-[9px] uppercase text-[#A39A90]">Focus:</span>
            {plan.focusAreas.map((fa) => (
              <span
                key={fa}
                className="font-mono text-[10px] px-1.5 py-0.5 border border-[#F3701E]/60 bg-[#2A1E1B] text-[#F7F0E8] rounded-[2px]"
              >
                {fa}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Deterministic Plan Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] bg-[#1B1B1B] border border-[#3A3A3A] p-2 rounded-[2px]">
        <div>
          <div className="text-[#A39A90]">SESSIONS</div>
          <div className="font-bold text-[#F7F0E8]">{includedCount} active</div>
        </div>
        <div>
          <div className="text-[#A39A90]">TOTAL STUDY</div>
          <div className="font-bold text-[#F3701E]">{totalHoursLabel}</div>
        </div>
        <div>
          <div className="text-[#A39A90]">START → END</div>
          <div className="font-bold text-[#F7F0E8] truncate">
            {cfg.startDate?.slice(5) || '—'} → {scheduleState.estimatedCompletionDate?.slice(5) || '—'}
          </div>
        </div>
        <div>
          <div className="text-[#A39A90]">CONFLICTS</div>
          <div
            className={`font-bold ${
              scheduleState.conflictsCount > 0 ? 'text-[#F3701E]' : 'text-emerald-400'
            }`}
          >
            {scheduleState.conflictsCount > 0 ? `${scheduleState.conflictsCount} flagged` : 'Clear'}
          </div>
        </div>
      </div>

      {/* Warnings & Feasibility */}
      {Array.isArray(scheduleState.warnings) && scheduleState.warnings.length > 0 && (
        <div
          role="alert"
          className="border border-[#F3701E] bg-[#2D1F17] p-2 rounded-[2px] space-y-1.5 text-[11px] font-sans text-[#F7F0E8]"
        >
          {scheduleState.warnings.map((w, wi) => (
            <div key={wi} className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-[#F3701E] shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
          {isEditable && scheduleState.exceedsDeadline && scheduleState.suggestedAdjustment && (
            <button
              type="button"
              onClick={handleApplySuggestedPace}
              className="font-mono text-[10px] px-2 py-1 border border-[#F3701E] bg-[#1B1B1B] text-[#F3701E] hover:bg-[#F3701E] hover:text-[#1B1B1B] rounded-[2px] cursor-pointer"
            >
              Adjust Daily Pace Locally (0 AI credits)
            </button>
          )}
        </div>
      )}

      {/* Local Schedule Preferences Bar (0 AI calls) */}
      {isEditable && showPrefs && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 bg-[#22252B] border border-[#4B607F] rounded-[2px] text-[10px]">
          <div>
            <label className="block text-[#A39A90] mb-0.5">Start Date</label>
            <input
              type="date"
              value={cfg.startDate || ''}
              onChange={(e) => handlePreferenceChange({ startDate: e.target.value })}
              className="w-full px-1.5 py-1 bg-[#1B1B1B] border border-[#4B607F] text-[#F7F0E8] rounded-[2px]"
            />
          </div>
          <div>
            <label className="block text-[#A39A90] mb-0.5">Target Deadline</label>
            <input
              type="date"
              value={cfg.targetDate || ''}
              onChange={(e) => handlePreferenceChange({ targetDate: e.target.value })}
              className="w-full px-1.5 py-1 bg-[#1B1B1B] border border-[#4B607F] text-[#F7F0E8] rounded-[2px]"
            />
          </div>
          <div>
            <label className="block text-[#A39A90] mb-0.5">Study Time</label>
            <input
              type="time"
              value={cfg.preferredTime || '19:00'}
              onChange={(e) => handlePreferenceChange({ preferredTime: e.target.value })}
              className="w-full px-1.5 py-1 bg-[#1B1B1B] border border-[#4B607F] text-[#F7F0E8] rounded-[2px]"
            />
          </div>
          <div>
            <label className="block text-[#A39A90] mb-0.5">Daily Min</label>
            <select
              value={String(cfg.dailyMinutes || 45)}
              onChange={(e) => handlePreferenceChange({ dailyMinutes: Number(e.target.value) })}
              className="w-full px-1.5 py-1 bg-[#1B1B1B] border border-[#4B607F] text-[#F7F0E8] rounded-[2px]"
            >
              {[30, 45, 60, 90, 120].map((m) => (
                <option key={m} value={String(m)}>
                  {m} min/day
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-1.5 cursor-pointer py-1 text-[#E8D8C9]">
              <input
                type="checkbox"
                checked={cfg.includeWeekends !== false}
                onChange={(e) => handlePreferenceChange({ includeWeekends: e.target.checked })}
              />
              <span>Weekends</span>
            </label>
          </div>
        </div>
      )}

      {/* Editable Milestones List */}
      <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
        {sessions.map((s, idx) => {
          const isIncluded = s.included !== false;
          const badgeClass = ACTIVITY_COLORS[s.activityType] || ACTIVITY_COLORS.Learn;
          return (
            <div
              key={s.id || idx}
              className={`border rounded-[2px] p-2 space-y-1.5 ${
                !isIncluded
                  ? 'border-[#333] bg-[#161616] opacity-55'
                  : s.conflicts?.length > 0
                    ? 'border-[#F3701E]/80 bg-[#231D1A]'
                    : 'border-[#3A3A3A] bg-[#22252B]'
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5 justify-between">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {isEditable && (
                    <input
                      type="checkbox"
                      aria-label={`Include milestone ${idx + 1}`}
                      checked={isIncluded}
                      onChange={(e) => handleSessionChange(idx, { included: e.target.checked })}
                      className="shrink-0 cursor-pointer"
                    />
                  )}
                  <span className="text-[10px] text-[#A39A90] shrink-0">#{idx + 1}</span>
                  <span className={`px-1.5 py-0.5 rounded-[2px] text-[9px] font-bold shrink-0 ${badgeClass}`}>
                    {s.activityType}
                  </span>
                  {isEditable ? (
                    <input
                      type="text"
                      aria-label={`Milestone ${idx + 1} title`}
                      value={s.title}
                      onChange={(e) => handleSessionChange(idx, { title: e.target.value })}
                      className="flex-1 min-w-[140px] px-1.5 py-0.5 bg-[#1B1B1B] border border-[#3A3A3A] focus:border-[#F3701E] text-[#F7F0E8] rounded-[2px] font-sans text-xs outline-none"
                    />
                  ) : (
                    <span className="font-sans text-xs font-medium text-[#F7F0E8] truncate">
                      {s.title}
                    </span>
                  )}
                </div>

                {isEditable && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveSession(idx, -1)}
                      disabled={idx === 0}
                      title="Move up"
                      className="p-1 border border-[#3A3A3A] text-[#C7B8AA] hover:text-white disabled:opacity-35 rounded-[2px] cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveSession(idx, 1)}
                      disabled={idx === sessions.length - 1}
                      title="Move down"
                      className="p-1 border border-[#3A3A3A] text-[#C7B8AA] hover:text-white disabled:opacity-35 rounded-[2px] cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSession(idx)}
                      disabled={sessions.length <= 1}
                      title="Remove milestone"
                      className="p-1 border border-[#3A3A3A] text-[#C7B8AA] hover:text-[#F97066] disabled:opacity-35 rounded-[2px] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {/* Date / Time / Duration Row */}
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#C7B8AA] pl-0.5">
                {isEditable ? (
                  <>
                    <label className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-[#4B607F]" />
                      <input
                        type="date"
                        aria-label={`Milestone ${idx + 1} date`}
                        value={s.date || ''}
                        onChange={(e) =>
                          handleSessionChange(idx, { date: e.target.value, manualDate: e.target.value })
                        }
                        className="px-1 py-0.5 bg-[#1B1B1B] border border-[#3A3A3A] text-[#F7F0E8] rounded-[2px]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#4B607F]" />
                      <input
                        type="time"
                        aria-label={`Milestone ${idx + 1} time`}
                        value={s.time || '19:00'}
                        onChange={(e) =>
                          handleSessionChange(idx, { time: e.target.value, manualTime: e.target.value })
                        }
                        className="px-1 py-0.5 bg-[#1B1B1B] border border-[#3A3A3A] text-[#F7F0E8] rounded-[2px]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1">
                      <span>Dur:</span>
                      <input
                        type="number"
                        min={15}
                        max={180}
                        step={5}
                        value={s.durationMinutes || 45}
                        onChange={(e) =>
                          handleSessionChange(idx, {
                            durationMinutes: Math.max(15, Math.min(180, Number(e.target.value) || 45)),
                          })
                        }
                        className="w-12 px-1 py-0.5 bg-[#1B1B1B] border border-[#3A3A3A] text-[#F7F0E8] rounded-[2px]"
                      />
                      <span>m</span>
                    </label>
                  </>
                ) : (
                  <span>
                    {s.date} · {s.time} · {s.durationMinutes}m
                  </span>
                )}

                {s.linkedTopicRef?.topic && (
                  <span className="px-1.5 py-0.5 border border-[#4B607F] rounded-[2px] text-[9px] text-[#E8D8C9]">
                    Linked: {s.linkedTopicRef.topic}
                  </span>
                )}
                {s.weaknessRef && (
                  <span className="px-1.5 py-0.5 border border-[#F3701E]/70 rounded-[2px] text-[9px] text-[#F3701E]">
                    Weakness: {s.weaknessRef}
                  </span>
                )}
              </div>

              {s.expectedOutcome && (
                <div className="text-[10px] font-sans text-[#A39A90] pl-0.5">
                  Outcome: {s.expectedOutcome}
                </div>
              )}

              {Array.isArray(s.conflicts) && s.conflicts.length > 0 && (
                <div className="text-[10px] font-mono text-[#F3701E] pl-0.5">
                  Overlap: {s.conflicts.map((c) => c.label).join(' · ')}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Custom Milestone Inline */}
      {isEditable && (
        <form onSubmit={handleAddMilestone} className="flex flex-wrap gap-1.5 pt-0.5">
          <input
            type="text"
            value={newMilestoneTitle}
            onChange={(e) => setNewMilestoneTitle(e.target.value)}
            placeholder="Add extra milestone or practice session…"
            className="flex-1 min-w-[160px] px-2 py-1 bg-[#1B1B1B] border border-[#3A3A3A] focus:border-[#F3701E] text-[#F7F0E8] rounded-[2px] font-sans text-xs outline-none"
          />
          <select
            value={newMilestoneActivity}
            onChange={(e) => setNewMilestoneActivity(e.target.value)}
            className="px-1.5 py-1 bg-[#1B1B1B] border border-[#3A3A3A] text-[#E8D8C9] rounded-[2px] text-[10px]"
          >
            {['Learn', 'Practise', 'Quiz', 'Revise', 'Project', 'Assessment'].map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!newMilestoneTitle.trim()}
            className="min-h-[32px] md:min-h-0 px-2.5 py-1 border border-[#4B607F] bg-[#282828] hover:border-[#F3701E] disabled:opacity-40 text-[#F7F0E8] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Add Step</span>
          </button>
        </form>
      )}

      {cardError && <div className="text-[#F97066] text-[11px]">{cardError}</div>}

      {/* Editable Confirmation Action Bar */}
      {isEditable && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#3A3A3A]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleConfirmClick}
              disabled={busy || includedCount === 0}
              className="min-h-[36px] md:min-h-0 px-3 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] hover:brightness-95 disabled:opacity-50 font-bold rounded-[2px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{busy ? 'Scheduling Plan…' : `Confirm & Schedule (${includedCount})`}</span>
            </button>

            <button
              type="button"
              onClick={() => onCancel(messageId)}
              disabled={busy}
              className="min-h-[36px] md:min-h-0 px-2.5 py-1 border border-[#3A3A3A] bg-[#282828] hover:border-[#F97066] text-[#C7B8AA] hover:text-white rounded-[2px] text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Cancel</span>
            </button>
          </div>

          {onRegenerate && (
            <button
              type="button"
              onClick={() => onRegenerate(messageId)}
              disabled={busy}
              title="Explicitly ask Sarvam 105B to regenerate milestone topics"
              className="min-h-[34px] md:min-h-0 px-2 py-1 border border-[#4B607F] bg-[#22252B] hover:border-[#F3701E] text-[#C7B8AA] hover:text-white rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Regenerate Plan</span>
            </button>
          )}
        </div>
      )}

      {/* Post-Confirmation Connected KAIRO Actions (Section 10) */}
      {isConfirmed && (
        <div className="pt-2 border-t border-emerald-700/50 space-y-2">
          <div className="text-emerald-400 text-[11px] font-medium">
            Created Task Plan with {includedCount} sessions in Task Desk, Calendar &amp; Plan Analytics.
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenPlan && (
              <button
                type="button"
                onClick={() => onOpenPlan(confirmedSeriesId)}
                className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-bold rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open Task Plan</span>
              </button>
            )}
            {firstSession && onExplainTopic && (
              <button
                type="button"
                onClick={() => onExplainTopic(firstSession.title)}
                className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#4B607F] bg-[#282828] hover:border-[#F3701E] text-[#F7F0E8] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <BookOpen className="w-3 h-3" />
                <span>Explain Next</span>
              </button>
            )}
            {firstSession && onQuizTopic && (
              <button
                type="button"
                onClick={() => onQuizTopic(firstSession.title)}
                className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#4B607F] bg-[#282828] hover:border-[#F3701E] text-[#F7F0E8] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle className="w-3 h-3" />
                <span>Quiz Milestone 1</span>
              </button>
            )}
            {firstLinkedSubject && onOpenClassroom && (
              <button
                type="button"
                onClick={() => onOpenClassroom(firstLinkedSubject)}
                className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#4B607F] bg-[#282828] hover:border-[#F3701E] text-[#F7F0E8] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Classroom</span>
              </button>
            )}
            {onOpenProgress && (
              <button
                type="button"
                onClick={onOpenProgress}
                className="min-h-[34px] md:min-h-0 px-2.5 py-1 border border-[#4B607F] bg-[#282828] hover:border-[#F3701E] text-[#F7F0E8] rounded-[2px] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <BarChart2 className="w-3 h-3" />
                <span>Review Progress</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
