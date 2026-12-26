import React, { useEffect, useRef, useState } from 'react';
import Modal from './ui/Modal';
import RetroWindow from './RetroWindow';
import RetroButton from './ui/RetroButton';
import FileDropzone from './ui/FileDropzone';
import { validateFileForImportTarget } from '../utils/fileClassification';
import { FileUp, Download, Check } from 'lucide-react';
import { sound } from '../utils/audio';

const TARGET_META = {
  tasks_csv: {
    title: 'IMPORT TASKS CSV',
    subtitle: 'TASK DESK',
    accept: '.csv,text/csv',
    dropTitle: 'Drop Tasks CSV here or browse',
    dropHint: 'Columns: Title/Description, Date, Time, Priority, Category',
  },
  syllabus_csv: {
    title: 'IMPORT SYLLABUS CSV',
    subtitle: 'SYLLABUS EXAM TRACKER',
    accept: '.csv,text/csv',
    dropTitle: 'Drop Syllabus CSV here or browse',
    dropHint: 'Columns: Subject, Module, Topic (RFC-4180 CSV)',
  },
  classroom_csv: {
    title: 'IMPORT CLASSROOM CSV',
    subtitle: 'COURSE LECTURE LIBRARY',
    accept: '.csv,text/csv',
    dropTitle: 'Drop Classroom CSV here or browse',
    dropHint: 'Columns: Subject, Module, Topic, Video ID / Schedule',
  },
  module_notes_csv: {
    title: 'IMPORT MODULE NOTES CSV',
    subtitle: 'GOOGLE DRIVE PDF LINKS',
    accept: '.csv,text/csv',
    dropTitle: 'Drop Module Notes CSV here or browse',
    dropHint: 'Columns: subject, module_name, notes_url',
  },
  habit_json: {
    title: 'RESTORE HABITS BACKUP',
    subtitle: 'HABIT DESK JSON',
    accept: '.json,application/json',
    dropTitle: 'Drop Habits JSON or KAIRO Backup JSON',
    dropHint: 'Non-destructive merge preserves existing habits & check-ins',
  },
};

export default function ImportDropModal({
  isOpen,
  onClose,
  target = 'tasks_csv',
  onSwitchTarget,
  onDownloadSample,
  onConfirmImport,
}) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileText, setFileText] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [progressPct, setProgressPct] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [recommendation, setRecommendation] = useState(null);
  const readerRef = useRef(null);

  const meta = TARGET_META[target] || TARGET_META.tasks_csv;

  useEffect(() => {
    if (isOpen) {
      setSelectedFile(null);
      setFileText('');
      setIsBusy(false);
      setProgressPct(null);
      setStatusMessage('');
      setErrorMessage('');
      setRecommendation(null);
    }
  }, [isOpen, target]);

  const handleFileSelected = (file) => {
    setSelectedFile(file);
    setFileText('');
    setStatusMessage('');
    setErrorMessage('');
    setRecommendation(null);
    setProgressPct(15);

    const reader = new FileReader();
    readerRef.current = reader;
    reader.onprogress = (evt) => {
      if (evt.lengthComputable) {
        setProgressPct(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    reader.onload = (evt) => {
      setProgressPct(null);
      const text = evt.target?.result;
      if (typeof text !== 'string') {
        setErrorMessage('Could not read file contents.');
        return;
      }

      const check = validateFileForImportTarget({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size || text.length,
        textContent: text,
        expectedTarget: target,
      });

      if (!check.ok) {
        setErrorMessage(check.error);
        if (check.recommendation) {
          setRecommendation({
            label: check.recommendation.label,
            onClick: () => {
              onSwitchTarget?.(check.recommendation.target);
            },
          });
        }
        return;
      }

      setFileText(text);
      setStatusMessage(`Validated ${file.name} — ready to import.`);
    };
    reader.onerror = () => {
      setProgressPct(null);
      setErrorMessage('Failed reading selected file.');
    };
    reader.readAsText(file);
  };

  const handleCancel = () => {
    try {
      readerRef.current?.abort();
    } catch {}
    setIsBusy(false);
    setProgressPct(null);
    setSelectedFile(null);
    setFileText('');
    setErrorMessage('');
  };

  const handleImportSubmit = async () => {
    if (!selectedFile || !fileText || isBusy) return;
    setIsBusy(true);
    setErrorMessage('');
    setProgressPct(50);

    try {
      const res = await onConfirmImport?.({ file: selectedFile, text: fileText, target });
      setProgressPct(null);
      if (res && res.ok === false) {
        setErrorMessage(res.error || 'Import failed.');
        if (res.recommendation && onSwitchTarget) {
          setRecommendation({
            label: res.recommendation.label,
            onClick: () => onSwitchTarget(res.recommendation.target),
          });
        }
        return;
      }
      sound.playComplete?.();
      onClose?.();
    } catch (err) {
      setProgressPct(null);
      setErrorMessage(err?.message || 'Import error.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg" fullScreenMobile>
      <RetroWindow
        title={meta.title}
        subtitle={meta.subtitle}
        onClose={onClose}
        icon={<FileUp className="w-3.5 h-3.5 text-[#F3701E]" />}
        bodyClassName="p-3 sm:p-4 font-mono text-xs space-y-3"
      >
        <FileDropzone
          accept={meta.accept}
          title={meta.dropTitle}
          subtitle={meta.dropHint}
          selectedFile={selectedFile}
          onFileSelected={handleFileSelected}
          onClear={() => {
            setSelectedFile(null);
            setFileText('');
            setErrorMessage('');
            setStatusMessage('');
            setRecommendation(null);
          }}
          onCancel={handleCancel}
          isBusy={isBusy}
          progressPct={progressPct}
          statusMessage={statusMessage}
          errorMessage={errorMessage}
          recommendation={recommendation}
          inputAriaLabel={meta.title}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
          {onDownloadSample ? (
            <button
              type="button"
              onClick={onDownloadSample}
              className="px-2.5 py-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Sample Template</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2 ml-auto">
            <RetroButton variant="outline" size="sm" onClick={onClose}>
              Cancel
            </RetroButton>
            <RetroButton
              variant="accent"
              size="sm"
              disabled={!fileText || Boolean(errorMessage) || isBusy}
              onClick={handleImportSubmit}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isBusy ? 'Importing…' : 'Confirm Import'}</span>
            </RetroButton>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
