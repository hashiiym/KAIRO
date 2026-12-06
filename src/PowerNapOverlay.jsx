import React, { useState, useEffect, useRef } from 'react';
import { sound } from './utils/audio';
import RetroWindow from './components/RetroWindow';
import RetroButton from './components/ui/RetroButton';

function createAlarmEngine() {
  let audioCtx = null;
  let intervalId = null;

  function getCtx() {
    if (!audioCtx || audioCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function beep() {
    try {
      const ctx = getCtx();
      const pulses = [0, 0.18];
      pulses.forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(880, ctx.currentTime + offset);
        gain.gain.setValueAtTime(0.6, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.16);
      });
    } catch {}
  }

  return {
    start() {
      beep();
      intervalId = setInterval(beep, 700);
    },
    stop() {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    },
  };
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function PowerNapOverlay({ isOpen, onClose, onStatusChange }) {
  const [napMinutes, setNapMinutes] = useState(10);
  const [timeLeft, setTimeLeft] = useState(10 * 60);
  const [isActive, setIsActive] = useState(false);
  const [isRinging, setIsRinging] = useState(false);
  const [flashOn, setFlashOn] = useState(false);

  useEffect(() => {
    onStatusChange?.({
      isActive,
      isRinging,
      timeStr: formatTime(timeLeft),
    });
  }, [isActive, isRinging, timeLeft, onStatusChange]);

  const intervalRef = useRef(null);
  const flashRef = useRef(null);
  const alarmRef = useRef(null);

  function getAlarm() {
    if (!alarmRef.current) alarmRef.current = createAlarmEngine();
    return alarmRef.current;
  }

  useEffect(() => {
    return () => {
      clearInterval(intervalRef.current);
      clearInterval(flashRef.current);
      getAlarm().stop();
    };
  }, []);

  useEffect(() => {
    if (!isOpen && !isActive && !isRinging) {
      handleStop();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isActive) return;

    intervalRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(intervalRef.current);
          triggerAlarm();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(intervalRef.current);
  }, [isActive]);

  useEffect(() => {
    if (!isRinging) {
      clearInterval(flashRef.current);
      setFlashOn(false);
      return;
    }
    flashRef.current = setInterval(() => setFlashOn((f) => !f), 320);
    return () => clearInterval(flashRef.current);
  }, [isRinging]);

  function handleStart() {
    sound.playClick();
    const secs = Math.max(1, Math.min(180, napMinutes)) * 60;
    setTimeLeft(secs);
    setIsActive(true);
    setIsRinging(false);
  }

  function handleCancel() {
    sound.playClick();
    setIsActive(false);
    setIsRinging(false);
    clearInterval(intervalRef.current);
    getAlarm().stop();
    setTimeLeft(napMinutes * 60);
  }

  function handleStop() {
    setIsActive(false);
    setIsRinging(false);
    clearInterval(intervalRef.current);
    clearInterval(flashRef.current);
    getAlarm().stop();
    setTimeLeft(napMinutes * 60);
  }

  function handleDismiss() {
    sound.playClick();
    handleStop();
    onClose?.();
  }

  function triggerAlarm() {
    setIsActive(false);
    setIsRinging(true);
    getAlarm().start();
  }

  function handleNapMinutesChange(e) {
    const val = Math.max(1, Math.min(180, Number(e.target.value) || 1));
    setNapMinutes(val);
    setTimeLeft(val * 60);
  }

  if (!isOpen && !isRinging) return null;

  if (isRinging) {
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        className={`fixed inset-0 z-[70] flex flex-col items-center justify-center font-mono select-none p-4 ${
          flashOn ? 'bg-[#F3701E] text-[#1B1B1B]' : 'bg-[#1B1B1B] text-[#F7F0E8]'
        }`}
      >
        <div
          className={`border-2 p-8 sm:p-10 text-center rounded-[3px] shadow-[6px_6px_0px_#000] max-w-md w-full ${
            flashOn ? 'border-[#1B1B1B] bg-[#F7F0E8] text-[#1B1B1B]' : 'border-[#F3701E] bg-[#282828] text-[#F7F0E8]'
          }`}
        >
          <div className="font-pixel text-xl sm:text-2xl tracking-wider mb-3 uppercase">
            WAKE UP
          </div>
          <div className="font-mono text-6xl sm:text-8xl font-bold tracking-widest mb-4">
            00:00
          </div>
          <div className="text-xs font-mono mb-6 uppercase tracking-wider opacity-85">
            KAIRO Power Nap Complete — Alarm Active
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="w-full py-3.5 px-6 border-2 border-[#1B1B1B] bg-[#F3701E] text-[#1B1B1B] font-pixel text-sm uppercase cursor-pointer shadow-[3px_3px_0px_#1B1B1B] hover:brightness-95"
          >
            [ WAKE UP / STOP ALARM ]
          </button>
        </div>
      </div>
    );
  }

  if (isActive) {
    const pct = (timeLeft / (napMinutes * 60)) * 100;
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-[70] bg-[#1B1B1B] text-[#F7F0E8] flex flex-col items-center justify-center font-mono select-none p-4"
      >
        <div className="border-2 border-[#4B607F] bg-[#282828] rounded-[3px] p-8 sm:p-10 text-center shadow-[6px_6px_0px_#000] max-w-lg w-full">
          <div className="font-pixel text-xs tracking-widest uppercase text-[#9BB1D0] mb-4">
            KAIRO POWER NAP ACTIVE
          </div>

          <div className="font-mono text-7xl sm:text-8xl font-bold tracking-widest leading-none mb-6 text-[#F7F0E8]">
            {formatTime(timeLeft)}
          </div>

          <div className="w-full border border-[#4B607F] h-2.5 bg-[#1B1B1B] rounded-[2px] overflow-hidden mb-4">
            <div
              className="h-full bg-[#F3701E] transition-all duration-1000"
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="text-xs text-[#C7B8AA] mb-6">
            Alarm sounds automatically when countdown reaches 00:00 ({napMinutes} min nap)
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onClose?.();
              }}
              className="px-4 py-2 border border-[#9BB1D0] bg-[#1B1B1B] text-[#F7F0E8] hover:border-white font-mono text-xs rounded-[3px] cursor-pointer"
            >
              Minimize
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="px-5 py-2 border border-[#F7F0E8] bg-[#1B1B1B] text-[#F7F0E8] hover:bg-[#F7F0E8] hover:text-[#1B1B1B] font-mono font-bold text-xs rounded-[3px] cursor-pointer"
            >
              Cancel Nap
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-3 font-mono select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full h-[100dvh] md:h-auto md:max-w-sm flex flex-col">
        <RetroWindow
          title="POWER NAP TIMER"
          subtitle="ALARM"
          icon="💤"
          onClose={onClose}
          className="flex-1 md:flex-none rounded-none md:rounded-[var(--kairo-radius)] border-0 md:border-2"
        >
          <div className="space-y-4">
            <p className="text-xs text-[var(--kairo-muted)]">
              Set a distraction-free nap countdown. A looping alert sounds when time expires.
            </p>

            {/* Focal Preview Clock */}
            <div className="border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] rounded-[var(--kairo-radius)] text-center py-4 font-mono text-5xl font-bold tracking-widest">
              {formatTime(napMinutes * 60)}
            </div>

            {/* Duration Input */}
            <div className="flex items-center justify-between gap-2">
              <RetroButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  const v = Math.max(1, napMinutes - 5);
                  setNapMinutes(v);
                  setTimeLeft(v * 60);
                }}
              >
                -5m
              </RetroButton>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="180"
                  value={napMinutes}
                  onChange={handleNapMinutesChange}
                  aria-label="Nap duration in minutes"
                  className="min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] text-center font-mono text-lg font-bold w-20 py-1 outline-none"
                />
                <span className="text-xs text-[var(--kairo-muted)]">min</span>
              </div>

              <RetroButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  const v = Math.min(180, napMinutes + 5);
                  setNapMinutes(v);
                  setTimeLeft(v * 60);
                }}
              >
                +5m
              </RetroButton>
            </div>

            {/* Presets */}
            <div className="flex flex-wrap gap-1.5">
              {[5, 10, 15, 20, 30, 45].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setNapMinutes(m);
                    setTimeLeft(m * 60);
                  }}
                  className={`min-h-[40px] md:min-h-0 border px-2.5 py-1 text-xs font-semibold rounded-[var(--kairo-radius)] cursor-pointer ${
                    napMinutes === m
                      ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                      : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)]'
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>

            <RetroButton variant="accent" size="lg" onClick={handleStart} className="w-full">
              Start Power Nap
            </RetroButton>
          </div>
        </RetroWindow>
      </div>
    </div>
  );
}
