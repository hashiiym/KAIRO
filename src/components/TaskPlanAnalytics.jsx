import React, { useMemo, useState } from 'react';
import { Sparkles, CheckCircle2, Clock, AlertTriangle } from 'lucide-react';
import ProgressBar from './ui/ProgressBar';
import RetroButton from './ui/RetroButton';
import { computePlanAnalytics } from '../utils/taskScheduling';
import { supabase } from '../utils/storage';
import { requireAuthenticatedUser } from '../utils/authGuard';

function PlannedVsActualChart({ weeklySeries = [], totalTasks = 0 }) {
  if (weeklySeries.length === 0 || totalTasks === 0) {
    return (
      <div className="p-4 text-center text-[11px] text-[var(--kairo-muted)] border border-dashed border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)]">
        Insufficient historical data to plot Planned vs. Actual trajectory yet.
      </div>
    );
  }

  const w = 540;
  const h = 156;
  const padL = 32;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxY = Math.max(1, totalTasks);

  const getX = (idx) =>
    weeklySeries.length === 1
      ? padL + plotW / 2
      : padL + (idx / (weeklySeries.length - 1)) * plotW;
  const getY = (val) => padT + plotH - (Math.min(maxY, val) / maxY) * plotH;

  const plannedPoints = weeklySeries.map((pt, i) => `${getX(i)},${getY(pt.cumPlanned)}`).join(' ');
  const actualPoints = weeklySeries.map((pt, i) => `${getX(i)},${getY(pt.cumActual)}`).join(' ');

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="Planned versus actual cumulative progress line chart"
        className="w-full h-auto block select-none"
      >
        {[0, Math.ceil(maxY / 2), maxY].map((tick, idx) => {
          const y = getY(tick);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke="var(--kairo-border-subtle)"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text
                x={padL - 4}
                y={y + 3}
                textAnchor="end"
                fill="var(--kairo-muted)"
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {weeklySeries.length > 1 && (
          <>
            <polyline
              fill="none"
              stroke="var(--kairo-primary)"
              strokeWidth="2"
              strokeDasharray="4 3"
              points={plannedPoints}
            />
            <polyline
              fill="none"
              stroke="var(--kairo-accent)"
              strokeWidth="2.5"
              points={actualPoints}
            />
          </>
        )}

        {weeklySeries.map((pt, idx) => (
          <g key={pt.weekStart}>
            <circle
              cx={getX(idx)}
              cy={getY(pt.cumPlanned)}
              r="3"
              fill="var(--kairo-primary)"
            />
            <circle
              cx={getX(idx)}
              cy={getY(pt.cumActual)}
              r="3.5"
              fill="var(--kairo-accent)"
            />
            <text
              x={getX(idx)}
              y={h - 6}
              textAnchor="middle"
              fill="var(--kairo-muted)"
              fontSize="9"
              fontFamily="IBM Plex Mono, monospace"
            >
              {pt.label}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex items-center justify-end gap-4 text-[10px] font-mono text-[var(--kairo-muted)] pt-1">
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-0.5 bg-[var(--kairo-primary)]" />
          <span>Planned</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-0.5 bg-[var(--kairo-accent)]" />
          <span>Actual</span>
        </span>
      </div>
    </div>
  );
}

function WeeklyCompletionBarChart({ weeklySeries = [] }) {
  if (weeklySeries.length === 0) {
    return (
      <div className="p-4 text-center text-[11px] text-[var(--kairo-muted)] border border-dashed border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)]">
        No weekly completion activity recorded yet.
      </div>
    );
  }

  const maxWeekVal = Math.max(
    1,
    ...weeklySeries.map((w) => Math.max(w.plannedInWeek, w.completedInWeek))
  );
  const svgW = 540;
  const svgH = 156;
  const padL = 28;
  const padR = 12;
  const padT = 16;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const slotW = plotW / weeklySeries.length;
  const barW = Math.max(8, Math.min(28, Math.floor(slotW * 0.34)));

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="img"
        aria-label="Weekly planned versus completed tasks bar chart"
        className="w-full h-auto block select-none"
      >
        {[0, Math.ceil(maxWeekVal / 2), maxWeekVal].map((tick, idx) => {
          const y = padT + plotH - (tick / maxWeekVal) * plotH;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={svgW - padR}
                y2={y}
                stroke="var(--kairo-border-subtle)"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text
                x={padL - 4}
                y={y + 3}
                textAnchor="end"
                fill="var(--kairo-muted)"
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {weeklySeries.map((wk, i) => {
          const centerX = padL + i * slotW + slotW / 2;
          const plannedH = wk.plannedInWeek > 0 ? Math.max(3, (wk.plannedInWeek / maxWeekVal) * plotH) : 1;
          const doneH = wk.completedInWeek > 0 ? Math.max(3, (wk.completedInWeek / maxWeekVal) * plotH) : 1;

          return (
            <g key={wk.weekStart}>
              <title>{`Week of ${wk.weekStart}: ${wk.completedInWeek} completed / ${wk.plannedInWeek} planned`}</title>
              <rect
                x={centerX - barW - 1}
                y={padT + plotH - plannedH}
                width={barW}
                height={plannedH}
                fill="var(--kairo-primary)"
                opacity="0.45"
              />
              <rect
                x={centerX + 1}
                y={padT + plotH - doneH}
                width={barW}
                height={doneH}
                fill="var(--kairo-accent)"
              />
              <text
                x={centerX}
                y={svgH - 6}
                textAnchor="middle"
                fill="var(--kairo-muted)"
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
              >
                {wk.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function TaskPlanAnalytics({ plan, planTasks = [] }) {
  const analytics = useMemo(() => computePlanAnalytics(plan, planTasks), [plan, planTasks]);
  const [aiInsight, setAiInsight] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const handleRequestAiInsights = async () => {
    if (aiLoading) return;
    let accessToken = '';
    try {
      const auth = await requireAuthenticatedUser(supabase, 'request AI plan insights');
      accessToken = auth.accessToken;
    } catch {
      return;
    }
    setAiLoading(true);
    setAiError('');
    try {
      const prompt = [
        `Analyze deterministic progress for task plan "${plan.name}".`,
        `Stats: ${analytics.completedCount}/${analytics.total} completed (${analytics.completionPct}%),`,
        `overdue: ${analytics.overdueCount},`,
        `on-time rate: ${analytics.onTimePct !== null ? `${analytics.onTimePct}%` : 'n/a'},`,
        `avg/week: ${analytics.avgWeeklyCompletion},`,
        `expected completion: ${analytics.expectedCompletionDate || 'n/a'}.`,
        'Give 2 short actionable coaching tips without inventing metrics.',
      ].join(' ');

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          userMessage: prompt,
          contextData: '',
          preferredProvider: 'gemini',
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || `AI request failed (${res.status})`);
      setAiInsight(payload?.text || payload?.reply || 'No coaching advice returned.');
    } catch (err) {
      setAiError(err?.message || 'Unable to generate optional AI insights.');
    } finally {
      setAiLoading(false);
    }
  };

  if (analytics.total === 0) {
    return (
      <div className="p-5 border border-dashed border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-center text-xs text-[var(--kairo-muted)]">
        This plan has no milestones yet. Add milestones to track progress and analytics.
      </div>
    );
  }

  return (
    <div className="space-y-4 font-mono text-xs min-w-0">
      {/* KPI Grid (container-aware auto-fit so 35% split & full-width desk both stay crisp) */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2.5">
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Completion</div>
          <div className="font-pixel text-base font-bold text-[var(--kairo-primary)] mt-1">
            {analytics.completionPct}%
          </div>
        </div>
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Done / Pending</div>
          <div className="font-pixel text-base font-bold text-[var(--kairo-fg)] mt-1">
            {analytics.completedCount}/{analytics.pendingCount}
          </div>
        </div>
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Overdue</div>
          <div
            className={`font-pixel text-base font-bold mt-1 ${
              analytics.overdueCount > 0 ? 'text-[var(--kairo-accent)]' : 'text-[var(--kairo-fg)]'
            }`}
          >
            {analytics.overdueCount}
          </div>
        </div>
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] text-[var(--kairo-muted)] uppercase">On-Time Rate</div>
          <div className="font-pixel text-base font-bold text-[var(--kairo-fg)] mt-1">
            {analytics.onTimePct !== null ? `${analytics.onTimePct}%` : 'N/A'}
          </div>
        </div>
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Avg / Week</div>
          <div className="font-pixel text-base font-bold text-[var(--kairo-fg)] mt-1">
            {analytics.avgWeeklyCompletion}
          </div>
        </div>
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 shadow-[var(--kairo-shadow-sm)]">
          <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Expected End</div>
          <div className="text-xs font-bold text-[var(--kairo-fg)] mt-1.5 truncate">
            {analytics.expectedCompletionDate || '—'}
          </div>
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3">
        <ProgressBar
          value={analytics.completionPct}
          tone={analytics.completionPct >= 100 ? 'accent' : 'primary'}
          label="Overall Plan Completion"
          meta={`${analytics.completedCount}/${analytics.total} milestones (${analytics.remainingMilestones.length} remaining)`}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2 shadow-[var(--kairo-shadow-sm)]">
          <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
            PLANNED VS ACTUAL CUMULATIVE
          </div>
          <PlannedVsActualChart
            weeklySeries={analytics.weeklySeries}
            totalTasks={analytics.total}
          />
        </div>

        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2 shadow-[var(--kairo-shadow-sm)]">
          <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
            WEEKLY COMPLETION TREND
          </div>
          <WeeklyCompletionBarChart weeklySeries={analytics.weeklySeries} />
        </div>
      </div>

      {/* Milestone Timeline */}
      <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2 shadow-[var(--kairo-shadow-sm)]">
        <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
          MILESTONE TIMELINE
        </div>
        <div className="max-h-56 overflow-y-auto divide-y divide-[var(--kairo-border-subtle)]">
          {analytics.orderedMilestones.map((m, idx) => {
            const baseline = m.original_scheduled_at
              ? String(m.original_scheduled_at).slice(0, 10)
              : m.date;
            const todayIso = new Date().toISOString().split('T')[0];
            const isOverdue = !m.completed && m.date && m.date < todayIso;
            return (
              <div key={m.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  {m.completed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--kairo-primary)] shrink-0" />
                  ) : isOverdue ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--kairo-accent)] shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-[var(--kairo-muted)] shrink-0" />
                  )}
                  <span className="text-[var(--kairo-muted)] shrink-0">#{m.sequence_order || idx + 1}</span>
                  <span className={`truncate ${m.completed ? 'line-through text-[var(--kairo-muted)]' : 'font-semibold text-[var(--kairo-fg)]'}`}>
                    {m.title}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[10px] text-[var(--kairo-muted)]">
                  {baseline && baseline !== m.date && (
                    <span title="Originally scheduled date" className="line-through opacity-70">
                      {baseline}
                    </span>
                  )}
                  <span className={isOverdue ? 'text-[var(--kairo-accent)] font-bold' : ''}>
                    {m.date || 'Unscheduled'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Optional On-Demand AI Insights */}
      <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[var(--kairo-fg)]">
            Optional AI Coaching Summary (on-demand only)
          </span>
          <RetroButton
            size="xs"
            variant="secondary"
            disabled={aiLoading}
            onClick={handleRequestAiInsights}
          >
            <Sparkles className="w-3 h-3" />
            <span>{aiLoading ? 'Analyzing…' : 'Get AI Insights'}</span>
          </RetroButton>
        </div>
        {aiError && <p className="text-[11px] text-[var(--kairo-danger)]">{aiError}</p>}
        {aiInsight && (
          <div className="p-2.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] text-[11px] leading-relaxed whitespace-pre-wrap">
            {aiInsight}
          </div>
        )}
      </div>
    </div>
  );
}
