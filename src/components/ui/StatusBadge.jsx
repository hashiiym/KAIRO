import React from 'react';

const TONE_STYLES = {
  neutral:
    'border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]',
  muted:
    'border-[var(--kairo-border-subtle)] bg-[var(--kairo-bg)] text-[var(--kairo-muted)]',
  primary:
    'border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]',
  accent:
    'border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]',
  strong:
    'border-[var(--kairo-border-strong)] bg-[var(--kairo-fg)] text-[var(--kairo-elevated)]',
};

export default function StatusBadge({ children, tone = 'neutral', className = '', title }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10px] font-mono font-semibold leading-none rounded-[var(--kairo-radius)] ${
        TONE_STYLES[tone] || TONE_STYLES.neutral
      } ${className}`}
    >
      {children}
    </span>
  );
}
