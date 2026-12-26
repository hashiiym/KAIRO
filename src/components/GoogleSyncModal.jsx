import React, { useEffect, useState } from 'react';
import RetroWindow from './RetroWindow';
import { googleCalendar } from '../utils/googleCalendar';
import { sound } from '../utils/audio';
import {
  Upload,
  CheckCircle,
  AlertCircle,
  LogIn,
  RefreshCw,
  Unplug,
  AlertTriangle,
} from 'lucide-react';
import Modal from './ui/Modal';
import RetroButton from './ui/RetroButton';

export default function GoogleSyncModal({ isOpen, onClose, onRefresh }) {
  const [enabled, setEnabled] = useState(googleCalendar.enabled);
  const [syncState, setSyncState] = useState(() => googleCalendar.getStatus());
  const [importStatus, setImportStatus] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const unsub = googleCalendar.subscribe((_, nextStatus) => {
      if (nextStatus) setSyncState(nextStatus);
    });
    if (isOpen) {
      setErrorMessage('');
      setImportStatus('');
      googleCalendar.refreshFromServer();
    }
    return unsub;
  }, [isOpen]);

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

  const handleConnectOAuth = async () => {
    sound.playClick();
    setIsSyncing(true);
    setErrorMessage('');
    setImportStatus('');
    try {
      await googleCalendar.startOAuthConnect();
    } catch (err) {
      setIsSyncing(false);
      sound.playDelete();
      setErrorMessage(err?.message || 'Unable to start Google Calendar OAuth.');
    }
  };

  const handleSyncNow = async () => {
    sound.playClick();
    setIsSyncing(true);
    setErrorMessage('');
    setImportStatus('');
    try {
      const res = await googleCalendar.syncNow();
      sound.playComplete();
      const updatedCount = res?.pull?.updatedEvents || 0;
      const flushedCount = res?.outbox?.flushed || 0;
      setImportStatus(
        `Synced cleanly (${updatedCount} incoming, ${flushedCount} pushed).`
      );
      onRefresh?.();
    } catch (err) {
      sound.playDelete();
      setErrorMessage(err?.message || 'Sync failed cleanly.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Disconnect Google Calendar two-way sync? Your Google events will remain untouched on Google.')) {
      return;
    }
    sound.playClick();
    setIsSyncing(true);
    setErrorMessage('');
    try {
      await googleCalendar.disconnect();
      setImportStatus('Disconnected Google Calendar safely.');
      onRefresh?.();
    } catch (err) {
      setErrorMessage(err?.message || 'Disconnect failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleResolveConflict = async (linkId, resolution) => {
    sound.playClick();
    setIsSyncing(true);
    setErrorMessage('');
    try {
      await googleCalendar.resolveConflict(linkId, resolution);
      sound.playComplete();
      setImportStatus(
        resolution === 'keep_kairo'
          ? 'Conflict resolved: kept KAIRO version.'
          : 'Conflict resolved: kept Google Calendar version.'
      );
      onRefresh?.();
    } catch (err) {
      setErrorMessage(err?.message || 'Conflict resolution failed.');
    } finally {
      setIsSyncing(false);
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

  const isConnected = syncState.status === 'connected';
  const needsReconnect = syncState.status === 'reconnect_required';

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg" fullScreenMobile>
      <RetroWindow title="GOOGLE CALENDAR SYNC" subtitle="TWO-WAY SYNC" onClose={onClose} icon="📅">
        <div className="space-y-3.5 font-mono text-xs">
          {/* Connection Status Bar */}
          <div className="border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    isConnected
                      ? 'bg-emerald-500'
                      : needsReconnect
                        ? 'bg-[#F3701E]'
                        : 'bg-[var(--kairo-muted)]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="font-pixel text-[11px] font-bold">
                    {isConnected
                      ? 'CONNECTED (PERSISTENT OAUTH)'
                      : needsReconnect
                        ? 'RECONNECT REQUIRED'
                        : 'NOT CONNECTED'}
                  </div>
                  <div className="text-[10px] text-[var(--kairo-muted)] truncate">
                    {syncState.googleEmail
                      ? `${syncState.googleEmail}`
                      : 'Sign in with KAIRO, then connect Google Calendar.'}
                  </div>
                </div>
              </div>

              <RetroButton
                variant={enabled ? 'primary' : 'secondary'}
                size="xs"
                onClick={handleToggle}
              >
                {enabled ? 'Overlay [ON]' : 'Overlay [OFF]'}
              </RetroButton>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--kairo-border-subtle)] text-[10px] text-[var(--kairo-muted)]">
              <span>
                Last Sync:{' '}
                <strong className="text-[var(--kairo-fg)]">
                  {syncState.lastSyncedAt
                    ? new Date(syncState.lastSyncedAt).toLocaleString()
                    : 'Never synced'}
                </strong>
              </span>
              {syncState.pendingOutboxCount > 0 && (
                <span className="text-[#F3701E] font-bold">
                  {syncState.pendingOutboxCount} pending retry
                </span>
              )}
            </div>
          </div>

          {importStatus && (
            <div className="p-2.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-[11px] font-semibold flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0 text-[var(--kairo-primary)]" />
              <span>{importStatus}</span>
            </div>
          )}

          {(errorMessage || syncState.lastError) && (
            <div className="p-2.5 border border-[var(--kairo-accent)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] text-[11px] space-y-1">
              <div className="flex items-center gap-1.5 font-pixel text-[10px] text-[var(--kairo-accent)]">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>SYNC NOTICE</span>
              </div>
              <p className="text-[11px] text-[var(--kairo-fg)]">
                {errorMessage || syncState.lastError}
              </p>
            </div>
          )}

          {/* Conflicts Panel */}
          {Array.isArray(syncState.conflicts) && syncState.conflicts.length > 0 && (
            <div className="border border-[var(--kairo-danger)]/60 bg-[var(--kairo-danger)]/10 rounded-[var(--kairo-radius)] p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 font-pixel text-[10px] font-bold text-[var(--kairo-danger)]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{syncState.conflicts.length} SYNC CONFLICT(S) TO REVIEW</span>
              </div>
              {syncState.conflicts.map((c) => (
                <div
                  key={c.id}
                  className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] p-2 rounded-[2px] space-y-1.5 text-[11px]"
                >
                  <div>
                    <strong>KAIRO:</strong> {c.conflict_payload?.kairo?.title} (
                    {c.conflict_payload?.kairo?.date} {c.conflict_payload?.kairo?.time || ''})
                  </div>
                  <div>
                    <strong>Google:</strong>{' '}
                    {c.conflict_payload?.deletedRemotely ? (
                      <span className="text-[var(--kairo-danger)] font-semibold">
                        Deleted on Google Calendar
                      </span>
                    ) : (
                      <>
                        {c.conflict_payload?.google?.title} ({c.conflict_payload?.google?.event_date}{' '}
                        {c.conflict_payload?.google?.start_time || ''})
                      </>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <RetroButton
                      size="xs"
                      variant="primary"
                      disabled={isSyncing}
                      onClick={() => handleResolveConflict(c.id, 'keep_kairo')}
                    >
                      {c.conflict_payload?.deletedRemotely ? 'Keep & Re-create' : 'Keep KAIRO'}
                    </RetroButton>
                    <RetroButton
                      size="xs"
                      variant="secondary"
                      disabled={isSyncing}
                      onClick={() => handleResolveConflict(c.id, 'keep_google')}
                    >
                      {c.conflict_payload?.deletedRemotely ? 'Accept Delete' : 'Keep Google'}
                    </RetroButton>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Sync Actions */}
          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2.5">
            {isConnected ? (
              <div className="flex flex-wrap gap-2">
                <RetroButton
                  variant="accent"
                  size="sm"
                  disabled={isSyncing}
                  onClick={handleSyncNow}
                  className="flex-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Syncing…' : 'Sync Now'}</span>
                </RetroButton>
                <RetroButton
                  variant="secondary"
                  size="sm"
                  disabled={isSyncing}
                  onClick={handleDisconnect}
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </RetroButton>
              </div>
            ) : (
              <>
                <p className="text-[11px] text-[var(--kairo-muted)]">
                  {needsReconnect
                    ? 'Authorization expired or was revoked. Reconnect to resume background sync.'
                    : 'Connect Google OAuth offline sync to mirror synchronized tasks, edits, and deletions automatically in both directions.'}
                </p>
                <RetroButton
                  variant="primary"
                  size="md"
                  onClick={handleConnectOAuth}
                  disabled={isSyncing}
                  className="w-full"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {isSyncing
                      ? 'Redirecting to Google…'
                      : needsReconnect
                        ? 'Reconnect Google Calendar'
                        : 'Connect Google Calendar (Two-Way)'}
                  </span>
                </RetroButton>
              </>
            )}
          </div>

          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2">
            <span className="font-pixel text-[10px] block font-bold">IMPORT .ICS SNAPSHOT</span>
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
              <span className="text-[10px] text-[var(--kairo-muted)]">Manual one-time import</span>
            </div>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
