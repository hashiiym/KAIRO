import React from 'react';
import { sound } from '../../utils/audio';

export default function IconButton({
  icon,
  label,
  onClick,
  className = '',
  active = false,
  disabled = false,
  size = 'md',
  type = 'button',
  ...rest
}) {
  const sizeCls = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-9 h-9' : 'w-8 h-8';

  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        if (disabled) return;
        sound.playClick();
        if (onClick) onClick(e);
      }}
      className={`${sizeCls} inline-flex items-center justify-center border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer ${
        active
          ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
          : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:border-[var(--kairo-border-strong)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)]'
      } ${disabled ? 'opacity-40 cursor-not-allowed' : ''} ${className}`}
      {...rest}
    >
      {icon}
    </button>
  );
}
