import React, { useEffect } from 'react';

const MD_MAX_WIDTH_MAP = {
  'max-w-sm': 'md:max-w-sm',
  'max-w-md': 'md:max-w-md',
  'max-w-lg': 'md:max-w-lg',
  'max-w-xl': 'md:max-w-xl',
  'max-w-2xl': 'md:max-w-2xl',
  'max-w-3xl': 'md:max-w-3xl',
};

export default function Modal({
  isOpen,
  onClose,
  children,
  maxWidth = 'max-w-lg',
  zIndex = 'z-50',
  fullScreenMobile = false,
}) {
  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const mdMaxWidthClass = MD_MAX_WIDTH_MAP[maxWidth] || 'md:max-w-lg';

  return (
    <div
      className={`fixed inset-0 bg-black/55 ${zIndex} flex items-center justify-center ${
        fullScreenMobile ? 'p-0 md:p-4' : 'p-3 sm:p-4'
      } backdrop-blur-[1px]`}
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div
        className={`w-full ${
          fullScreenMobile
            ? `h-[100dvh] md:h-auto ${mdMaxWidthClass} md:max-h-[92vh]`
            : `${maxWidth} max-h-[92vh]`
        } flex flex-col`}
      >
        {children}
      </div>
    </div>
  );
}
