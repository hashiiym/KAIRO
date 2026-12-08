import { useState, useEffect, useCallback, useRef } from 'react';
import {
  disconnectSpotify,
  ensureSpotifySessionOwner,
  getSpotifyDevices,
  getSpotifyPlaybackState,
  handleSpotifyCallbackInUrl,
  isSpotifyConfigured,
  isSpotifyPolicyConfirmed,
  nextSpotifyTrack,
  pauseSpotify,
  playSpotify,
  prevSpotifyTrack,
  seekSpotifyPlayback,
  setSpotifyVolume,
  SPOTIFY_OPEN_URL,
  startSpotifyLogin,
} from '../utils/spotify';

const POLL_INTERVAL_MS = 6000;

export function useSpotify({
  isOpen = false,
  isMinimized = false,
  activeDeskTab = 'workspace',
  authUserId = 'anon',
  isAuthReady = true,
  onAuthCallbackSuccess,
} = {}) {
  const ownerId = authUserId || 'anon';
  const isPolicyConfirmed = isSpotifyPolicyConfirmed();
  const isConfigured = isSpotifyConfigured();

  const [session, setSession] = useState(() =>
    isPolicyConfirmed && isAuthReady ? ensureSpotifySessionOwner(ownerId) : null
  );
  const [playback, setPlayback] = useState(null);
  const [devices, setDevices] = useState([]);
  const [displayProgressMs, setDisplayProgressMs] = useState(0);
  const [isPolling, setIsPolling] = useState(false);
  const [pendingCommand, setPendingCommand] = useState(null);
  const [error, setError] = useState(null);
  const [rateLimitUntil, setRateLimitUntil] = useState(0);
  const [isDocumentHidden, setIsDocumentHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false
  );

  const commandLockRef = useRef(false);
  const mountedRef = useRef(true);
  const callbackHandledRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Track visibility to pause/reduce polling when tab is hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setIsDocumentHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Isolate Spotify session when KAIRO user logs out or switches accounts
  useEffect(() => {
    if (!isAuthReady) return;
    if (!isPolicyConfirmed) {
      setSession(null);
      setPlayback(null);
      setDevices([]);
      return;
    }
    const valid = ensureSpotifySessionOwner(ownerId);
    setSession(valid);
    if (!valid) {
      setPlayback(null);
      setDevices([]);
    }
  }, [isAuthReady, ownerId, isPolicyConfirmed]);

  // Handle OAuth 2.0 PKCE callback only after Supabase auth initialization resolves
  useEffect(() => {
    if (!isAuthReady || callbackHandledRef.current) return;
    let active = true;
    handleSpotifyCallbackInUrl(ownerId).then((res) => {
      if (res?.handled) {
        callbackHandledRef.current = true;
      }
      if (!active || !mountedRef.current || !res?.handled) return;
      if (res.error) {
        setError({ code: 'AUTH_ERROR', message: res.error });
      } else if (res.session) {
        setSession(res.session);
        setError(null);
        onAuthCallbackSuccess?.();
      }
    });
    return () => {
      active = false;
    };
  }, [isAuthReady, ownerId]);

  const handleApiError = useCallback(
    (err) => {
      if (!mountedRef.current) return;
      if (err?.code === 'RATE_LIMITED') {
        const waitMs = Math.max(2000, (err.retryAfterSec || 5) * 1000);
        setRateLimitUntil(Date.now() + waitMs);
      }
      if (err?.code === 'REFRESH_FAILED' || err?.code === 'UNAUTHENTICATED') {
        setSession(null);
        setPlayback(null);
      }
      if (err?.code === 'NO_ACTIVE_DEVICE') {
        setPlayback((prev) => ({
          ...(prev || {}),
          active: false,
          noActiveDevice: true,
          isPlaying: false,
        }));
      }
      setError({
        code: err?.code || 'SPOTIFY_ERROR',
        message: err?.message || 'Spotify request failed.',
      });
    },
    []
  );

  const refreshPlayback = useCallback(async () => {
    if (!isPolicyConfirmed || !session) return null;
    if (Date.now() < rateLimitUntil) return null;

    setIsPolling(true);
    try {
      const [state, deviceList] = await Promise.all([
        getSpotifyPlaybackState(ownerId),
        getSpotifyDevices(ownerId).catch(() => []),
      ]);
      if (!mountedRef.current) return null;

      setPlayback(state);
      setDisplayProgressMs(state.progressMs || 0);
      if (Array.isArray(deviceList)) setDevices(deviceList);

      if (state.noActiveDevice) {
        setError({
          code: 'NO_ACTIVE_DEVICE',
          message: 'Open Spotify and start playing a song.',
        });
      } else {
        setError(null);
      }
      return state;
    } catch (err) {
      handleApiError(err);
      return null;
    } finally {
      if (mountedRef.current) setIsPolling(false);
    }
  }, [isPolicyConfirmed, session, ownerId, rateLimitUntil, handleApiError]);

  // Poll Spotify every 6s when live, connected, open, not minimized, tab visible, and not inside Classroom
  useEffect(() => {
    const canPoll =
      isPolicyConfirmed &&
      Boolean(session) &&
      isOpen &&
      !isMinimized &&
      !isDocumentHidden &&
      activeDeskTab !== 'classroom';

    if (!canPoll) return;

    refreshPlayback();
    const id = setInterval(() => {
      if (Date.now() >= rateLimitUntil) {
        refreshPlayback();
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(id);
  }, [
    isPolicyConfirmed,
    session,
    isOpen,
    isMinimized,
    isDocumentHidden,
    activeDeskTab,
    rateLimitUntil,
    refreshPlayback,
  ]);

  // Locally animate progress bar between polls ONLY while real playback is active
  useEffect(() => {
    if (!isPolicyConfirmed || !playback?.isPlaying || !playback?.durationMs) return;
    const id = setInterval(() => {
      setDisplayProgressMs((curr) => Math.min(playback.durationMs, curr + 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [isPolicyConfirmed, playback?.isPlaying, playback?.durationMs]);

  const runPlaybackCommand = useCallback(
    async (name, fn) => {
      if (!isPolicyConfirmed) {
        setError({
          code: 'POLICY_LOCKED',
          message: 'Live playback controls are disabled until Spotify policy compatibility is confirmed.',
        });
        return false;
      }
      if (!session || commandLockRef.current) return false;
      if (Date.now() < rateLimitUntil) return false;

      commandLockRef.current = true;
      setPendingCommand(name);
      try {
        await fn(playback?.device?.id || undefined);
        if (!mountedRef.current) return true;
        setError(null);
        // Fetch actual updated Spotify state after command completes
        await new Promise((r) => setTimeout(r, 250));
        await refreshPlayback();
        return true;
      } catch (err) {
        handleApiError(err);
        return false;
      } finally {
        commandLockRef.current = false;
        if (mountedRef.current) setPendingCommand(null);
      }
    },
    [isPolicyConfirmed, session, playback?.device?.id, rateLimitUntil, refreshPlayback, handleApiError]
  );

  const connect = useCallback(async () => {
    try {
      setError(null);
      await startSpotifyLogin(ownerId);
    } catch (err) {
      handleApiError(err);
    }
  }, [ownerId, handleApiError]);

  const disconnect = useCallback(() => {
    disconnectSpotify();
    setSession(null);
    setPlayback(null);
    setDevices([]);
    setDisplayProgressMs(0);
    setError(null);
  }, []);

  const togglePlayPause = useCallback(() => {
    if (playback?.isPlaying) {
      return runPlaybackCommand('pause', (devId) => pauseSpotify(ownerId, devId));
    }
    return runPlaybackCommand('play', (devId) => playSpotify(ownerId, devId));
  }, [playback?.isPlaying, ownerId, runPlaybackCommand]);

  const nextTrack = useCallback(
    () => runPlaybackCommand('next', (devId) => nextSpotifyTrack(ownerId, devId)),
    [ownerId, runPlaybackCommand]
  );

  const prevTrack = useCallback(
    () => runPlaybackCommand('previous', (devId) => prevSpotifyTrack(ownerId, devId)),
    [ownerId, runPlaybackCommand]
  );

  const changeVolume = useCallback(
    (pct) => runPlaybackCommand('volume', (devId) => setSpotifyVolume(ownerId, pct, devId)),
    [ownerId, runPlaybackCommand]
  );

  const seekTo = useCallback(
    (ms) => runPlaybackCommand('seek', (devId) => seekSpotifyPlayback(ownerId, ms, devId)),
    [ownerId, runPlaybackCommand]
  );

  const openSpotifyExternal = useCallback(() => {
    const targetUrl = playback?.trackUrl || SPOTIFY_OPEN_URL;
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }, [playback?.trackUrl]);

  return {
    isPolicyConfirmed,
    isConfigured,
    isConnected: Boolean(session),
    isClassroomRestricted: activeDeskTab === 'classroom',
    playback,
    devices,
    displayProgressMs,
    isPolling,
    pendingCommand,
    isCommandPending: Boolean(pendingCommand),
    error,
    rateLimitUntil,
    connect,
    disconnect,
    refreshPlayback,
    togglePlayPause,
    nextTrack,
    prevTrack,
    changeVolume,
    seekTo,
    openSpotifyExternal,
  };
}
