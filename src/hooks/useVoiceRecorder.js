import { useState, useRef, useEffect, useCallback } from 'react';

export const MAX_VOICE_DURATION_SEC = 20;

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

export function pickSupportedAudioMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return '';
  }
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const mt of PREFERRED_MIME_TYPES) {
    if (window.MediaRecorder.isTypeSupported(mt)) {
      return mt;
    }
  }
  return '';
}

export function formatVoiceErrorMessage(err) {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission|denied/i.test(msg)
  ) {
    return 'Microphone permission denied. Allow microphone access in your browser site settings and retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone input device found. Connect a microphone or check system audio settings.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone is busy in another application. Close other audio captures and try again.';
  }
  if (name === 'SecurityError') {
    return 'Microphone recording requires a secure HTTPS or localhost origin.';
  }
  return msg || 'Unable to start microphone recording.';
}

/**
 * Lightweight push-to-talk MediaRecorder hook (max 20s, live audio level bar,
 * zero background listening, strict track/objectURL cleanup on stop/cancel/unmount).
 */
export function useVoiceRecorder({
  maxDurationSec = MAX_VOICE_DURATION_SEC,
  onRecordingComplete = null,
  onActivityChange = null,
} = {}) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [recordedMimeType, setRecordedMimeType] = useState('');
  const [micError, setMicError] = useState('');

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const rafRef = useRef(null);
  const audioCtxRef = useRef(null);
  const previewUrlRef = useRef('');
  const cancelledRef = useRef(false);

  const releaseTracksAndMeters = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((t) => t.stop());
      } catch {}
      streamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const clearAudioPreview = useCallback(() => {
    if (previewUrlRef.current) {
      try {
        URL.revokeObjectURL(previewUrlRef.current);
      } catch {}
      previewUrlRef.current = '';
    }
    setPreviewUrl('');
    setRecordedBlob(null);
    setRecordedMimeType('');
    setElapsedSec(0);
  }, []);

  // Strict cleanup on unmount: stop all microphone tracks and revoke temporary object URLs
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      releaseTracksAndMeters();
      if (previewUrlRef.current) {
        try {
          URL.revokeObjectURL(previewUrlRef.current);
        } catch {}
        previewUrlRef.current = '';
      }
    };
  }, [releaseTracksAndMeters]);

  const stopRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {}
    } else {
      releaseTracksAndMeters();
      setIsRecording(false);
    }
  }, [releaseTracksAndMeters]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    stopRecording();
    clearAudioPreview();
    setIsRecording(false);
    onActivityChange?.('idle');
  }, [stopRecording, clearAudioPreview, onActivityChange]);

  const startRecording = useCallback(async () => {
    setMicError('');
    if (isRecording) return false;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof window?.MediaRecorder === 'undefined'
    ) {
      const msg = 'Audio recording is unavailable in this browser. Type your question or switch to Chrome, Edge, or Safari.';
      setMicError(msg);
      onActivityChange?.('error');
      return false;
    }

    clearAudioPreview();
    cancelledRef.current = false;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (permErr) {
      setMicError(formatVoiceErrorMessage(permErr));
      onActivityChange?.('error');
      return false;
    }

    streamRef.current = stream;
    chunksRef.current = [];

    const selectedMime = pickSupportedAudioMimeType();
    let recorder;
    try {
      recorder = selectedMime
        ? new window.MediaRecorder(stream, { mimeType: selectedMime })
        : new window.MediaRecorder(stream);
    } catch (recErr) {
      releaseTracksAndMeters();
      setMicError(formatVoiceErrorMessage(recErr));
      onActivityChange?.('error');
      return false;
    }

    mediaRecorderRef.current = recorder;

    // Live audio level meter (Web Audio AnalyserNode runs strictly in-browser)
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        src.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);

        const sampleMeter = () => {
          if (cancelledRef.current || !streamRef.current) return;
          analyser.getByteFrequencyData(dataArr);
          let sum = 0;
          for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
          const avg = sum / Math.max(1, dataArr.length);
          const pct = Math.min(100, Math.round((avg / 140) * 100));
          setAudioLevel(pct);
          onActivityChange?.(pct > 14 ? 'listening' : 'recording');
          rafRef.current = requestAnimationFrame(sampleMeter);
        };
        rafRef.current = requestAnimationFrame(sampleMeter);
      }
    } catch {
      onActivityChange?.('recording');
    }

    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) {
        chunksRef.current.push(evt.data);
      }
    };

    recorder.onstop = () => {
      const actualMime = recorder.mimeType || selectedMime || 'audio/webm';
      const chunks = chunksRef.current;
      chunksRef.current = [];
      releaseTracksAndMeters();
      setIsRecording(false);

      if (cancelledRef.current || chunks.length === 0) {
        return;
      }

      const blob = new Blob(chunks, { type: actualMime });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setRecordedBlob(blob);
      setRecordedMimeType(actualMime);
      onRecordingComplete?.({ blob, mimeType: actualMime });
    };

    recorder.onerror = () => {
      releaseTracksAndMeters();
      setIsRecording(false);
      setMicError('Recording interrupted due to an audio capture error.');
      onActivityChange?.('error');
    };

    recorder.start(250);
    setIsRecording(true);
    setElapsedSec(0);
    onActivityChange?.('recording');

    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      const sec = Math.min(maxDurationSec, Math.floor((Date.now() - startedAt) / 1000));
      setElapsedSec(sec);
      if (Date.now() - startedAt >= maxDurationSec * 1000) {
        // Auto-stop at 20s hard limit
        stopRecording();
      }
    }, 250);

    return true;
  }, [
    isRecording,
    clearAudioPreview,
    releaseTracksAndMeters,
    maxDurationSec,
    onRecordingComplete,
    onActivityChange,
    stopRecording,
  ]);

  return {
    isRecording,
    elapsedSec,
    maxDurationSec,
    audioLevel,
    previewUrl,
    recordedBlob,
    recordedMimeType,
    micError,
    setMicError,
    startRecording,
    stopRecording,
    cancelRecording,
    clearAudioPreview,
  };
}
