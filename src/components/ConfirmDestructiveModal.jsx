import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import { createKairoBackup, triggerJsonDownload, writeBackupMetadata } from '../utils/backup';
import { AlertTriangle, Download, Trash2, CheckCircle2 } from 'lucide-react';
import { sound } from '../utils/audio';

/**
 * Reusable accidental-deletion guard offering a 1-click JSON backup
 * before any destructive wipe or bulk deletion.
 */
export default function ConfirmDestructiveModal({
  isOpen,
  onClose,
  title = 'CONFIRM PERMANENT DELETE',
  description = 'This action permanently deletes your selected records.',
  backupCategories = ['tasks'],
  supabaseClient = null,
  authUserId = 'anon',
  localStateSnapshot = {},
  confirmButtonLabel = 'Delete Permanently',
  onConfirmDelete,
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupDownloadedName, setBackupDownloadedName] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setAcknowledged(false);
      setBackupDownloadedName('');
      setErrorMsg('');
      setBackupBusy(false);
      setDeleteBusy(false);
    }
  }, [isOpen]);

  const handleDownloadBackupFirst = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setErrorMsg('');
    try {
      const { jsonText, filename, archive } = await createKairoBackup({
        selectedCategoryIds: backupCategories,
        supabaseClient,
        authUserId,
        localStateSnapshot,
      });
      triggerJsonDownload(filename, jsonText);
      writeBackupMetadata(authUserId, {
        lastBackupAt: archive.createdAt,
        lastBackupFilename: filename,
      });
      setBackupDownloadedName(filename);
      sound.playComplete?.();
    } catch (err) {
      setErrorMsg(err?.message || 'Could not create safety backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleProceedDelete = async () => {
    if (!acknowledged || deleteBusy) return;
    setDeleteBusy(true);
    setErrorMsg('');
    try {
      const res = await onConfirmDelete?.();
      if (res === false) {
        setDeleteBusy(false);
        return;
      }
      sound.playDelete?.();
      onClose?.();
    } catch (err) {
      setErrorMsg(err?.message || 'Delete operation failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-md">
      <RetroWindow
        title={title}
        subtitle="SAFETY GUARD"
        onClose={onClose}
        icon={<AlertTriangle className="w-3.5 h-3.5 text-[var(--kairo-danger)]" />}
        bodyClassName="p-3 sm:p-4 font-mono text-xs space-y-3"
      >
        <div className="border border-[var(--kairo-danger)]/50 bg-[var(--kairo-danger)]/10 text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] p-2.5 leading-relaxed">
          {description}
        </div>

        {/* One-click Backup Before Destructive Action */}
        <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-2">
          <div className="text-[11px] font-bold text-[var(--kairo-fg)]">
            Recommended: Save a backup before deleting
          </div>
          <RetroButton
            variant="primary"
            size="sm"
            disabled={backupBusy || deleteBusy}
            onClick={handleDownloadBackupFirst}
            className="w-full justify-center"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{backupBusy ? 'Creating Backup…' : 'Download Backup First (.json)'}</span>
          </RetroButton>
          {backupDownloadedName && (
            <div className="text-[10px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Saved {backupDownloadedName}</span>
            </div>
          )}
        </div>

        <label className="flex items-start gap-2 cursor-pointer p-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)]">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5 accent-[#F3701E] cursor-pointer"
          />
          <span className="text-[11px] text-[var(--kairo-fg)]">
            I confirm this permanent deletion cannot be automatically undone without a backup.
          </span>
        </label>

        {errorMsg && (
          <div className="text-[11px] text-[var(--kairo-danger)] font-semibold">{errorMsg}</div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
          <RetroButton variant="outline" size="sm" onClick={onClose} disabled={deleteBusy}>
            Cancel
          </RetroButton>
          <RetroButton
            variant="danger"
            size="sm"
            disabled={!acknowledged || deleteBusy}
            onClick={handleProceedDelete}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleteBusy ? 'Deleting…' : confirmButtonLabel}</span>
          </RetroButton>
        </div>
      </RetroWindow>
    </Modal>
  );
}
