import React from 'react';

export default function EmptyState({ icon, title, description, actions, className = '' }) {
  return (
    <div
      className={`p-8 text-center border border-dashed border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] space-y-3 ${className}`}
    >
      {icon && (
        <div className="flex justify-center text-[var(--kairo-muted)] opacity-60">{icon}</div>
      )}
      <div className="space-y-1">
        <p className="font-pixel text-xs text-[var(--kairo-fg)] tracking-wide uppercase">
          {title}
        </p>
        {description && (
          <p className="text-xs font-mono text-[var(--kairo-muted)] max-w-md mx-auto leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center justify-center gap-2 flex-wrap pt-1">{actions}</div>}
    </div>
  );
}
