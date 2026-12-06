import React from 'react';
import { sound } from '../utils/audio';

export function WindowHeader({ title, subtitle, onClose, headerActions, icon }) {
  return (
    <div className="relative border-b-2 border-[var(--kairo-border-strong)] flex items-center justify-between px-3 py-2 retro-titlebar-stripes select-none gap-2">
      {/* Left square control box */}
      <div className="flex items-center gap-1.5 z-10 shrink-0">
        {onClose ? (
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onClose();
            }}
            className="w-5 h-5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center font-pixel text-[10px] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] transition-colors duration-150 cursor-pointer shadow-[1px_1px_0px_var(--kairo-border-strong)]"
            title="Close window"
            aria-label="Close window"
          >
            ■
          </button>
        ) : (
          <div className="w-5 h-5 bg-[var(--kairo-elevated)] text-[var(--kairo-muted)] border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] flex items-center justify-center font-pixel text-[9px]">
            –
          </div>
        )}
      </div>

      {/* Center Title Badge */}
      <div className="z-10 bg-[var(--kairo-elevated)] px-3 py-0.5 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center gap-2 shadow-[1px_1px_0px_var(--kairo-border-strong)] min-w-0">
        {icon && <span className="text-xs shrink-0">{icon}</span>}
        <h2 className="text-[11px] sm:text-xs font-pixel font-bold tracking-wider uppercase text-[var(--kairo-fg)] m-0 truncate">
          {title}
        </h2>
        {subtitle && (
          <span className="text-[10px] font-mono text-[var(--kairo-muted)] hidden sm:inline shrink-0">
            [{subtitle}]
          </span>
        )}
      </div>

      {/* Right header actions */}
      <div className="flex items-center gap-1.5 z-10 shrink-0">{headerActions}</div>
    </div>
  );
}

export default function RetroWindow({
  title,
  subtitle,
  children,
  onClose,
  headerActions,
  statusText,
  className = '',
  bodyClassName = '',
  icon,
}) {
  return (
    <div className={`retro-box flex flex-col overflow-hidden ${className}`}>
      <WindowHeader
        title={title}
        subtitle={subtitle}
        onClose={onClose}
        headerActions={headerActions}
        icon={icon}
      />

      {/* Main Window Body */}
      <div
        className={`flex-1 overflow-auto bg-[var(--kairo-surface)] text-[var(--kairo-fg)] ${
          bodyClassName || 'p-[var(--kairo-win-pad)]'
        }`}
      >
        {children}
      </div>

      {/* Retro Status Bar Footer */}
      {statusText && (
        <div className="border-t border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[var(--kairo-muted)] px-3 py-1.5 flex items-center justify-between text-[11px] font-mono select-none gap-2">
          <div className="truncate">{statusText}</div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2 h-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] inline-block"></span>
            <span className="w-2 h-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] inline-block"></span>
            <span className="text-[10px] opacity-80 ml-0.5">SYS:READY</span>
          </div>
        </div>
      )}
    </div>
  );
}
