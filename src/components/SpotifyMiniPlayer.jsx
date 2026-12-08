import React, { useState, useEffect, useRef } from 'react';
import {
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Volume2,
  ExternalLink,
  Minus,
  X,
  RotateCcw,
  RefreshCw,
  LogOut,
  Disc3,
  AlertTriangle,
} from 'lucide-react';
import { sound } from '../utils/audio';
import { SPOTIFY_OPEN_URL } from '../utils/spotify';
import './SpotifyMiniPlayer.css';

const POS_STORAGE_KEY = 'kairo_spotify_pos_v1';
const WIDGET_WIDTH = 300;

function formatMs(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function getDefaultPosition(minimized = false, actualHeight = null) {
  if (typeof window === 'undefined') return { x: 24, y: 80 };
  const margin = 16;
  const approxHeight = actualHeight || (minimized ? 68 : 350);
  return {
    x: Math.max(8, window.innerWidth - WIDGET_WIDTH - margin),
    y: Math.max(56, window.innerHeight - approxHeight - margin),
  };
}

function clampPosition(pos, minimized = false, actualHeight = null) {
  if (typeof window === 'undefined') return pos;
  const w = Math.min(WIDGET_WIDTH, window.innerWidth - 24);
  const h = actualHeight || (minimized ? 68 : 350);
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(56, window.innerHeight - h - 8);
  return {
    x: Math.max(8, Math.min(maxX, Math.round(pos.x))),
    y: Math.max(56, Math.min(maxY, Math.round(pos.y))),
  };
}

function SpotifyMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="12" cy="12" r="10" fill="#1DB954" stroke="#1B1B1B" strokeWidth="1.5" />
      <path
        d="M7.5 9.8C10.8 8.9 14.3 9.2 17.1 10.7"
        stroke="#1B1B1B"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M8.3 12.8C11 12.1 13.8 12.3 16.1 13.6"
        stroke="#1B1B1B"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M9.1 15.6C11.2 15.1 13.4 15.3 15.1 16.2"
        stroke="#1B1B1B"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function SpotifyMiniPlayer({
  isOpen,
  isMinimized,
  onToggleMinimize,
  onClose,
  isModalOpen = false,
  spotify,
}) {
  const [position, setPosition] = useState(() => {
    try {
      const saved = localStorage.getItem(POS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return clampPosition(parsed, isMinimized);
        }
      }
    } catch {}
    return getDefaultPosition(isMinimized);
  });

  const [volumeDraft, setVolumeDraft] = useState(null);
  const windowRef = useRef(null);
  const draggingRef = useRef(false);
  const offsetRef = useRef({ x: 0, y: 0 });
  const volumeTimerRef = useRef(null);

  // Persist coordinates cleanly
  useEffect(() => {
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(position));
    } catch {}
  }, [position]);

  // Clamp coordinates when opened, resized, or expanded/collapsed so widget never clips off-screen
  useEffect(() => {
    if (!isOpen) return;
    const clampNow = () => {
      const h = windowRef.current?.offsetHeight || null;
      setPosition((curr) => clampPosition(curr, isMinimized, h));
    };
    const frameId = requestAnimationFrame(clampNow);
    window.addEventListener('resize', clampNow);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', clampNow);
    };
  }, [isOpen, isMinimized]);

  useEffect(() => {
    return () => {
      if (volumeTimerRef.current) clearTimeout(volumeTimerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const {
    isPolicyConfirmed,
    isConfigured,
    isConnected,
    isClassroomRestricted,
    playback,
    displayProgressMs,
    isCommandPending,
    error,
    connect,
    disconnect,
    refreshPlayback,
    togglePlayPause,
    nextTrack,
    prevTrack,
    changeVolume,
    seekTo,
    openSpotifyExternal,
  } = spotify;

  const handleTitlePointerDown = (e) => {
    if (e.target.closest('button, a, input')) return;
    e.preventDefault();
    draggingRef.current = true;
    offsetRef.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };

    const onMove = (moveEvt) => {
      if (!draggingRef.current) return;
      const h = windowRef.current?.offsetHeight || null;
      setPosition(
        clampPosition(
          {
            x: moveEvt.clientX - offsetRef.current.x,
            y: moveEvt.clientY - offsetRef.current.y,
          },
          isMinimized,
          h
        )
      );
    };

    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleTitleKeyDown = (e) => {
    const step = e.shiftKey ? 24 : 10;
    const h = windowRef.current?.offsetHeight || null;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPosition((p) => clampPosition({ x: p.x - step, y: p.y }, isMinimized, h));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPosition((p) => clampPosition({ x: p.x + step, y: p.y }, isMinimized, h));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPosition((p) => clampPosition({ x: p.x, y: p.y - step }, isMinimized, h));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPosition((p) => clampPosition({ x: p.x, y: p.y + step }, isMinimized, h));
    }
  };

  const handleResetPosition = () => {
    sound.playClick();
    const h = windowRef.current?.offsetHeight || null;
    const def = getDefaultPosition(isMinimized, h);
    setPosition(def);
  };

  const durationMs = playback?.durationMs || 0;
  const progressPct =
    durationMs > 0 ? Math.min(100, Math.max(0, (displayProgressMs / durationMs) * 100)) : 0;

  const activeVolume =
    volumeDraft !== null
      ? volumeDraft
      : typeof playback?.device?.volumePercent === 'number'
        ? playback.device.volumePercent
        : 50;

  const handleVolumeChange = (e) => {
    const nextVol = Number(e.target.value);
    setVolumeDraft(nextVol);
    if (volumeTimerRef.current) clearTimeout(volumeTimerRef.current);
    volumeTimerRef.current = setTimeout(async () => {
      await changeVolume(nextVol);
      setVolumeDraft(null);
    }, 280);
  };

  const handleProgressClick = (e) => {
    if (!isPolicyConfirmed || !playback?.active || playback?.disallows?.seeking || !durationMs) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(Math.round(ratio * durationMs));
  };

  return (
    <aside
      ref={windowRef}
      aria-label="Spotify Music Controller"
      data-testid="spotify-mini-player"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
      }}
      className={`fixed z-30 kairo-spotify-window ${
        isModalOpen ? 'pointer-events-none opacity-60' : ''
      }`}
    >
      {/* Draggable Slate-Blue Title Bar (Drag Handle Only + Keyboard Arrows) */}
      <div
        role="region"
        tabIndex={0}
        aria-label="Music controller window title bar. Use arrow keys to reposition."
        onPointerDown={handleTitlePointerDown}
        onKeyDown={handleTitleKeyDown}
        className="kairo-spotify-titlebar px-2.5 py-1.5 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <SpotifyMark />
          <span className="font-pixel text-[11px] font-bold tracking-wider uppercase truncate">
            MUSIC
          </span>
          {!isPolicyConfirmed && (
            <span className="text-[9px] font-mono font-bold px-1 py-0.5 bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border border-[var(--kairo-border-strong)] rounded-[2px] shrink-0">
              PROTOTYPE
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleResetPosition}
            className="w-5 h-5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border border-[var(--kairo-border-strong)] rounded-[2px] flex items-center justify-center hover:bg-[var(--kairo-accent)] cursor-pointer"
            title="Reset window position"
            aria-label="Reset music window position"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onToggleMinimize?.();
            }}
            className="w-5 h-5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border border-[var(--kairo-border-strong)] rounded-[2px] flex items-center justify-center hover:bg-[var(--kairo-accent)] cursor-pointer"
            title={isMinimized ? 'Expand music player' : 'Minimize music player'}
            aria-label={isMinimized ? 'Expand music player' : 'Minimize music player'}
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onClose?.();
            }}
            className="w-5 h-5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border border-[var(--kairo-border-strong)] rounded-[2px] flex items-center justify-center hover:bg-[var(--kairo-danger)] hover:text-white cursor-pointer"
            title="Close controller (reopen from View > Music)"
            aria-label="Close music controller"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Minimized Compact Strip */}
      {isMinimized ? (
        <div className="px-2.5 py-1.5 bg-[var(--kairo-elevated)] flex items-center justify-between gap-2 text-[11px]">
          <div className="min-w-0 flex-1 truncate font-semibold">
            {!isPolicyConfirmed
              ? 'Spotify Launcher (Prototype)'
              : playback?.trackName
                ? `${playback.isPlaying ? '▶ ' : '⏸ '}${playback.trackName}`
                : isConnected
                  ? 'Spotify Ready'
                  : 'Spotify Disconnected'}
          </div>
          <a
            href={SPOTIFY_OPEN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] font-bold text-[var(--kairo-primary)] hover:underline shrink-0 inline-flex items-center gap-0.5"
          >
            <span>Spotify</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      ) : (
        <div className="p-2.5 space-y-2.5 bg-[var(--kairo-surface)] text-xs">
          {/* Official Spotify Attribution Header */}
          <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--kairo-muted)] border-b border-[var(--kairo-border-subtle)] pb-1.5">
            <a
              href={playback?.trackUrl || SPOTIFY_OPEN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[var(--kairo-fg)] hover:underline"
            >
              <SpotifyMark />
              <span>Powered by Spotify</span>
              <ExternalLink className="w-2.5 h-2.5 opacity-75" />
            </a>
            {isPolicyConfirmed && isConnected && (
              <button
                type="button"
                onClick={disconnect}
                className="inline-flex items-center gap-1 text-[10px] text-[var(--kairo-danger)] hover:underline cursor-pointer"
                title="Disconnect Spotify session"
              >
                <LogOut className="w-2.5 h-2.5" />
                <span>Disconnect</span>
              </button>
            )}
          </div>

          {/* MODE 1: Policy Compatibility Pending -> Draggable Prototype & External Launcher Only */}
          {!isPolicyConfirmed ? (
            <div className="space-y-2.5">
              <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[2px] p-2 text-[10px] leading-relaxed text-[var(--kairo-fg)] flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--kairo-accent)] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold uppercase">Live Controls Disabled (Prototype)</div>
                  <p className="text-[var(--kairo-muted)] mt-0.5">
                    Pending Spotify Developer Policy confirmation alongside KAIRO YouTube Classroom.
                  </p>
                </div>
              </div>

              {/* Prototype Visual Shell (non-live disabled preview) */}
              <div className="flex items-center gap-2.5">
                <div className="kairo-spotify-artwork">
                  <Disc3 className="w-6 h-6 text-[#C7B8AA]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-xs truncate text-[var(--kairo-fg)]">
                    Spotify Web Controller
                  </div>
                  <div className="text-[11px] text-[var(--kairo-muted)] truncate">
                    External device control standby
                  </div>
                  <div className="text-[10px] text-[var(--kairo-muted)] mt-0.5">0:00 / 0:00</div>
                </div>
              </div>

              <div className="h-1.5 w-full bg-[var(--kairo-bg)] border border-[var(--kairo-border-strong)] rounded-[2px]" />

              <div className="grid grid-cols-3 gap-1.5 opacity-45">
                <button
                  type="button"
                  disabled
                  className="py-1.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[2px] flex items-center justify-center cursor-not-allowed"
                  aria-label="Previous track (disabled in prototype)"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled
                  className="py-1.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px] flex items-center justify-center cursor-not-allowed"
                  aria-label="Play/Pause (disabled in prototype)"
                >
                  <Play className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled
                  className="py-1.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[2px] flex items-center justify-center cursor-not-allowed"
                  aria-label="Next track (disabled in prototype)"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={openSpotifyExternal}
                className="w-full py-1.5 px-2.5 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] font-bold text-xs rounded-[2px] shadow-[2px_2px_0px_var(--kairo-border-strong)] flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-95"
              >
                <span>Open Spotify</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : isClassroomRestricted ? (
            /* Policy separation notice inside Classroom view */
            <div className="space-y-2 text-[11px]">
              <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[2px] p-2.5 text-[var(--kairo-muted)] leading-relaxed">
                Spotify live polling and controls pause while Classroom lectures are active to keep media streams strictly separated.
              </div>
              <button
                type="button"
                onClick={openSpotifyExternal}
                className="w-full py-1.5 px-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] font-semibold rounded-[2px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Open Spotify</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          ) : !isConnected ? (
            /* MODE 2: Policy confirmed, awaiting OAuth PKCE authorization */
            <div className="space-y-2.5">
              <p className="text-[11px] text-[var(--kairo-muted)] leading-relaxed">
                Connect Spotify (PKCE) to control playback on your active Spotify app or device.
              </p>
              {error && (
                <div className="p-2 border border-[var(--kairo-danger)] bg-[var(--kairo-elevated)] text-[var(--kairo-danger)] text-[10px] rounded-[2px]">
                  {error.message}
                </div>
              )}
              <button
                type="button"
                onClick={connect}
                disabled={!isConfigured}
                className="w-full py-1.5 px-2.5 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] font-bold text-xs rounded-[2px] shadow-[2px_2px_0px_var(--kairo-border-strong)] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <SpotifyMark />
                <span>{isConfigured ? 'Connect Spotify' : 'Missing Client ID'}</span>
              </button>
              <button
                type="button"
                onClick={openSpotifyExternal}
                className="w-full py-1 px-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[11px] rounded-[2px] flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Open Spotify</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          ) : (
            /* MODE 3: Live Connected Spotify Playback Controller */
            <div className="space-y-2.5">
              {error && (
                <div className="p-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[2px] text-[10px] space-y-1.5">
                  <div className="font-semibold text-[var(--kairo-fg)]">{error.message}</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={openSpotifyExternal}
                      className="underline font-bold text-[var(--kairo-primary)] cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>Open Spotify</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={refreshPlayback}
                      className="underline text-[var(--kairo-muted)] hover:text-[var(--kairo-fg)] cursor-pointer inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Artwork + Track Metadata */}
              <div className="flex items-center gap-2.5">
                <div className="kairo-spotify-artwork">
                  {playback?.albumArtUrl ? (
                    <img
                      src={playback.albumArtUrl}
                      alt={playback.albumName || playback.trackName || 'Album artwork'}
                    />
                  ) : (
                    <Disc3 className="w-6 h-6 text-[#C7B8AA]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-xs truncate text-[var(--kairo-fg)]">
                    {playback?.trackName || 'No active track'}
                  </div>
                  <div className="text-[11px] text-[var(--kairo-muted)] truncate">
                    {playback?.artistName || 'Open Spotify and start playing a song.'}
                  </div>
                  <div className="text-[10px] text-[var(--kairo-muted)] mt-0.5 flex items-center justify-between gap-2">
                    <span>
                      {formatMs(displayProgressMs)} / {formatMs(durationMs)}
                    </span>
                    <button
                      type="button"
                      onClick={refreshPlayback}
                      className="hover:text-[var(--kairo-fg)] cursor-pointer"
                      title="Sync playback state"
                      aria-label="Sync playback state"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Progress Bar (seekable when device allows) */}
              <div
                role="slider"
                tabIndex={0}
                aria-label="Playback progress"
                aria-valuemin={0}
                aria-valuemax={durationMs}
                aria-valuenow={displayProgressMs}
                onClick={handleProgressClick}
                className={`h-2 w-full bg-[var(--kairo-bg)] border border-[var(--kairo-border-strong)] rounded-[2px] overflow-hidden ${
                  playback?.active && !playback?.disallows?.seeking ? 'cursor-pointer' : ''
                }`}
              >
                <div
                  className="h-full bg-[var(--kairo-primary)] transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {/* Transport Controls */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={prevTrack}
                  disabled={
                    isCommandPending || !playback?.active || playback?.disallows?.skipping_prev
                  }
                  className="py-1.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-bg)] rounded-[2px] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label="Previous track"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  disabled={
                    isCommandPending ||
                    !playback?.active ||
                    (playback?.isPlaying
                      ? playback?.disallows?.pausing
                      : playback?.disallows?.resuming)
                  }
                  className="py-1.5 border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] rounded-[2px] shadow-[1px_1px_0px_var(--kairo-border-strong)] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-95"
                  aria-label={playback?.isPlaying ? 'Pause' : 'Play'}
                >
                  {playback?.isPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={nextTrack}
                  disabled={
                    isCommandPending || !playback?.active || playback?.disallows?.skipping_next
                  }
                  className="py-1.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-bg)] rounded-[2px] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label="Next track"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Volume Slider (where supported by active device) */}
              {playback?.device?.supportsVolume && (
                <div className="flex items-center gap-2 pt-0.5">
                  <Volume2 className="w-3.5 h-3.5 text-[var(--kairo-muted)] shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={activeVolume}
                    onChange={handleVolumeChange}
                    disabled={isCommandPending || !playback?.active}
                    aria-label="Spotify volume"
                    className="kairo-spotify-range"
                  />
                  <span className="text-[10px] w-7 text-right text-[var(--kairo-muted)]">
                    {activeVolume}%
                  </span>
                </div>
              )}

              {/* Active Device & External Open Spotify Link */}
              <div className="pt-1 border-t border-[var(--kairo-border-subtle)] flex items-center justify-between gap-2 text-[10px] text-[var(--kairo-muted)]">
                <span className="truncate">
                  Device: <strong className="text-[var(--kairo-fg)]">{playback?.device?.name || 'None'}</strong>
                </span>
                <a
                  href={playback?.trackUrl || SPOTIFY_OPEN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[var(--kairo-primary)] hover:underline shrink-0 inline-flex items-center gap-0.5"
                >
                  <span>Open Spotify</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
