import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  Download,
  Check,
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Eye,
  EyeOff,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import { sound } from '../utils/audio';

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function buildCurriculumCsv(curriculum, startingOrder = 1) {
  const lines = [
    'subject,module_name,topic,sort_order,is_learned,is_revised,scheduled_date,video_id',
  ];
  let order = Math.max(1, Number(startingOrder) || 1);
  for (const subj of curriculum?.subjects || []) {
    for (const mod of subj?.modules || []) {
      for (const top of mod?.topics || []) {
        if (!top?.selected || !String(top.topic || '').trim()) continue;
        lines.push(
          [
            escapeCsvCell(subj.subject),
            escapeCsvCell(mod.moduleName),
            escapeCsvCell(top.topic.trim()),
            order++,
            'false',
            'false',
            '',
            '',
          ].join(',')
        );
      }
    }
  }
  return '\uFEFF' + lines.join('\r\n');
}

export default function DocExtractionPreviewModal({
  isOpen,
  onClose,
  job,
  initialCurriculum,
  startingOrder = 1,
  onConfirmImport,
  onOpenClassroomSubject,
}) {
  const [draft, setDraft] = useState(initialCurriculum || null);
  const [showRawText, setShowRawText] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [importBatchId, setImportBatchId] = useState(() => `imp_${Date.now()}`);

  useEffect(() => {
    if (isOpen && initialCurriculum) {
      setDraft(JSON.parse(JSON.stringify(initialCurriculum)));
      setImportError('');
      setImportResult(null);
      setImportBatchId(`imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    }
  }, [isOpen, initialCurriculum]);

  const counts = useMemo(() => {
    const subjects = draft?.subjects || [];
    let modules = 0;
    let totalTopics = 0;
    let selectedTopics = 0;
    let skippedDup = 0;

    for (const s of subjects) {
      for (const m of s.modules || []) {
        modules += 1;
        for (const t of m.topics || []) {
          totalTopics += 1;
          if (t.selected) selectedTopics += 1;
          else if (t.duplicateStatus && t.duplicateStatus !== 'new') skippedDup += 1;
        }
      }
    }

    return {
      subjects: subjects.length,
      modules,
      totalTopics,
      selectedTopics,
      skippedDup,
    };
  }, [draft]);

  if (!isOpen || !draft) return null;

  const updateSubjectName = (sIdx, val) => {
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, i) => (i === sIdx ? { ...s, subject: val } : s)),
    }));
  };

  const updateModuleName = (sIdx, mIdx, val) => {
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, si) =>
        si !== sIdx
          ? s
          : {
              ...s,
              modules: s.modules.map((m, mi) => (mi === mIdx ? { ...m, moduleName: val } : m)),
            }
      ),
    }));
  };

  const toggleModuleAll = (sIdx, mIdx, nextChecked) => {
    sound.playClick();
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, si) =>
        si !== sIdx
          ? s
          : {
              ...s,
              modules: s.modules.map((m, mi) =>
                mi !== mIdx
                  ? m
                  : {
                      ...m,
                      topics: m.topics.map((t) => ({ ...t, selected: nextChecked })),
                    }
              ),
            }
      ),
    }));
  };

  const updateTopic = (sIdx, mIdx, tIdx, patch) => {
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, si) =>
        si !== sIdx
          ? s
          : {
              ...s,
              modules: s.modules.map((m, mi) =>
                mi !== mIdx
                  ? m
                  : {
                      ...m,
                      topics: m.topics.map((t, ti) => (ti === tIdx ? { ...t, ...patch } : t)),
                    }
              ),
            }
      ),
    }));
  };

  const moveTopic = (sIdx, mIdx, tIdx, dir) => {
    const target = tIdx + dir;
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, si) => {
        if (si !== sIdx) return s;
        return {
          ...s,
          modules: s.modules.map((m, mi) => {
            if (mi !== mIdx) return m;
            if (target < 0 || target >= m.topics.length) return m;
            const copy = [...m.topics];
            const [item] = copy.splice(tIdx, 1);
            copy.splice(target, 0, item);
            return { ...m, topics: copy };
          }),
        };
      }),
    }));
  };

  const removeTopic = (sIdx, mIdx, tIdx) => {
    sound.playDelete?.();
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, si) =>
        si !== sIdx
          ? s
          : {
              ...s,
              modules: s.modules.map((m, mi) =>
                mi !== mIdx
                  ? m
                  : { ...m, topics: m.topics.filter((_, ti) => ti !== tIdx) }
              ),
            }
      ),
    }));
  };

  const addTopicToModule = (sIdx, mIdx) => {
    sound.playAdd?.();
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s, si) =>
        si !== sIdx
          ? s
          : {
              ...s,
              modules: s.modules.map((m, mi) =>
                mi !== mIdx
                  ? m
                  : {
                      ...m,
                      topics: [
                        ...m.topics,
                        {
                          id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          topic: 'New Syllabus Topic',
                          subtopics: [],
                          sourcePage: 1,
                          needsReview: false,
                          duplicateStatus: 'new',
                          duplicateReason: '',
                          selected: true,
                        },
                      ],
                    }
              ),
            }
      ),
    }));
  };

  const selectBulkMode = (mode) => {
    sound.playClick();
    setDraft((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) => ({
        ...s,
        modules: s.modules.map((m) => ({
          ...m,
          topics: m.topics.map((t) => ({
            ...t,
            selected:
              mode === 'all'
                ? true
                : mode === 'new_only'
                  ? t.duplicateStatus === 'new'
                  : false,
          })),
        })),
      })),
    }));
  };

  const handleDownloadCsv = () => {
    sound.playClick();
    const csv = buildCurriculumCsv(draft, startingOrder);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const baseName = String(job?.filename || 'curriculum').replace(/\.pdf$/i, '');
    a.download = `${baseName}_classroom.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirm = async () => {
    if (importing || counts.selectedTopics === 0) return;
    setImporting(true);
    setImportError('');
    try {
      const res = await onConfirmImport?.(draft, {
        importId: importBatchId,
        skippedDuplicates: counts.skippedDup,
      });
      if (!res?.ok) {
        setImportError(res?.error || 'Classroom import failed. Please retry.');
        return;
      }
      sound.playComplete?.();
      setImportResult(res);
    } catch (err) {
      setImportError(err?.message || 'Unable to save curriculum to Classroom.');
    } finally {
      setImporting(false);
    }
  };

  const firstImportedSubject = draft.subjects?.[0]?.subject || '';

  return (
    <Modal isOpen={isOpen} onClose={importing ? () => {} : onClose} maxWidth="max-w-4xl" fullScreenMobile>
      <RetroWindow
        title="SYLLABUS EXTRACTOR // PREVIEW & IMPORT"
        subtitle={job?.filename || 'curriculum.pdf'}
        icon="📄"
        onClose={importing ? undefined : onClose}
        statusText={`${counts.selectedTopics} of ${counts.totalTopics} topics selected · Safe duplicate guard active`}
      >
        <div className="space-y-3 font-mono text-xs min-w-0">
          {/* Metadata Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2">
              <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Pages</div>
              <div className="font-pixel text-sm font-bold">
                {job?.processedPageCount || 1} ({job?.selectedPagesLabel || '1'})
              </div>
            </div>
            <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2">
              <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Subjects</div>
              <div className="font-pixel text-sm font-bold">{counts.subjects}</div>
            </div>
            <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2">
              <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Modules</div>
              <div className="font-pixel text-sm font-bold">{counts.modules}</div>
            </div>
            <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2">
              <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Selected</div>
              <div className="font-pixel text-sm font-bold text-[var(--kairo-primary)]">
                {counts.selectedTopics}/{counts.totalTopics}
              </div>
            </div>
            <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2 col-span-2 sm:col-span-1">
              <div className="text-[10px] text-[var(--kairo-muted)] uppercase">Mode / Cache</div>
              <div className="text-[11px] font-bold truncate">
                {String(job?.mode || 'mock').toUpperCase()} {job?.cacheHit ? '· CACHED' : ''}
              </div>
            </div>
          </div>

          {/* Warnings */}
          {Array.isArray(draft.warnings) && draft.warnings.length > 0 && (
            <div
              role="status"
              className="p-2.5 border border-[var(--kairo-accent)] bg-[var(--kairo-today-bg)] rounded-[var(--kairo-radius)] space-y-1 text-[11px]"
            >
              {draft.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--kairo-accent)] shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] p-2 rounded-[var(--kairo-radius)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <RetroButton size="xs" variant="secondary" onClick={() => selectBulkMode('new_only')}>
                Select New Only
              </RetroButton>
              <RetroButton size="xs" variant="secondary" onClick={() => selectBulkMode('all')}>
                Select All
              </RetroButton>
              <RetroButton size="xs" variant="secondary" onClick={() => selectBulkMode('none')}>
                Clear
              </RetroButton>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <RetroButton
                size="xs"
                variant="secondary"
                onClick={() => setShowRawText((v) => !v)}
              >
                {showRawText ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                <span>{showRawText ? 'Hide Source Text' : 'View Extracted Text'}</span>
              </RetroButton>
              <RetroButton size="xs" variant="secondary" onClick={handleDownloadCsv}>
                <Download className="w-3 h-3" />
                <span>Download CSV</span>
              </RetroButton>
            </div>
          </div>

          {/* Page-by-Page Raw Extracted Text Inspection Drawer */}
          {showRawText && (
            <div className="max-h-48 overflow-y-auto border border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] p-3 rounded-[var(--kairo-radius)] space-y-2.5 text-[11px]">
              {(job?.pageTexts || []).map((pg) => (
                <div key={pg.pageNum} className="space-y-1 border-b border-[#3A3A3A] pb-2 last:border-b-0">
                  <div className="font-bold text-[var(--kairo-accent)]">
                    Page {pg.pageNum} {pg.partial ? '· [PARTIAL / CHECK SCAN]' : ''}
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-[11px] opacity-90">
                    {pg.text}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {/* Post-Import Verified Confirmation Banner */}
          {importResult && (
            <div className="border-2 border-emerald-600 bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Imported {importResult.insertedCount} topic
                  {importResult.insertedCount === 1 ? '' : 's'} into Classroom (
                  {importResult.cloudWritten ? 'Cloud Synced' : 'Local Session Cache'}).
                </span>
              </div>
              {firstImportedSubject && onOpenClassroomSubject && (
                <RetroButton
                  size="xs"
                  variant="accent"
                  onClick={() => {
                    onOpenClassroomSubject(firstImportedSubject);
                    onClose?.();
                  }}
                >
                  <span>Open in Classroom</span>
                  <ExternalLink className="w-3 h-3" />
                </RetroButton>
              )}
            </div>
          )}

          {/* Editable Curriculum Tree */}
          <div className="max-h-[42vh] overflow-y-auto space-y-3 pr-1">
            {draft.subjects.map((subj, sIdx) => (
              <div
                key={subj.id || sIdx}
                className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-3 shadow-[var(--kairo-shadow-sm)]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <FileText className="w-4 h-4 text-[var(--kairo-primary)] shrink-0" />
                  <input
                    type="text"
                    value={subj.subject}
                    onChange={(e) => updateSubjectName(sIdx, e.target.value)}
                    aria-label="Subject Name"
                    className="flex-1 min-w-[200px] border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] px-2.5 py-1 rounded-[var(--kairo-radius)] font-pixel text-xs font-bold"
                  />
                  {subj.courseCode && (
                    <span className="px-1.5 py-0.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[2px] text-[10px]">
                      {subj.courseCode}
                    </span>
                  )}
                </div>

                {subj.modules.map((mod, mIdx) => {
                  const modSelected = mod.topics.filter((t) => t.selected).length;
                  const allSelected = modSelected === mod.topics.length && mod.topics.length > 0;
                  return (
                    <div
                      key={mod.id || mIdx}
                      className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] p-2.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={(e) => toggleModuleAll(sIdx, mIdx, e.target.checked)}
                          aria-label={`Select all topics in ${mod.moduleName}`}
                          className="w-4 h-4 cursor-pointer"
                        />
                        <input
                          type="text"
                          value={mod.moduleName}
                          onChange={(e) => updateModuleName(sIdx, mIdx, e.target.value)}
                          aria-label="Module Name"
                          className="flex-1 min-w-[180px] border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] px-2 py-1 rounded-[2px] font-semibold"
                        />
                        <span className="text-[10px] text-[var(--kairo-muted)]">
                          {modSelected}/{mod.topics.length}
                        </span>
                        <RetroButton
                          size="xs"
                          variant="secondary"
                          onClick={() => addTopicToModule(sIdx, mIdx)}
                        >
                          <Plus className="w-3 h-3" />
                          <span>Topic</span>
                        </RetroButton>
                      </div>

                      <div className="space-y-1.5 pl-1 sm:pl-5">
                        {mod.topics.map((top, tIdx) => (
                          <div
                            key={top.id || tIdx}
                            className={`border rounded-[2px] p-1.5 flex flex-wrap items-center gap-1.5 ${
                              top.duplicateStatus === 'exact_match'
                                ? 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-bg)] opacity-75'
                                : top.needsReview
                                  ? 'border-[var(--kairo-accent)] bg-[var(--kairo-today-bg)]'
                                  : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(top.selected)}
                              onChange={(e) =>
                                updateTopic(sIdx, mIdx, tIdx, { selected: e.target.checked })
                              }
                              aria-label={`Select topic ${top.topic}`}
                              className="w-4 h-4 cursor-pointer shrink-0"
                            />
                            <input
                              type="text"
                              value={top.topic}
                              onChange={(e) =>
                                updateTopic(sIdx, mIdx, tIdx, { topic: e.target.value })
                              }
                              className="flex-1 min-w-[160px] border border-transparent focus:border-[var(--kairo-border-strong)] bg-transparent focus:bg-[var(--kairo-surface)] px-1.5 py-0.5 rounded-[2px] text-xs font-medium outline-none"
                            />

                            <span className="px-1 py-0.5 border border-[var(--kairo-border-subtle)] rounded-[2px] text-[9px] text-[var(--kairo-muted)] shrink-0">
                              p.{top.sourcePage || 1}
                            </span>

                            {top.needsReview && (
                              <span className="px-1 py-0.5 bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px] text-[9px] font-bold shrink-0">
                                REVIEW
                              </span>
                            )}

                            {top.duplicateStatus === 'exact_match' && (
                              <span
                                title={top.duplicateReason}
                                className="px-1 py-0.5 bg-[var(--kairo-border-subtle)] text-[var(--kairo-fg)] rounded-[2px] text-[9px] font-bold shrink-0"
                              >
                                EXISTS
                              </span>
                            )}

                            {top.duplicateStatus === 'possible_duplicate' && (
                              <span
                                title={top.duplicateReason}
                                className="px-1 py-0.5 border border-[var(--kairo-accent)] text-[var(--kairo-accent)] rounded-[2px] text-[9px] font-bold shrink-0"
                              >
                                POSSIBLE DUP
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => moveTopic(sIdx, mIdx, tIdx, -1)}
                              disabled={tIdx === 0}
                              aria-label="Move topic up"
                              className="p-0.5 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveTopic(sIdx, mIdx, tIdx, 1)}
                              disabled={tIdx === mod.topics.length - 1}
                              aria-label="Move topic down"
                              className="p-0.5 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeTopic(sIdx, mIdx, tIdx)}
                              aria-label="Remove topic"
                              className="p-0.5 text-[var(--kairo-danger)] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {importError && (
            <div
              role="alert"
              className="p-2.5 border border-[var(--kairo-danger)] bg-[#FDECEC] text-[var(--kairo-danger)] rounded-[var(--kairo-radius)] text-xs font-semibold"
            >
              {importError}
            </div>
          )}

          {/* Modal Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
            <RetroButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={importing}
              onClick={onClose}
            >
              <X className="w-3.5 h-3.5" />
              <span>{importResult ? 'Close' : 'Cancel'}</span>
            </RetroButton>

            {!importResult && (
              <RetroButton
                type="button"
                variant="accent"
                size="sm"
                disabled={importing || counts.selectedTopics === 0}
                onClick={handleConfirm}
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {importing
                    ? 'Importing…'
                    : `Confirm Import (${counts.selectedTopics})`}
                </span>
              </RetroButton>
            )}
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
