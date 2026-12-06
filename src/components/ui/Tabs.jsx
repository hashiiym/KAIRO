import React from 'react';
import { sound } from '../../utils/audio';

export default function Tabs({ items = [], value, onChange, className = '', size = 'md', wrapMobile = false }) {
  const padCls = size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs';

  return (
    <div
      role="tablist"
      className={`inline-flex items-center border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] overflow-hidden ${
        wrapMobile ? 'flex-wrap sm:flex-nowrap' : ''
      } ${className}`}
    >
      {items.map((item) => {
        const isActive = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => {
              sound.playClick();
              onChange?.(item.id);
            }}
            className={`${padCls} min-h-[40px] md:min-h-0 font-mono font-semibold transition-colors duration-150 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
              isActive
                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-bg)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
