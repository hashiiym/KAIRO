import React, { useState } from 'react';
import RetroWindow from './RetroWindow';
import { googleCalendar } from '../utils/googleCalendar';
import { sound } from '../utils/audio';
import { Upload, CheckCircle, AlertCircle, LogIn } from 'lucide-react';
import Modal from './ui/Modal';
import RetroButton from './ui/RetroButton';

export default function GoogleSyncModal({ isOpen, onClose, onRefresh }) {
  const [enabled, setEnabled] = useState(googleCalendar.enabled);
  const [importStatus, setImportStatus] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const envStatus = googleCalendar.getEnvStatus();

  const handleToggle = () => {
    sound.playClick();
    try {
      googleCalendar.toggleEnabled();
      setEnabled(!enabled);
      onRefresh?.();
    } catch (err) {
      setErrorMessage(err?.message || 'Sign in required to change calendar settings.');
    }
  };

  const handleLiveGoogleOAuth = () => {
    sound.playClick();
    setIsSyncing(true);
    setErrorMessage('');
    setImportStatus('');

    googleCalendar.requestGoogleAuthAndSync(
      (count) => {
        setIsSyncing(false);
        sound.playComplete();
        setImportStatus(`Loaded ${count} events from your Google Calendar.`);
        setEnabled(true);
        onRefresh?.();
      },
      (error) => {
        setIsSyncing(false);
        sound.playDelete();
        setErrorMessage(error);
      }
    );
  };

  const handleLoadDemo = () => {
    sound.playClick();
    try {
      googleCalendar.connectDemoEvents();
      setEnabled(true);
      setImportStatus('Loaded sample Google Calendar events.');
      setErrorMessage('');
      onRefresh?.();
    } catch (err) {
      setErrorMessage(err?.message || 'Sign in required to modify calendar events.');
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    sound.playAdd();
    const reader = new FileReader();
    reader.onload = (evt) => {
      const content = evt.target?.result;
      if (typeof content === 'string') {
        try {
          const count = googleCalendar.importICS(content);
          setImportStatus(`Imported ${count} events from ${file.name}.`);
          setErrorMessage('');
          onRefresh?.();
        } catch (err) {
          setErrorMessage(err?.message || 'Sign in required before importing .ics files.');
        }
      }
    };
    reader.readAsText(file);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg">
      <RetroWindow title="GOOGLE CALENDAR SYNC" subtitle="EXTERNAL API" onClose={onClose} icon="📅">
        <div className="space-y-4 font-mono text-xs">
          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] flex items-center justify-between gap-2">
            <div>
              <span className="font-pixel text-[11px] block font-bold">CALENDAR OVERLAY</span>
              <span className="text-[11px] text-[var(--kairo-muted)]">
                {enabled ? 'Google events are visible on calendar' : 'Google events are hidden'}
              </span>
            </div>
            <RetroButton
              variant={enabled ? 'primary' : 'secondary'}
              size="sm"
              onClick={handleToggle}
            >
              {enabled ? 'Shown [ON]' : 'Hidden [OFF]'}
            </RetroButton>
          </div>

          {importStatus && (
            <div className="p-2.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-[11px] font-semibold flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0 text-[var(--kairo-primary)]" />
              <span>{importStatus}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-2.5 border border-[var(--kairo-accent)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-[11px] space-y-1">
              <div className="flex items-center gap-1.5 font-pixel text-[10px] text-[var(--kairo-accent)]">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>OAUTH NOTICE</span>
              </div>
              <p className="text-[11px] text-[var(--kairo-fg)]">{errorMessage}</p>
            </div>
          )}

          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-pixel text-[10px] font-bold">1. LIVE GOOGLE ACCOUNT SYNC</span>
              <span className="text-[9px] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1.5 py-0.5 rounded-[2px]">
                OAUTH 2.0
              </span>
            </div>
            <p className="text-[11px] text-[var(--kairo-muted)]">
              Sign in with Google to fetch your upcoming calendar meetings into KAIRO.
            </p>
            <RetroButton
              variant="primary"
              size="md"
              onClick={handleLiveGoogleOAuth}
              disabled={isSyncing}
              className="w-full"
            >
              <LogIn className="w-4 h-4" />
              <span>{isSyncing ? 'Connecting to Google…' : 'Sign In & Sync Google Calendar'}</span>
            </RetroButton>
          </div>

          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-pixel text-[10px] font-bold">2. SAMPLE MEETINGS</span>
              <RetroButton variant="secondary" size="xs" onClick={handleLoadDemo}>
                Load Sample Events
              </RetroButton>
            </div>
            <p className="text-[11px] text-[var(--kairo-muted)]">
              Populate realistic sample meetings to test calendar overlay immediately.
            </p>
          </div>

          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2">
            <span className="font-pixel text-[10px] block font-bold">3. IMPORT .ICS FILE</span>
            <div className="flex items-center gap-2">
              <label className="retro-btn h-8 px-3 text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Choose .ics File</span>
                <input
                  type="file"
                  accept=".ics,text/calendar"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <span className="text-[10px] text-[var(--kairo-muted)]">Instant offline import</span>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[var(--kairo-muted)] px-1">
            <span>Google Client ID (.env): {envStatus.hasClientId ? 'Configured' : 'Not set'}</span>
            <RetroButton variant="secondary" size="sm" onClick={onClose}>
              Done
            </RetroButton>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
