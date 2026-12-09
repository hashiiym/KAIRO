import React from 'react';
import { sound } from '../../utils/audio';

export default function ModuleNotesButton({ notesUrl, moduleName, compact = false }) {
  if (!notesUrl) return null;

  return (
    <a
      href={notesUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        e.stopPropagation();
        sound.playClick();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      title={`Open PDF notes for ${moduleName || 'module'} in new tab`}
      aria-label={`Open PDF notes for ${moduleName || 'module'}`}
      className={`inline-flex items-center shrink-0 rounded-[2px] border border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] font-mono font-bold hover:brightness-110 transition-all duration-150 ${
        compact ? 'px-1.5 py-0.5 text-[9px] leading-tight' : 'px-2 py-0.5 text-[10px] leading-tight'
      }`}
    >
      Notes ↗
    </a>
  );
}
