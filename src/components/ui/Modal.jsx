import React, { useEffect } from 'react';

export default function Modal({ isOpen, onClose, children, maxWidth = 'max-w-lg', zIndex = 'z-50' }) {
  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 bg-black/55 ${zIndex} flex items-center justify-center p-3 sm:p-4 backdrop-blur-[1px]`}
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className={`w-full ${maxWidth} max-h-[92vh] flex flex-col`}>{children}</div>
    </div>
  );
}
