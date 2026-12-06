import React from 'react';
import { sound } from '../../utils/audio';

const VARIANT_CLASSES = {
  primary: 'retro-btn-primary',
  accent: 'retro-btn-accent',
  secondary: 'retro-btn',
  ghost:
    'border border-transparent bg-transparent text-[var(--kairo-fg)] hover:border-[var(--kairo-border-subtle)] hover:bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] transition-colors duration-150 cursor-pointer inline-flex items-center justify-center gap-1.5 font-mono font-medium',
  danger:
    'border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] text-[var(--kairo-danger)] hover:bg-[var(--kairo-danger)] hover:text-white rounded-[var(--kairo-radius)] shadow-[2px_2px_0px_var(--kairo-border-strong)] transition-all duration-150 cursor-pointer inline-flex items-center justify-center gap-1.5 font-mono font-semibold',
};

const SIZE_CLASSES = {
  xs: 'h-7 px-2 text-[11px]',
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-[var(--kairo-btn-h)] px-3.5 text-xs sm:text-sm',
  lg: 'h-10 px-4 text-sm',
};

export default function RetroButton({
  children,
  variant = 'secondary',
  size = 'md',
  className = '',
  onClick,
  disabled = false,
  type = 'button',
  silent = false,
  ...rest
}) {
  const handleClick = (e) => {
    if (disabled) return;
    if (!silent) sound.playClick();
    if (onClick) onClick(e);
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={handleClick}
      className={`${VARIANT_CLASSES[variant] || VARIANT_CLASSES.secondary} ${
        SIZE_CLASSES[size] || SIZE_CLASSES.md
      } ${disabled ? 'opacity-45 cursor-not-allowed shadow-none' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
