import React from 'react';
import RetroWindow from './RetroWindow';
import KairoLogo from './ui/KairoLogo';
import RetroButton from './ui/RetroButton';
import Modal from './ui/Modal';

export default function HelpModal({ isOpen, onClose, onOpenApiGuide }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg">
      <RetroWindow title="ABOUT KAIRO" subtitle="SYSTEM INFO & GUIDE" onClose={onClose}>
        <div className="space-y-4 font-mono text-xs">
          {/* Brand Header */}
          <div className="border border-[var(--kairo-border-strong)] p-3.5 bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] flex items-center gap-3.5 shadow-[var(--kairo-shadow-sm)]">
            <KairoLogo size={44} />
            <div>
              <h3 className="font-retro text-sm text-[var(--kairo-fg)]">KAIRO V2.0</h3>
              <p className="text-xs text-[var(--kairo-muted)] mt-1">
                Own your time. — Retro Minimalist Personal Workstation
              </p>
            </div>
          </div>

          {/* Overview */}
          <div className="space-y-1.5">
            <div className="font-pixel text-[11px] font-bold text-[var(--kairo-primary)]">
              WORKSTATION ARCHITECTURE
            </div>
            <p className="text-[var(--kairo-fg)] leading-relaxed">
              KAIRO pairs classic personal-computer clarity with cloud task sync, a multi-view
              calendar, structured YouTube Classroom lectures, academic syllabus tracking, and a
              dual-engine Gemini + Groq AI coach.
            </p>
          </div>

          {/* Shortcuts & Features */}
          <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2">
            <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)]">
              QUICK REFERENCE
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div>
                <strong>Workspace:</strong> Resizable Tasks + Calendar split
              </div>
              <div>
                <strong>Classroom:</strong> Fetch-once cached YouTube lectures
              </div>
              <div>
                <strong>KAIRO AI:</strong> Dual Gemini 2.5 Flash + Groq Llama 3.3
              </div>
              <div>
                <strong>Appearance:</strong> Switch themes &amp; density in View
              </div>
            </div>
          </div>

          {/* Sync & Integrations Summary */}
          <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-1">
            <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)]">
              CLOUD &amp; INTEGRATIONS
            </div>
            <p className="text-[11px] text-[var(--kairo-muted)] leading-relaxed">
              Supabase PostgreSQL &amp; Auth, Google Calendar REST API v3, YouTube Data API v3,
              Browser Notifications, and Web Audio 8-bit synthesis.
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
            <RetroButton
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose?.();
                onOpenApiGuide?.();
              }}
            >
              System APIs &amp; Env Guide →
            </RetroButton>
            <RetroButton variant="primary" size="sm" onClick={onClose}>
              Dismiss
            </RetroButton>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
