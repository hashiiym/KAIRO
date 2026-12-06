import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw, Volume2, Radio, Move } from 'lucide-react';
import { sound } from './utils/audio';

const MODES = {
  focus: { label: 'FOCUS', time: 25 * 60 },
  shortBreak: { label: 'SHORT BREAK', time: 5 * 60 },
  longBreak: { label: 'LONG BREAK', time: 15 * 60 },
};

export default function RetroPomodoro({ isOpen, onClose, onTimerTick }) {
  const [mode, setMode] = useState('focus');
  const [timeLeft, setTimeLeft] = useState(MODES.focus.time);
  const [isRunning, setIsRunning] = useState(false);
  const [cycle, setCycle] = useState(1);

  const [position, setPosition] = useState(() => {
    if (typeof window !== 'undefined') {
      return {
        x: Math.max(16, Math.min(window.innerWidth - 336, window.innerWidth - 360)),
        y: 64,
      };
    }
    return { x: 200, y: 64 };
  });

  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

  const [ambientSound, setAmbientSound] = useState('none');
  const [ambientVolume, setAmbientVolume] = useState(0.3);

  const audioCtxRef = useRef(null);
  const noiseSourceRef = useRef(null);
  const gainNodeRef = useRef(null);
  const filterNodeRef = useRef(null);

  const [prevSecs, setPrevSecs] = useState('');
  const [prevMins, setPrevMins] = useState('');
  const [flipSec, setFlipSec] = useState(false);
  const [flipMin, setFlipMin] = useState(false);

  const minutes = String(Math.floor(timeLeft / 60)).padStart(2, '0');
  const seconds = String(timeLeft % 60).padStart(2, '0');
  const timeDisplay = `${minutes}:${seconds}`;

  useEffect(() => {
    onTimerTick?.(timeDisplay, isRunning);
  }, [timeDisplay, isRunning, onTimerTick]);

  useEffect(() => {
    let timer = null;
    if (isRunning && timeLeft > 0) {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            handleTimerComplete();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [isRunning, timeLeft, mode]);

  useEffect(() => {
    if (seconds !== prevSecs) {
      setFlipSec(true);
      const t = setTimeout(() => setFlipSec(false), 250);
      setPrevSecs(seconds);
      return () => clearTimeout(t);
    }
  }, [seconds, prevSecs]);

  useEffect(() => {
    if (minutes !== prevMins) {
      setFlipMin(true);
      const t = setTimeout(() => setFlipMin(false), 250);
      setPrevMins(minutes);
      return () => clearTimeout(t);
    }
  }, [minutes, prevMins]);

  const handleTimerComplete = () => {
    setIsRunning(false);
    sound.playAlarm();

    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`[KAIRO FOCUS] ${MODES[mode].label} COMPLETED`, {
          body:
            mode === 'focus'
              ? 'Great focus session! Time for a short break.'
              : 'Break ended! Ready to focus again?',
        });
      } catch {}
    }

    if (mode === 'focus') {
      if (cycle % 4 === 0) {
        setMode('longBreak');
        setTimeLeft(MODES.longBreak.time);
      } else {
        setMode('shortBreak');
        setTimeLeft(MODES.shortBreak.time);
      }
    } else {
      setMode('focus');
      setTimeLeft(MODES.focus.time);
      setCycle((c) => c + 1);
    }
  };

  const handleModeChange = (newMode) => {
    sound.playClick();
    setMode(newMode);
    setIsRunning(false);
    setTimeLeft(MODES[newMode].time);
  };

  const handleTogglePlay = () => {
    sound.playClick();
    if (!isRunning && timeLeft === 0) {
      setTimeLeft(MODES[mode].time);
    }
    setIsRunning(!isRunning);
  };

  const handleReset = () => {
    sound.playClick();
    setIsRunning(false);
    setTimeLeft(MODES[mode].time);
  };

  const handleMouseDown = (e) => {
    if (e.target.closest('button')) return;
    isDraggingRef.current = true;
    dragOffsetRef.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };

    const handleMouseMove = (moveEvent) => {
      if (!isDraggingRef.current) return;
      const newX = Math.max(8, Math.min(window.innerWidth - 328, moveEvent.clientX - dragOffsetRef.current.x));
      const newY = Math.max(12, Math.min(window.innerHeight - 120, moveEvent.clientY - dragOffsetRef.current.y));
      setPosition({ x: newX, y: newY });
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleTouchStart = (e) => {
    if (e.target.closest('button')) return;
    const touch = e.touches[0];
    isDraggingRef.current = true;
    dragOffsetRef.current = {
      x: touch.clientX - position.x,
      y: touch.clientY - position.y,
    };

    const handleTouchMove = (moveEvent) => {
      if (!isDraggingRef.current) return;
      if (moveEvent.cancelable) moveEvent.preventDefault();
      const t = moveEvent.touches[0];
      const newX = Math.max(8, Math.min(window.innerWidth - 328, t.clientX - dragOffsetRef.current.x));
      const newY = Math.max(12, Math.min(window.innerHeight - 120, t.clientY - dragOffsetRef.current.y));
      setPosition({ x: newX, y: newY });
    };

    const handleTouchEnd = () => {
      isDraggingRef.current = false;
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };

    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleTouchEnd);
  };

  useEffect(() => {
    const initAudio = () => {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume();
      }
    };

    const stopAmbientNoise = () => {
      if (noiseSourceRef.current) {
        try {
          noiseSourceRef.current.stop();
          noiseSourceRef.current.disconnect();
        } catch {}
        noiseSourceRef.current = null;
      }
    };

    if (ambientSound === 'none') {
      stopAmbientNoise();
      return;
    }

    try {
      initAudio();
      const ctx = audioCtxRef.current;
      if (!ctx) return;

      stopAmbientNoise();

      const bufferSize = ctx.sampleRate * 5;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = buffer.getChannelData(0);

      if (ambientSound === 'white') {
        for (let i = 0; i < bufferSize; i++) output[i] = Math.random() * 2 - 1;
      } else if (ambientSound === 'rain') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
          b6 = white * 0.115926;
          output[i] = pink * 0.11;
        }
      }

      const whiteNoiseSource = ctx.createBufferSource();
      whiteNoiseSource.buffer = buffer;
      whiteNoiseSource.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(ambientSound === 'rain' ? 950 : 8000, ctx.currentTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(ambientVolume, ctx.currentTime);

      whiteNoiseSource.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      whiteNoiseSource.start(0);

      noiseSourceRef.current = whiteNoiseSource;
      filterNodeRef.current = filter;
      gainNodeRef.current = gain;
    } catch (err) {
      console.warn('Ambient noise error:', err);
    }

    return () => {
      stopAmbientNoise();
    };
  }, [ambientSound]);

  useEffect(() => {
    if (gainNodeRef.current && audioCtxRef.current) {
      gainNodeRef.current.gain.setValueAtTime(ambientVolume, audioCtxRef.current.currentTime);
    }
  }, [ambientVolume]);

  if (!isOpen) return null;

  return (
    <aside
      aria-label="KAIRO Focus Pomodoro Clock"
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      className="fixed z-50 select-none"
    >
      <div className="retro-box w-72 sm:w-80 overflow-hidden">
        {/* Draggable Titlebar */}
        <div
          onMouseDown={handleMouseDown}
          onTouchStart={handleTouchStart}
          className="retro-titlebar-stripes border-b-2 border-[var(--kairo-border-strong)] px-2.5 py-2 flex items-center justify-between cursor-grab active:cursor-grabbing"
          title="Drag to move focus timer"
        >
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              onClose?.();
            }}
            className="w-5 h-5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center font-pixel text-[10px] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] cursor-pointer"
            title="Hide Focus timer (keeps running in header)"
            aria-label="Close Pomodoro popup"
          >
            ■
          </button>

          <div className="bg-[var(--kairo-elevated)] px-2.5 py-0.5 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center gap-1.5">
            <span className="text-[11px]" aria-hidden="true">🍅</span>
            <span className="font-pixel text-[10px] font-bold tracking-wider text-[var(--kairo-fg)]">
              KAIRO FOCUS
            </span>
            <Move className="w-2.5 h-2.5 text-[var(--kairo-muted)]" />
          </div>

          <span
            className={`w-2.5 h-2.5 rounded-full border border-[var(--kairo-border-strong)] ${
              isRunning ? 'bg-[var(--kairo-accent)] animate-pulse' : 'bg-[var(--kairo-elevated)]'
            }`}
          />
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 font-mono text-xs bg-[var(--kairo-surface)] text-[var(--kairo-fg)]">
          {/* Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 border border-[var(--kairo-border-subtle)] p-1 bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)]">
            {Object.keys(MODES).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleModeChange(k)}
                className={`py-1 text-[10px] font-semibold rounded-[2px] cursor-pointer transition-colors duration-150 ${
                  mode === k
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                    : 'text-[var(--kairo-fg)] hover:bg-[var(--kairo-bg)]'
                }`}
              >
                {k === 'focus' ? 'FOCUS' : k === 'shortBreak' ? 'SHORT' : 'LONG'}
              </button>
            ))}
          </div>

          {/* Focal Clock Display */}
          <div className="p-4 bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] border-2 border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] flex items-center justify-center gap-3 shadow-[var(--kairo-shadow-sm)]">
            <div className="text-center">
              <div
                className={`font-mono text-4xl sm:text-5xl font-bold tracking-widest transition-transform duration-150 ${
                  flipMin ? 'scale-y-95' : 'scale-y-100'
                }`}
              >
                {minutes}
              </div>
              <div className="text-[9px] text-[#A39A90] mt-0.5">MIN</div>
            </div>

            <div className="font-mono text-3xl font-bold pb-3 text-[var(--kairo-accent)]">
              <span className={isRunning ? 'animate-pulse' : ''}>:</span>
            </div>

            <div className="text-center">
              <div
                className={`font-mono text-4xl sm:text-5xl font-bold tracking-widest transition-transform duration-150 ${
                  flipSec ? 'scale-y-95' : 'scale-y-100'
                }`}
              >
                {seconds}
              </div>
              <div className="text-[9px] text-[#A39A90] mt-0.5">SEC</div>
            </div>
          </div>

          {/* Cycle Indicators */}
          <div className="flex items-center justify-between text-[11px] px-0.5">
            <span className="text-[var(--kairo-muted)] font-semibold">Cycle #{cycle}</span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4].map((step) => {
                const currentStepInSet = ((cycle - 1) % 4) + 1;
                const isDone = step < currentStepInSet;
                const isCurrent = step === currentStepInSet;
                return (
                  <div
                    key={step}
                    className={`w-4 h-4 border rounded-[2px] flex items-center justify-center text-[9px] font-bold ${
                      isDone
                        ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                        : isCurrent && isRunning
                          ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border-[var(--kairo-border-strong)] animate-pulse'
                          : 'bg-[var(--kairo-elevated)] border-[var(--kairo-border-subtle)] text-[var(--kairo-muted)]'
                    }`}
                  >
                    {step}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`h-9 text-xs font-bold flex items-center justify-center gap-1.5 rounded-[var(--kairo-radius)] cursor-pointer ${
                isRunning ? 'retro-btn' : 'retro-btn-accent'
              }`}
            >
              {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isRunning ? 'Pause' : 'Start'}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="h-9 text-xs font-semibold flex items-center justify-center gap-1.5 retro-btn"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          {/* Ambient Sound Generator */}
          <div className="border border-[var(--kairo-border-subtle)] p-2.5 bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] space-y-2">
            <div className="flex items-center justify-between text-[10px] font-semibold">
              <span className="flex items-center gap-1.5 text-[var(--kairo-fg)]">
                <Radio className="w-3 h-3 text-[var(--kairo-primary)]" />
                <span>Ambient Sound</span>
              </span>
              <span className="uppercase text-[var(--kairo-muted)]">{ambientSound}</span>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {[
                { id: 'none', label: 'Off' },
                { id: 'white', label: 'White' },
                { id: 'rain', label: 'Rain' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setAmbientSound(s.id);
                  }}
                  className={`py-1 text-[10px] font-semibold border rounded-[2px] cursor-pointer ${
                    ambientSound === s.id
                      ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                      : 'bg-[var(--kairo-surface)] border-[var(--kairo-border-subtle)] text-[var(--kairo-fg)]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {ambientSound !== 'none' && (
              <div className="flex items-center gap-2 pt-0.5 text-[10px]">
                <Volume2 className="w-3.5 h-3.5 shrink-0 text-[var(--kairo-muted)]" />
                <input
                  type="range"
                  min="0.05"
                  max="0.8"
                  step="0.05"
                  value={ambientVolume}
                  onChange={(e) => setAmbientVolume(parseFloat(e.target.value))}
                  aria-label="Ambient noise volume"
                  className="w-full accent-[var(--kairo-primary)] cursor-pointer"
                />
                <span className="w-8 text-right text-[var(--kairo-muted)]">
                  {Math.round(ambientVolume * 100)}%
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
