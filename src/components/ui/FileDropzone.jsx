import React, { useRef, useState } from 'react';
import { Upload, FileText, X, AlertTriangle, CheckCircle2, ArrowRight } from 'lucide-react';
import { formatFileSize } from '../../utils/fileClassification';
import { sound } from '../../utils/audio';

/**
 * Reusable retro-themed FileDropzone component supporting pointer drag-and-drop,
 * nested drag counter stabilization, keyboard navigation, mobile tap browsing,
 * selected-file preview, progress indicator, cancellation, and destination recommendations.
 */
export default function FileDropzone({
  accept = '.csv',
  title = 'Drop file here or browse',
  subtitle = '',
  selectedFile = null,
  onFileSelected,
  onClear,
  onCancel,
  isBusy = false,
  progressPct = null,
  statusMessage = '',
  errorMessage = '',
  recommendation = null,
  disabled = false,
  compact = false,
  inputAriaLabel = 'Upload file',
}) {
  const inputRef = useRef(null);
  const dragDepthRef = useRef(0);
  const [isDragActive, setIsDragActive] = useState(false);

  const openPicker = () => {
    if (disabled || isBusy) return;
    if (inputRef.current) {
      inputRef.current.value = '';
      inputRef.current.click();
    }
  };

  const handleDragEnter = (e) => {
    if (disabled || isBusy) return;
    if (e.dataTransfer?.types && !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragActive(true);
  };

  const handleDragOver = (e) => {
    if (disabled || isBusy) return;
    if (e.dataTransfer?.types && !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e) => {
    if (disabled || isBusy) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragActive(false);
    if (disabled || isBusy) return;
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) {
      sound.playClick?.();
      onFileSelected?.(dropped);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPicker();
    }
  };

  return (
    <div className="space-y-2 font-mono">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) {
            sound.playClick?.();
            onFileSelected?.(picked);
          }
          e.target.value = '';
        }}
        className="hidden"
        aria-label={inputAriaLabel}
        disabled={disabled || isBusy}
      />

      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || isBusy}
        aria-label={`${title}${subtitle ? `. ${subtitle}` : ''}`}
        onClick={openPicker}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative border-2 border-dashed rounded-[var(--kairo-radius)] transition-colors duration-150 select-none ${
          compact ? 'px-3 py-3' : 'px-4 py-5'
        } ${
          disabled
            ? 'opacity-50 cursor-not-allowed border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)]'
            : isDragActive
              ? 'border-[#4B607F] bg-[#4B607F]/15 cursor-copy'
              : 'border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)]/70 hover:bg-[var(--kairo-elevated)] cursor-pointer'
        }`}
      >
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <div className="flex flex-col sm:flex-row items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-[var(--kairo-radius)] border border-[var(--kairo-border-strong)] flex items-center justify-center shrink-0 ${
                isDragActive
                  ? 'bg-[#4B607F] text-white'
                  : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)]'
              }`}
            >
              <Upload className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)] truncate">
                {isDragActive ? 'Release to attach file' : title}
              </div>
              {subtitle && (
                <div className="text-[10px] text-[var(--kairo-muted)] mt-0.5 truncate">
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          <span className="min-h-[36px] md:min-h-0 px-3 py-1.5 border border-[var(--kairo-border-strong)] bg-[#F3701E] text-[#1B1B1B] rounded-[var(--kairo-radius)] text-[11px] font-bold inline-flex items-center justify-center shrink-0 shadow-[1px_1px_0px_var(--kairo-border-strong)]">
            {selectedFile ? 'Replace File' : 'Browse File'}
          </span>
        </div>
      </div>

      {/* Selected file preview & cancel / clear controls */}
      {selectedFile && (
        <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-3.5 h-3.5 text-[#4B607F] shrink-0" />
            <span className="font-bold text-[var(--kairo-fg)] truncate max-w-[200px] sm:max-w-[300px]">
              {selectedFile.name}
            </span>
            <span className="text-[10px] text-[var(--kairo-muted)] shrink-0">
              ({formatFileSize(selectedFile.size)})
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isBusy && onCancel && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCancel();
                }}
                className="min-h-[32px] md:min-h-0 px-2 py-0.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:border-[#F3701E] rounded-[2px] text-[10px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
            )}
            {!isBusy && onClear && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClear();
                }}
                aria-label="Remove selected file"
                className="min-h-[32px] min-w-[32px] md:min-h-0 md:min-w-0 p-1 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] rounded-[2px] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Measurable upload / restore progress */}
      {progressPct !== null && Number.isFinite(Number(progressPct)) && (
        <div className="space-y-1">
          <div className="w-full h-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-surface)] rounded-[2px] overflow-hidden">
            <div
              className="h-full bg-[#F3701E] transition-all duration-150"
              style={{ width: `${Math.max(4, Math.min(100, Number(progressPct)))}%` }}
            />
          </div>
          {statusMessage && (
            <div className="text-[10px] text-[var(--kairo-muted)]">{statusMessage}</div>
          )}
        </div>
      )}

      {statusMessage && progressPct === null && !errorMessage && (
        <div className="border border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 rounded-[var(--kairo-radius)] text-[11px] flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="border border-[var(--kairo-danger)] bg-[var(--kairo-danger)]/10 text-[var(--kairo-danger)] px-2.5 py-2 rounded-[var(--kairo-radius)] text-[11px] space-y-1.5">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          {recommendation?.onClick && (
            <button
              type="button"
              onClick={recommendation.onClick}
              className="ml-5 px-2.5 py-1 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:border-[#F3701E] rounded-[var(--kairo-radius)] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{recommendation.label || 'Open recommended importer'}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
