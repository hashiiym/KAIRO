import React from 'react';

export default function KairoLogo({
  size = 28,
  variant = 'emblem', // 'emblem' | 'horizontal'
  darkSurface,
  showTagline = false,
  className = '',
}) {
  const isDark =
    darkSurface !== undefined
      ? darkSurface
      : typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-theme') === 'midnight-retro';

  if (variant === 'horizontal') {
    const src = isDark
      ? '/KAIRO-brand-pack/kairo-horizontal-dark.png'
      : '/KAIRO-brand-pack/kairo-horizontal-light.png';
    return (
      <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
        <img
          src={src}
          alt="KAIRO"
          className="block w-auto object-contain shrink-0"
          style={{ height: size }}
        />
        {showTagline && (
          <span className="text-[10px] font-mono text-[var(--kairo-muted)] hidden md:inline">
            Own your time.
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-2 select-none ${className}`}>
      <img
        src="/KAIRO-brand-pack/kairo-emblem.png"
        alt="KAIRO"
        width={size}
        height={size}
        className="shrink-0 block object-contain"
        style={{ width: size, height: size }}
      />
      {showTagline && (
        <span className="text-[10px] font-mono text-[var(--kairo-muted)]">Own your time.</span>
      )}
    </div>
  );
}
