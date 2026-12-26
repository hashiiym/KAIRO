import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import FileDropzone from './ui/FileDropzone';
import {
  BACKUP_CATEGORIES,
  BACKUP_REMINDER_OPTIONS,
  MAX_BACKUP_FILE_BYTES,
  analyzeBackupArchive,
  createKairoBackup,
  executeBackupRestore,
  readBackupMetadata,
  triggerJsonDownload,
  writeBackupMetadata,
} from '../utils/backup';
import { validateFileForImportTarget } from '../utils/fileClassification';
import { sound } from '../utils/audio';
import {
  Download,
  Upload,
  ShieldCheck,
  Clock,
  Check,
  AlertTriangle,
  Archive,
} from 'lucide-react';

export default function BackupRestoreModal({
  isOpen,
  onClose,
  initialTab = 'backup',
  supabaseClient = null,
  authUserId = 'anon',
  localStateSnapshot = {},
  onSwitchToImportTarget,
  onRestoreComplete,
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [selectedBackupCats, setSelectedBackupCats] = useState(() =>
    BACKUP_CATEGORIES.map((c) => c.id)
  );
  const [backupMeta, setBackupMeta] = useState(() => readBackupMetadata(authUserId));
  const [isBusy, setIsBusy] = useState(false);
  const [progressState, setProgressState] = useState({ pct: null, label: '' });
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  // Restore state
  const [selectedFile, setSelectedFile] = useState(null);
  const [dropError, setDropError] = useState('');
  const [dropRecommendation, setDropRecommendation] = useState(null);
  const [restoreAnalysis, setRestoreAnalysis] = useState(null);
  const [selectedRestoreCats, setSelectedRestoreCats] = useState([]);
  const [restoreReport, setRestoreReport] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setBackupMeta(readBackupMetadata(authUserId));
      setStatusBanner('');
      setErrorBanner('');
      setDropError('');
      setDropRecommendation(null);
      setRestoreReport(null);
    }
  }, [isOpen, initialTab, authUserId]);

  const toggleBackupCat = (id) => {
    sound.playClick?.();
    setSelectedBackupCats((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleReminderChange = (days) => {
    sound.playClick?.();
    const updated = writeBackupMetadata(authUserId, { reminderIntervalDays: Number(days) });
    setBackupMeta(updated);
  };

  const handleDownloadBackup = async (categoriesOverride = null) => {
    const chosen = Array.isArray(categoriesOverride) ? categoriesOverride : selectedBackupCats;
    if (chosen.length === 0) {
      setErrorBanner('Select at least one data category to back up.');
      return;
    }
    setIsBusy(true);
    setErrorBanner('');
    setStatusBanner('');
    setProgressState({ pct: 35, label: 'Collecting verified records…' });

    try {
      const { jsonText, filename, archive } = await createKairoBackup({
        selectedCategoryIds: chosen,
        supabaseClient,
        authUserId,
        localStateSnapshot,
      });
      setProgressState({ pct: 90, label: 'Packaging checksummed archive…' });
      triggerJsonDownload(filename, jsonText);
      const updatedMeta = writeBackupMetadata(authUserId, {
        lastBackupAt: archive.createdAt,
        lastBackupFilename: filename,
      });
      setBackupMeta(updatedMeta);
      sound.playComplete?.();
      setProgressState({ pct: null, label: '' });
      setStatusBanner(`Downloaded ${filename} (${chosen.length} categories verified).`);
    } catch (err) {
      setProgressState({ pct: null, label: '' });
      setErrorBanner(err?.message || 'Backup failed cleanly without writing an incomplete file.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRestoreFileSelected = (file) => {
    setSelectedFile(file);
    setDropError('');
    setDropRecommendation(null);
    setRestoreAnalysis(null);
    setRestoreReport(null);
    setStatusBanner('');
    setErrorBanner('');

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setDropError('Backup file exceeds 15 MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onprogress = (evt) => {
      if (evt.lengthComputable) {
        setProgressState({
          pct: Math.round((evt.loaded / evt.total) * 100),
          label: 'Reading backup archive…',
        });
      }
    };
    reader.onload = async (evt) => {
      setProgressState({ pct: null, label: '' });
      const text = evt.target?.result;
      if (typeof text !== 'string') {
        setDropError('Unable to read uploaded file text.');
        return;
      }

      const preCheck = validateFileForImportTarget({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size || text.length,
        textContent: text,
        expectedTarget: 'backup_json',
        maxBytes: MAX_BACKUP_FILE_BYTES,
      });
      if (!preCheck.ok) {
        setDropError(preCheck.error);
        if (preCheck.recommendation) {
          setDropRecommendation({
            label: preCheck.recommendation.label,
            onClick: () => {
              onClose?.();
              onSwitchToImportTarget?.(preCheck.recommendation.target);
            },
          });
        }
        return;
      }

      const analysis = await analyzeBackupArchive(text, {
        filename: file.name,
        existingSnapshot: localStateSnapshot,
      });
      if (!analysis.ok) {
        setDropError(analysis.error);
        return;
      }

      setRestoreAnalysis(analysis);
      setSelectedRestoreCats(
        analysis.categories.filter((c) => !c.readOnly && c.toRestore > 0).map((c) => c.id)
      );
      sound.playAdd?.();
    };
    reader.onerror = () => {
      setProgressState({ pct: null, label: '' });
      setDropError('Error reading backup file.');
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!restoreAnalysis || selectedRestoreCats.length === 0 || isBusy) return;
    setIsBusy(true);
    setErrorBanner('');
    setRestoreReport(null);
    setProgressState({ pct: 10, label: 'Starting dependency-ordered merge…' });

    try {
      const results = await executeBackupRestore(restoreAnalysis, {
        selectedCategoryIds: selectedRestoreCats,
        supabaseClient,
        authUserId,
        existingSnapshot: localStateSnapshot,
        onProgress: (p) => setProgressState(p),
      });
      setRestoreReport(results);
      sound.playComplete?.();
      await onRestoreComplete?.(results);
    } catch (err) {
      setErrorBanner(err?.message || 'Restore failed.');
    } finally {
      setProgressState({ pct: null, label: '' });
      setIsBusy(false);
    }
  };

  const lastBackupLabel = backupMeta.lastBackupAt
    ? new Date(backupMeta.lastBackupAt).toLocaleString()
    : 'Never backed up on this account';

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-3xl" fullScreenMobile>
      <RetroWindow
        title="BACKUP & RESTORE"
        subtitle="WORKSPACE ARCHIVE MANAGER"
        onClose={onClose}
        icon={<Archive className="w-3.5 h-3.5 text-[#F3701E]" />}
        className="h-full md:h-auto max-h-[100dvh] md:max-h-[90vh]"
        bodyClassName="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 font-mono text-xs space-y-3"
      >
        {/* Status summary: Last backup + Periodic reminder setting */}
        <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-3.5 h-3.5 text-[#4B607F] shrink-0" />
            <div className="text-[11px] min-w-0">
              <span className="text-[var(--kairo-muted)]">Last Backup: </span>
              <strong className="text-[var(--kairo-fg)]">{lastBackupLabel}</strong>
            </div>
          </div>

          <label className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--kairo-muted)]">Reminder:</span>
            <select
              value={backupMeta.reminderIntervalDays}
              onChange={(e) => handleReminderChange(e.target.value)}
              aria-label="Periodic backup reminder"
              className="px-2 py-1 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] text-[11px] cursor-pointer"
            >
              {BACKUP_REMINDER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Mode Switcher Tabs */}
        <div role="tablist" className="grid grid-cols-2 gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'backup'}
            onClick={() => {
              sound.playClick?.();
              setActiveTab('backup');
            }}
            className={`min-h-[38px] md:min-h-0 py-1.5 px-3 border rounded-[var(--kairo-radius)] font-pixel text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'backup'
                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Create Backup</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'restore'}
            onClick={() => {
              sound.playClick?.();
              setActiveTab('restore');
            }}
            className={`min-h-[38px] md:min-h-0 py-1.5 px-3 border rounded-[var(--kairo-radius)] font-pixel text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'restore'
                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Restore Backup</span>
          </button>
        </div>

        {errorBanner && (
          <div className="border border-[var(--kairo-danger)] bg-[var(--kairo-danger)]/10 text-[var(--kairo-danger)] px-3 py-2 rounded-[var(--kairo-radius)] text-[11px] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
        )}

        {statusBanner && (
          <div className="border border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-3 py-2 rounded-[var(--kairo-radius)] text-[11px] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{statusBanner}</span>
          </div>
        )}

        {activeTab === 'backup' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedBackupCats(BACKUP_CATEGORIES.map((c) => c.id))}
                  className="px-2 py-1 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] rounded-[2px] text-[10px] font-semibold cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedBackupCats(['tasks', 'taskSeries', 'syllabus', 'classroom', 'moduleNotes', 'notes', 'habits'])
                  }
                  className="px-2 py-1 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] rounded-[2px] text-[10px] font-semibold cursor-pointer"
                >
                  Core Data Only
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBackupCats([])}
                  className="px-2 py-1 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] rounded-[2px] text-[10px] font-semibold cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <RetroButton
                variant="accent"
                size="sm"
                disabled={isBusy}
                onClick={() => handleDownloadBackup(BACKUP_CATEGORIES.map((c) => c.id))}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Create Full Backup</span>
              </RetroButton>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {BACKUP_CATEGORIES.map((cat) => {
                const checked = selectedBackupCats.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className={`p-2 border rounded-[var(--kairo-radius)] flex items-start gap-2 cursor-pointer transition-colors ${
                      checked
                        ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)]'
                        : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] opacity-75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBackupCat(cat.id)}
                      className="mt-0.5 accent-[#F3701E] cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-[var(--kairo-fg)]">{cat.label}</div>
                      <div className="text-[10px] text-[var(--kairo-muted)] leading-snug">
                        {cat.description}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 flex items-start gap-2 text-[10px] text-[var(--kairo-muted)]">
              <ShieldCheck className="w-4 h-4 text-[#4B607F] shrink-0 mt-0.5" />
              <span>
                Backups use SHA-256 checksums and strictly exclude API keys, auth tokens, device credentials, Sarvam credit ledgers, and external Google Calendar or Spotify data.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
              <RetroButton
                variant="primary"
                size="sm"
                disabled={isBusy || selectedBackupCats.length === 0}
                onClick={() => handleDownloadBackup()}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Selective Backup ({selectedBackupCats.length})</span>
              </RetroButton>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <FileDropzone
              accept=".json,application/json"
              title="Drop KAIRO_BACKUP_*.json or Habit backup JSON"
              subtitle="Verified SHA-256 checksum · Non-destructive merge default"
              selectedFile={selectedFile}
              onFileSelected={handleRestoreFileSelected}
              onClear={() => {
                setSelectedFile(null);
                setDropError('');
                setDropRecommendation(null);
                setRestoreAnalysis(null);
                setRestoreReport(null);
              }}
              isBusy={isBusy}
              progressPct={progressState.pct}
              statusMessage={progressState.label}
              errorMessage={dropError}
              recommendation={dropRecommendation}
              inputAriaLabel="Upload backup JSON archive"
            />

            {restoreAnalysis && (
              <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--kairo-border-subtle)] pb-2">
                  <div>
                    <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
                      RESTORE PREVIEW // {restoreAnalysis.filename}
                    </div>
                    <div className="text-[10px] text-[var(--kairo-muted)] mt-0.5">
                      Format: {restoreAnalysis.format} v{restoreAnalysis.version} · Created:{' '}
                      {restoreAnalysis.createdAt
                        ? new Date(restoreAnalysis.createdAt).toLocaleString()
                        : 'Unknown'}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 border border-emerald-600/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded-[2px] text-[10px] font-bold">
                    {restoreAnalysis.checksumVerified ? 'SHA-256 VERIFIED' : 'VALIDATED'}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {restoreAnalysis.categories.map((cat) => {
                    const checked = selectedRestoreCats.includes(cat.id);
                    return (
                      <label
                        key={cat.id}
                        className={`p-2 border rounded-[var(--kairo-radius)] flex flex-wrap items-center justify-between gap-2 ${
                          cat.readOnly
                            ? 'opacity-75 border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] cursor-not-allowed'
                            : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] cursor-pointer hover:border-[var(--kairo-border-strong)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            disabled={cat.readOnly}
                            checked={checked && !cat.readOnly}
                            onChange={() => {
                              sound.playClick?.();
                              setSelectedRestoreCats((prev) =>
                                prev.includes(cat.id)
                                  ? prev.filter((c) => c !== cat.id)
                                  : [...prev, cat.id]
                              );
                            }}
                            className="accent-[#F3701E] cursor-pointer"
                          />
                          <div>
                            <div className="text-[11px] font-bold text-[var(--kairo-fg)]">
                              {cat.label}
                            </div>
                            {cat.note && (
                              <div className="text-[9.5px] text-[var(--kairo-muted)]">{cat.note}</div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="px-1.5 py-0.5 border border-[var(--kairo-border-subtle)] rounded-[2px]">
                            Total: {cat.total}
                          </span>
                          <span className="px-1.5 py-0.5 border border-emerald-600/40 text-emerald-700 dark:text-emerald-300 rounded-[2px] font-bold">
                            +{cat.toRestore} Restore
                          </span>
                          {cat.conflicts > 0 && (
                            <span className="px-1.5 py-0.5 border border-[#4B607F] text-[#4B607F] dark:text-[#9BB1D0] rounded-[2px]">
                              {cat.skipped} Skipped/Newer Preserved
                            </span>
                          )}
                          {cat.invalid > 0 && (
                            <span className="px-1.5 py-0.5 border border-[var(--kairo-danger)] text-[var(--kairo-danger)] rounded-[2px]">
                              {cat.invalid} Invalid
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="text-[10px] text-[var(--kairo-muted)]">
                  Mode: <strong>Non-destructive Merge</strong> — existing and newer records are preserved, and parents restore before dependent items.
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
                  <RetroButton
                    variant="accent"
                    size="sm"
                    disabled={isBusy || selectedRestoreCats.length === 0}
                    onClick={handleConfirmRestore}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore Selected Categories ({selectedRestoreCats.length})</span>
                  </RetroButton>
                </div>
              </div>
            )}

            {restoreReport && (
              <div className="border border-emerald-600/50 bg-emerald-500/10 rounded-[var(--kairo-radius)] p-2.5 space-y-1 text-[11px]">
                <div className="font-pixel text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  RESTORE COMPLETE
                </div>
                {Object.entries(restoreReport).map(([catId, r]) => (
                  <div key={catId} className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{catId}</span>
                    {r.error ? (
                      <span className="text-[var(--kairo-danger)]">Error: {r.error}</span>
                    ) : r.readOnlySkipped ? (
                      <span className="text-[var(--kairo-muted)]">
                        {r.skipped} archived (read-only)
                      </span>
                    ) : (
                      <span>
                        +{r.restored} restored · {r.skipped} skipped · {r.invalid} invalid
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </RetroWindow>
    </Modal>
  );
}
