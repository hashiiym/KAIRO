import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Calendar,
  Plus,
  Archive,
  Trash2,
  BarChart3,
  ListChecks,
  Edit3,
  AlertTriangle,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import RetroButton from './ui/RetroButton';
import ProgressBar from './ui/ProgressBar';
import EmptyState from './ui/EmptyState';
import Tabs from './ui/Tabs';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import TaskPlanAnalytics from './TaskPlanAnalytics';
import ConfirmDestructiveModal from './ConfirmDestructiveModal';
import { sound } from '../utils/audio';
import { supabase } from '../utils/storage';
import { computePlanAnalytics, previewSmartReschedule } from '../utils/taskScheduling';
import { buildAdaptivePlanAdjustmentPreview } from '../utils/learningPlanScheduler';
import {
  addMilestoneToPlan,
  applySmartRescheduleChanges,
  deleteTaskSeriesAndTasks,
  updateTaskSeriesMetadata,
} from '../utils/taskSeries';

export default function TaskPlansView({
  plans = [],
  tasks = [],
  authUserId = 'anon',
  onPlansChange,
  onToggleTask,
  onEditTask,
  onNewPlan,
  initialPlanTarget = null,
  weakConcepts = [],
  onAskKaiAboutPlan = null,
}) {
  const [filterStatus, setFilterStatus] = useState('active'); // 'active' | 'completed' | 'archived'
  const [selectedPlanId, setSelectedPlanId] = useState(() => initialPlanTarget?.seriesId || null);
  const [detailTab, setDetailTab] = useState('milestones'); // 'milestones' | 'analytics'

  useEffect(() => {
    if (initialPlanTarget?.seriesId) {
      setSelectedPlanId(initialPlanTarget.seriesId);
      setDetailTab('milestones');
    }
  }, [initialPlanTarget?.seriesId, initialPlanTarget?.nonce]);

  // Edit plan metadata inline
  const [isEditingPlan, setIsEditingPlan] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editEndDate, setEditEndDate] = useState('');

  // Add milestone inline
  const [showAddMilestone, setShowAddMilestone] = useState(false);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDate, setNewMilestoneDate] = useState('');

  // Smart reschedule dialog state
  const [showRescheduler, setShowRescheduler] = useState(false);
  const [reschedStrategy, setReschedStrategy] = useState('shift_remaining');
  const [reschedStartDate, setReschedStartDate] = useState(
    () => new Date().toISOString().split('T')[0]
  );
  const [reschedDeadline, setReschedDeadline] = useState('');
  const [reschedMissedId, setReschedMissedId] = useState('');
  const [isApplyingResched, setIsApplyingResched] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [confirmDeletePlanOpen, setConfirmDeletePlanOpen] = useState(false);

  const todayStr = new Date().toISOString().split('T')[0];

  const enrichedPlans = useMemo(() => {
    return (plans || []).map((plan) => {
      const planTasks = tasks.filter((t) => t.series_id === plan.id);
      const analytics = computePlanAnalytics(plan, planTasks, todayStr);
      const isCompleted = analytics.total > 0 && analytics.pendingCount === 0;
      const isArchived = Boolean(plan.archived_at);
      return {
        plan,
        planTasks,
        analytics,
        isCompleted,
        isArchived,
      };
    });
  }, [plans, tasks, todayStr]);

  const filteredPlans = useMemo(() => {
    return enrichedPlans.filter((entry) => {
      if (filterStatus === 'archived') return entry.isArchived;
      if (entry.isArchived) return false;
      if (filterStatus === 'completed') return entry.isCompleted;
      return !entry.isCompleted;
    });
  }, [enrichedPlans, filterStatus]);

  const selectedEntry = useMemo(
    () => enrichedPlans.find((e) => e.plan.id === selectedPlanId) || null,
    [enrichedPlans, selectedPlanId]
  );

  const reschedulePreview = useMemo(() => {
    if (!selectedEntry || !showRescheduler) {
      return { changes: [], newMilestones: [], warnings: [], unachievable: false };
    }
    if (['shift_next_week', 'reduce_30m', 'prioritize_weak'].includes(reschedStrategy)) {
      return buildAdaptivePlanAdjustmentPreview({
        plan: selectedEntry.plan,
        planTasks: selectedEntry.planTasks,
        mode: reschedStrategy,
        weakConcepts,
        todayStr,
      });
    }
    return previewSmartReschedule({
      planTasks: selectedEntry.planTasks,
      strategy: reschedStrategy,
      missedTaskId: reschedMissedId || null,
      targetDate: reschedStartDate,
      deadline: reschedDeadline || selectedEntry.plan.end_date || '',
      schedulingConfig: selectedEntry.plan.scheduling_config || {},
    });
  }, [
    selectedEntry,
    showRescheduler,
    reschedStrategy,
    reschedMissedId,
    reschedStartDate,
    reschedDeadline,
    weakConcepts,
    todayStr,
  ]);

  const handleOpenPlan = (entry) => {
    sound.playClick();
    setSelectedPlanId(entry.plan.id);
    setDetailTab('milestones');
    setIsEditingPlan(false);
    setShowAddMilestone(false);
    setStatusError('');
  };

  const handleSavePlanEdits = async (e) => {
    e.preventDefault();
    if (!selectedEntry || !editName.trim()) return;
    setStatusError('');
    try {
      const updated = await updateTaskSeriesMetadata(selectedEntry.plan.id, {
        name: editName.trim(),
        description: editDesc.trim(),
        end_date: editEndDate || null,
      });
      onPlansChange?.((prev) =>
        (prev || []).map((p) => (p.id === selectedEntry.plan.id ? updated : p))
      );
      setIsEditingPlan(false);
      sound.playComplete();
    } catch (err) {
      setStatusError(err?.message || 'Unable to update plan.');
    }
  };

  const handleToggleArchivePlan = async () => {
    if (!selectedEntry) return;
    setStatusError('');
    try {
      const nextArchivedAt = selectedEntry.isArchived ? null : new Date().toISOString();
      const updated = await updateTaskSeriesMetadata(selectedEntry.plan.id, {
        archived_at: nextArchivedAt,
      });
      onPlansChange?.((prev) =>
        (prev || []).map((p) => (p.id === selectedEntry.plan.id ? updated : p))
      );
      sound.playClick();
    } catch (err) {
      setStatusError(err?.message || 'Unable to archive/restore plan.');
    }
  };

  const executeDeletePlan = async () => {
    if (!selectedEntry) return false;
    setStatusError('');
    try {
      await deleteTaskSeriesAndTasks(selectedEntry.plan.id, tasks, { deleteTasks: true });
      onPlansChange?.((prev) => (prev || []).filter((p) => p.id !== selectedEntry.plan.id));
      setSelectedPlanId(null);
      sound.playDelete();
      return true;
    } catch (err) {
      setStatusError(err?.message || 'Failed to delete plan.');
      return false;
    }
  };

  const handleDeletePlan = () => {
    if (!selectedEntry) return;
    setConfirmDeletePlanOpen(true);
  };

  const handleAddMilestone = async (e) => {
    e.preventDefault();
    if (!selectedEntry || !newMilestoneTitle.trim()) return;
    setStatusError('');
    try {
      await addMilestoneToPlan(
        selectedEntry.plan,
        {
          title: newMilestoneTitle.trim(),
          date: newMilestoneDate || selectedEntry.analytics.expectedCompletionDate || todayStr,
        },
        selectedEntry.planTasks
      );
      setNewMilestoneTitle('');
      setNewMilestoneDate('');
      setShowAddMilestone(false);
      sound.playAdd();
    } catch (err) {
      setStatusError(err?.message || 'Unable to add milestone.');
    }
  };

  const handleApplyReschedule = async () => {
    if (!selectedEntry || isApplyingResched) return;
    setIsApplyingResched(true);
    setStatusError('');
    try {
      if (Array.isArray(reschedulePreview.changes) && reschedulePreview.changes.length > 0) {
        await applySmartRescheduleChanges(reschedulePreview.changes, tasks);
      }
      if (Array.isArray(reschedulePreview.newMilestones) && reschedulePreview.newMilestones.length > 0) {
        for (const nm of reschedulePreview.newMilestones) {
          await addMilestoneToPlan(selectedEntry.plan, nm, selectedEntry.planTasks);
        }
      }
      sound.playComplete();
      setShowRescheduler(false);
    } catch (err) {
      setStatusError(err?.message || 'Failed to apply rescheduled dates.');
    } finally {
      setIsApplyingResched(false);
    }
  };

  // ── DETAIL VIEW FOR SELECTED PLAN ──────────────────────────────────────────
  if (selectedEntry) {
    const { plan, analytics, isArchived } = selectedEntry;
    const hasOverdueOrMissed = analytics.overdueCount > 0 || analytics.pendingCount > 0;

    return (
      <div className="space-y-4 font-mono text-xs">
        {statusError && (
          <div
            role="alert"
            className="px-3 py-2 border border-[var(--kairo-danger)] bg-[#FDECEC] text-[var(--kairo-danger)] rounded-[var(--kairo-radius)]"
          >
            {statusError}
          </div>
        )}

        {/* Detail Header */}
        <div className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-3 shadow-[var(--kairo-shadow-sm)]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <RetroButton
                  size="xs"
                  variant="secondary"
                  onClick={() => setSelectedPlanId(null)}
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>All Plans</span>
                </RetroButton>
                <span className="px-1.5 py-0.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[2px] text-[10px] font-bold uppercase">
                  {plan.series_type === 'sequence' ? 'SEQUENTIAL PLAN' : 'RECURRING SERIES'}
                </span>
                {isArchived && (
                  <span className="px-1.5 py-0.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] text-[var(--kairo-muted)] rounded-[2px] text-[10px]">
                    ARCHIVED
                  </span>
                )}
              </div>

              <h3 className="font-pixel text-sm font-bold text-[var(--kairo-fg)] pt-1 break-words">
                {plan.name}
              </h3>
              {plan.description && (
                <p className="text-[11px] text-[var(--kairo-muted)]">{plan.description}</p>
              )}
              <div className="text-[10px] text-[var(--kairo-muted)] flex flex-wrap gap-x-3 gap-y-1">
                <span>Start: {plan.start_date || '—'}</span>
                <span>Expected End: {analytics.expectedCompletionDate || '—'}</span>
                <span>Done: {analytics.completedCount}</span>
                <span>Pending: {analytics.pendingCount}</span>
                <span>Overdue: {analytics.overdueCount}</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <RetroButton
                size="xs"
                variant="secondary"
                onClick={() => {
                  setEditName(plan.name || '');
                  setEditDesc(plan.description || '');
                  setEditEndDate(plan.end_date || '');
                  setIsEditingPlan((v) => !v);
                }}
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </RetroButton>

              {onAskKaiAboutPlan && analytics.remainingMilestones.length > 0 && (
                <RetroButton
                  size="xs"
                  variant="secondary"
                  onClick={() =>
                    onAskKaiAboutPlan({
                      plan,
                      nextMilestone: analytics.remainingMilestones[0],
                    })
                  }
                >
                  <Sparkles className="w-3 h-3 text-[var(--kairo-accent)]" />
                  <span>Ask KAI Next</span>
                </RetroButton>
              )}

              {hasOverdueOrMissed && (
                <RetroButton
                  size="xs"
                  variant="accent"
                  onClick={() => {
                    const firstOverdue = analytics.remainingMilestones.find(
                      (t) => t.date && t.date < todayStr
                    );
                    setReschedMissedId(
                      firstOverdue?.id || analytics.remainingMilestones[0]?.id || ''
                    );
                    setReschedStartDate(todayStr);
                    setReschedDeadline(plan.end_date || '');
                    setShowRescheduler(true);
                  }}
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reschedule</span>
                </RetroButton>
              )}

              <RetroButton size="xs" variant="secondary" onClick={handleToggleArchivePlan}>
                <Archive className="w-3 h-3" />
                <span>{isArchived ? 'Restore' : 'Archive'}</span>
              </RetroButton>

              <RetroButton size="xs" variant="danger" onClick={handleDeletePlan}>
                <Trash2 className="w-3 h-3" />
                <span>Delete</span>
              </RetroButton>
            </div>
          </div>

          {isEditingPlan && (
            <form
              onSubmit={handleSavePlanEdits}
              className="pt-2.5 border-t border-[var(--kairo-border-subtle)] grid grid-cols-1 sm:grid-cols-3 gap-2 items-end"
            >
              <div>
                <label className="block text-[10px] text-[var(--kairo-muted)] mb-1">Plan Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1 text-xs bg-[var(--kairo-surface)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--kairo-muted)] mb-1">Description</label>
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1 text-xs bg-[var(--kairo-surface)]"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex-1">
                  <label className="block text-[10px] text-[var(--kairo-muted)] mb-1">
                    Target End
                  </label>
                  <input
                    type="date"
                    value={editEndDate}
                    onChange={(e) => setEditEndDate(e.target.value)}
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1 text-xs bg-[var(--kairo-surface)]"
                  />
                </div>
                <RetroButton type="submit" size="xs" variant="primary">
                  Save
                </RetroButton>
              </div>
            </form>
          )}
        </div>

        {/* Sub-Tabs: Milestones vs Analytics */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            size="sm"
            value={detailTab}
            onChange={setDetailTab}
            items={[
              {
                id: 'milestones',
                label: `Milestones (${analytics.total})`,
                icon: <ListChecks className="w-3.5 h-3.5" />,
              },
              {
                id: 'analytics',
                label: 'Analytics',
                icon: <BarChart3 className="w-3.5 h-3.5" />,
              },
            ]}
          />

          {detailTab === 'milestones' && (
            <RetroButton
              size="xs"
              variant="secondary"
              onClick={() => setShowAddMilestone((v) => !v)}
            >
              <Plus className="w-3 h-3" />
              <span>Add Milestone</span>
            </RetroButton>
          )}
        </div>

        {showAddMilestone && detailTab === 'milestones' && (
          <form
            onSubmit={handleAddMilestone}
            className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
          >
            <input
              type="text"
              required
              placeholder="Milestone title…"
              value={newMilestoneTitle}
              onChange={(e) => setNewMilestoneTitle(e.target.value)}
              className="flex-1 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 text-xs bg-[var(--kairo-surface)]"
            />
            <input
              type="date"
              value={newMilestoneDate}
              onChange={(e) => setNewMilestoneDate(e.target.value)}
              className="border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1.5 text-xs bg-[var(--kairo-surface)]"
            />
            <RetroButton type="submit" size="xs" variant="accent">
              Add
            </RetroButton>
          </form>
        )}

        {detailTab === 'analytics' ? (
          <TaskPlanAnalytics plan={plan} planTasks={selectedEntry.planTasks} />
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
            {analytics.orderedMilestones.map((item, idx) => {
              const isOverdue = !item.completed && item.date && item.date < todayStr;
              return (
                <div
                  key={item.id}
                  className={`border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 flex items-center justify-between gap-2 ${
                    item.completed ? 'opacity-65' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleTask?.(item)}
                      aria-label={item.completed ? 'Mark milestone incomplete' : 'Mark milestone complete'}
                      className={`w-5 h-5 shrink-0 border-[1.5px] border-[var(--kairo-border-strong)] rounded-[2px] flex items-center justify-center cursor-pointer ${
                        item.completed
                          ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                          : 'bg-[var(--kairo-surface)]'
                      }`}
                    >
                      {item.completed ? '✓' : ''}
                    </button>
                    <div className="min-w-0">
                      <div className={`font-semibold truncate ${item.completed ? 'line-through text-[var(--kairo-muted)]' : ''}`}>
                        #{item.sequence_order || idx + 1} · {item.title}
                      </div>
                      <div className="text-[10px] text-[var(--kairo-muted)]">
                        <span className={isOverdue ? 'text-[var(--kairo-accent)] font-bold' : ''}>
                          {isOverdue ? `Overdue (${item.date})` : item.date}
                        </span>
                        {item.time ? ` · ${item.time}` : ''}
                      </div>
                    </div>
                  </div>
                  <RetroButton size="xs" variant="secondary" onClick={() => onEditTask?.(item)}>
                    Edit
                  </RetroButton>
                </div>
              );
            })}
          </div>
        )}

        {/* Smart Reschedule Modal with Preview */}
        <Modal
          isOpen={showRescheduler}
          onClose={() => setShowRescheduler(false)}
          maxWidth="max-w-lg"
          fullScreenMobile
        >
          <RetroWindow
            title="SMART RESCHEDULE"
            subtitle={plan.name}
            icon="📅"
            onClose={() => setShowRescheduler(false)}
          >
            <div className="space-y-3 font-mono text-xs">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Rescheduling Option</label>
                <select
                  value={reschedStrategy}
                  onChange={(e) => setReschedStrategy(e.target.value)}
                  className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)]"
                >
                  <option value="keep">Keep current schedule (no changes)</option>
                  <option value="single">Reschedule only selected/missed task</option>
                  <option value="shift_remaining">Shift remaining unfinished schedule</option>
                  <option value="redistribute">Redistribute unfinished tasks before deadline</option>
                  <option value="prioritize_weak">Adaptive: Prioritize weak concepts first</option>
                  <option value="reduce_30m">Adaptive: Lighter 30 min/day pace</option>
                  <option value="shift_next_week">Adaptive: Move unfinished tasks to next week</option>
                </select>
              </div>

              {!['keep', 'prioritize_weak', 'reduce_30m', 'shift_next_week'].includes(reschedStrategy) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">New Start / Target Date</label>
                    <input
                      type="date"
                      value={reschedStartDate}
                      onChange={(e) => setReschedStartDate(e.target.value)}
                      className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-elevated)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">
                      {reschedStrategy === 'redistribute' ? 'Target Deadline' : 'Target Task'}
                    </label>
                    {reschedStrategy === 'redistribute' ? (
                      <input
                        type="date"
                        value={reschedDeadline}
                        onChange={(e) => setReschedDeadline(e.target.value)}
                        className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-elevated)]"
                      />
                    ) : (
                      <select
                        value={reschedMissedId}
                        onChange={(e) => setReschedMissedId(e.target.value)}
                        className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-1.5 bg-[var(--kairo-elevated)]"
                      >
                        {analytics.remainingMilestones.map((t) => (
                          <option key={t.id} value={t.id}>
                            #{t.sequence_order || '?'} {t.title} ({t.date})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              )}

              {reschedulePreview.warnings.length > 0 && (
                <div className="p-2 border border-[var(--kairo-accent)] bg-[var(--kairo-today-bg)] rounded-[var(--kairo-radius)] text-[11px] space-y-1">
                  {reschedulePreview.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 text-[var(--kairo-accent)] shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2 max-h-48 overflow-y-auto space-y-1">
                <div className="text-[10px] font-bold text-[var(--kairo-muted)] uppercase">
                  Preview ({reschedulePreview.changes.length} date update
                  {reschedulePreview.changes.length === 1 ? '' : 's'})
                </div>
                {reschedulePreview.changes.length === 0 ? (
                  <p className="text-[11px] text-[var(--kairo-muted)] py-2">
                    No dates will change.
                  </p>
                ) : (
                  reschedulePreview.changes.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2 text-[11px] py-0.5 border-b border-[var(--kairo-border-subtle)] last:border-b-0">
                      <span className="truncate">{c.title}</span>
                      <span className="shrink-0 font-semibold">
                        {c.fromDate} → <span className="text-[var(--kairo-primary)]">{c.toDate}</span>
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
                <RetroButton
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowRescheduler(false)}
                >
                  Cancel
                </RetroButton>
                <RetroButton
                  size="sm"
                  variant="accent"
                  disabled={
                    isApplyingResched ||
                    ((reschedulePreview.changes?.length || 0) === 0 &&
                      (reschedulePreview.newMilestones?.length || 0) === 0)
                  }
                  onClick={handleApplyReschedule}
                >
                  {isApplyingResched ? 'Applying…' : 'Confirm Schedule Update'}
                </RetroButton>
              </div>
            </div>
          </RetroWindow>
        </Modal>

        <ConfirmDestructiveModal
          isOpen={confirmDeletePlanOpen}
          onClose={() => setConfirmDeletePlanOpen(false)}
          title="DELETE TASK PLAN"
          description={`Delete "${plan.name}" and all ${selectedEntry.planTasks.length} linked tasks permanently?`}
          backupCategories={['taskSeries', 'tasks']}
          supabaseClient={supabase}
          authUserId={authUserId}
          localStateSnapshot={{ taskSeries: plans, tasks }}
          confirmButtonLabel="Delete Plan"
          onConfirmDelete={executeDeletePlan}
        />
      </div>
    );
  }

  // ── PLANS DIRECTORY LIST ───────────────────────────────────────────────────
  return (
    <div className="space-y-3 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          size="sm"
          value={filterStatus}
          onChange={setFilterStatus}
          items={[
            { id: 'active', label: `Active (${enrichedPlans.filter((p) => !p.isArchived && !p.isCompleted).length})` },
            { id: 'completed', label: `Completed (${enrichedPlans.filter((p) => !p.isArchived && p.isCompleted).length})` },
            { id: 'archived', label: `Archived (${enrichedPlans.filter((p) => p.isArchived).length})` },
          ]}
        />
        {onNewPlan && (
          <RetroButton size="xs" variant="accent" onClick={onNewPlan}>
            <Plus className="w-3 h-3" />
            <span>New Plan</span>
          </RetroButton>
        )}
      </div>

      {filteredPlans.length === 0 ? (
        <EmptyState
          icon={<Calendar className="w-8 h-8" />}
          title={`No ${filterStatus} task plans`}
          description="Use + New Task → Recurring or Task Plan to break goals into structured milestones and schedules."
          actions={
            onNewPlan && (
              <RetroButton size="sm" variant="accent" onClick={onNewPlan}>
                <Plus className="w-3.5 h-3.5" />
                <span>Create Plan / Recurring Series</span>
              </RetroButton>
            )
          }
        />
      ) : (
        <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
          {filteredPlans.map((entry) => {
            const { plan, analytics } = entry;
            return (
              <div
                key={plan.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenPlan(entry)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenPlan(entry);
                  }
                }}
                className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] p-3 space-y-2 shadow-[var(--kairo-shadow-sm)] cursor-pointer transition-colors duration-150"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] text-[9px] font-bold rounded-[2px]">
                        {plan.series_type === 'sequence' ? 'PLAN' : 'RECURRING'}
                      </span>
                      <span className="font-pixel text-xs font-bold text-[var(--kairo-fg)] truncate">
                        {plan.name}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--kairo-muted)] mt-1">
                      Start: {plan.start_date || '—'} · Est. End: {analytics.expectedCompletionDate || '—'}
                    </div>
                  </div>
                  <span className="font-pixel text-xs font-bold text-[var(--kairo-primary)] shrink-0">
                    {analytics.completionPct}%
                  </span>
                </div>

                <ProgressBar
                  value={analytics.completionPct}
                  tone={analytics.completionPct >= 100 ? 'accent' : 'primary'}
                  height="h-2"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--kairo-muted)]">
                  <span>
                    Done: {analytics.completedCount} · Pending: {analytics.pendingCount}
                    {analytics.overdueCount > 0 && (
                      <span className="text-[var(--kairo-accent)] font-bold">
                        {' '}
                        · Overdue: {analytics.overdueCount}
                      </span>
                    )}
                  </span>
                  {analytics.nextTask && (
                    <span className="truncate max-w-[220px] font-semibold text-[var(--kairo-fg)]">
                      Next: {analytics.nextTask.title} ({analytics.nextTask.date})
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
