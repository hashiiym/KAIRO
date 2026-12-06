import React from 'react';
import { THEME_OPTIONS, DENSITY_OPTIONS } from '../../utils/theme';
import { sound } from '../../utils/audio';
import { Check, Palette, SlidersHorizontal } from 'lucide-react';

export default function ThemeSelector({ theme, onThemeChange, density, onDensityChange, compact = false }) {
  return (
    <div className={`space-y-3 font-mono ${compact ? 'p-2' : 'p-3'}`}>
      {/* Theme Selection */}
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-pixel uppercase text-[var(--kairo-muted)] mb-1.5">
          <Palette className="w-3 h-3" />
          <span>APPEARANCE THEME</span>
        </div>
        <div className="space-y-1">
          {THEME_OPTIONS.map((opt) => {
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  sound.playClick();
                  onThemeChange?.(opt.id);
                }}
                className={`w-full text-left px-2.5 py-1.5 border rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                    : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{opt.name}</div>
                  {!compact && (
                    <div
                      className={`text-[10px] truncate ${
                        active ? 'opacity-85' : 'text-[var(--kairo-muted)]'
                      }`}
                    >
                      {opt.description}
                    </div>
                  )}
                </div>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Density Selection */}
      <div className="pt-2 border-t border-[var(--kairo-border-subtle)]">
        <div className="flex items-center gap-1.5 text-[10px] font-pixel uppercase text-[var(--kairo-muted)] mb-1.5">
          <SlidersHorizontal className="w-3 h-3" />
          <span>WORKSPACE DENSITY</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {DENSITY_OPTIONS.map((opt) => {
            const active = density === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  sound.playClick();
                  onDensityChange?.(opt.id);
                }}
                className={`px-2 py-1.5 border text-xs font-semibold rounded-[var(--kairo-radius)] cursor-pointer transition-colors duration-150 ${
                  active
                    ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border-[var(--kairo-border-strong)]'
                    : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                }`}
              >
                {opt.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
