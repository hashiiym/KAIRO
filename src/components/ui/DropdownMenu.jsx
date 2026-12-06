import React, { useState, useRef, useEffect } from 'react';
import { sound } from '../../utils/audio';

export default function DropdownMenu({
  trigger,
  children,
  align = 'left',
  widthClass = 'w-56',
  open: controlledOpen,
  onOpenChange,
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (val) => {
    if (onOpenChange) onOpenChange(val);
    else setInternalOpen(val);
  };

  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative inline-block">
      {typeof trigger === 'function' ? (
        trigger({ isOpen, toggle: () => { sound.playClick(); setOpen(!isOpen); }, close: () => setOpen(false) })
      ) : (
        <div
          onClick={() => {
            sound.playClick();
            setOpen(!isOpen);
          }}
        >
          {trigger}
        </div>
      )}

      {isOpen && (
        <div
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } top-full mt-1.5 ${widthClass} bg-[var(--kairo-elevated)] border-2 border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] z-50 py-1.5 text-xs font-mono text-[var(--kairo-fg)]`}
        >
          {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
        </div>
      )}
    </div>
  );
}
