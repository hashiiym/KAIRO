import React from 'react';

const TONE_MAP = {
  primary: 'bg-[var(--kairo-primary)]',
  accent: 'bg-[var(--kairo-accent)]',
  strong: 'bg-[var(--kairo-fg)]',
};

export default function ProgressBar({
  value = 0,
  label,
  meta,
  tone = 'primary',
  height = 'h-2.5',
  className = '',
}) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));

  return (
    <div className={`space-y-1 ${className}`}>
      {(label || meta) && (
        <div className="flex items-center justify-between text-[11px] font-mono">
          {label && <span className="font-semibold text-[var(--kairo-fg)]">{label}</span>}
          {meta && <span className="text-[var(--kairo-muted)]">{meta}</span>}
        </div>
      )}
      <div
        className={`w-full ${height} border border-[var(--kairo-border-strong)] bg-[var(--kairo-bg)] rounded-[var(--kairo-radius)] overflow-hidden p-[1px]`}
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full transition-all duration-300 ${TONE_MAP[tone] || TONE_MAP.primary}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
