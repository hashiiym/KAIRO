import React from 'react';
import RetroWindow from './RetroWindow';
import { sound } from '../utils/audio';
import { Check, Clock } from 'lucide-react';
import Modal from './ui/Modal';
import RetroButton from './ui/RetroButton';

export default function RetroAlertModal({ alert: alertObj, onClose, onCompleteTask }) {
  if (!alertObj) return null;

  const handleComplete = () => {
    sound.playComplete();
    if (alertObj.task && onCompleteTask) {
      onCompleteTask(alertObj.task.id);
    }
    onClose();
  };

  const handleSnooze = () => {
    sound.playClick();
    onClose();
  };

  return (
    <Modal isOpen={Boolean(alertObj)} onClose={onClose} maxWidth="max-w-md" zIndex="z-50">
      <RetroWindow title="KAIRO REMINDER" subtitle="DUE NOW" onClose={onClose} icon="🔔">
        <div className="space-y-4 font-mono text-xs">
          <div className="border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-4 bg-[var(--kairo-elevated)] space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[var(--kairo-radius)] flex items-center justify-center font-pixel text-lg font-bold shrink-0">
                !
              </div>
              <div>
                <h4 className="font-pixel text-xs font-bold uppercase">
                  {alertObj.title || 'TASK REMINDER'}
                </h4>
                <p className="text-[11px] text-[var(--kairo-muted)] mt-0.5">
                  Triggered at {alertObj.timestamp}
                </p>
              </div>
            </div>

            <div className="p-3 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] text-sm font-semibold">
              {alertObj.message}
            </div>

            {alertObj.task && (
              <div className="text-[11px] text-[var(--kairo-muted)] flex items-center gap-2">
                <span>#{alertObj.task.tag}</span>
                <span>·</span>
                <span>Priority: {alertObj.task.priority}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <RetroButton variant="secondary" size="sm" onClick={handleSnooze}>
              <Clock className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </RetroButton>
            <RetroButton variant="accent" size="sm" onClick={handleComplete}>
              <Check className="w-3.5 h-3.5" />
              <span>Mark Complete</span>
            </RetroButton>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
