import React, { useState, useEffect, useCallback } from 'react';
import {
  Cpu,
  Plus,
  KeyRound,
  ShieldOff,
  Trash2,
  Copy,
  RefreshCw,
  Upload,
  Check,
  Terminal,
} from 'lucide-react';
import RetroButton from './ui/RetroButton';
import EmptyState from './ui/EmptyState';
import { supabase } from '../utils/storage';
import { sound } from '../utils/audio';

function buildTestMono16kWavBuffer(durationSec = 1.0) {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  // Subtle low-amplitude 440Hz tone so audio signature isn't pure zero
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 2000);
    view.setInt16(44 + i * 2, sample, true);
  }
  return buf;
}

export const IS_ECHO_ENABLED =
  String(import.meta.env?.VITE_ECHO_ENABLED || '').trim().toLowerCase() === 'true';

export default function EchoDevicesPanel({ onNoteIngested }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(IS_ECHO_ENABLED);
  const [error, setError] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [deviceIdent, setDeviceIdent] = useState('');
  const [registering, setRegistering] = useState(false);

  // One-time token modal/banner shown right after register or rotate
  const [revealedToken, setRevealedToken] = useState(null);
  const [copiedToken, setCopiedToken] = useState(false);

  // Developer Test Upload section
  const [showDevTest, setShowDevTest] = useState(false);
  const [testToken, setTestToken] = useState('');
  const [testCaptureId, setTestCaptureId] = useState(() => `dev-cap-${Date.now()}`);
  const [testLanguage, setTestLanguage] = useState('');
  const [testWavFile, setTestWavFile] = useState(null);
  const [testBusy, setTestBusy] = useState(false);
  const [testResponse, setTestResponse] = useState('');
  const [showDocs, setShowDocs] = useState(false);

  const getJwt = async () => {
    if (!supabase) return null;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || null;
  };

  const fetchDevices = useCallback(async () => {
    if (!IS_ECHO_ENABLED) {
      setDevices([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const jwt = await getJwt();
      if (!jwt) {
        setDevices([]);
        setLoading(false);
        return;
      }
      const res = await fetch('/api/echo/devices', {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `Error ${res.status}`);
      setDevices(Array.isArray(payload.devices) ? payload.devices : []);
    } catch (err) {
      setError(err?.message || 'Unable to load Echo devices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  const handleRegister = async (e) => {
    e.preventDefault();
    if (!IS_ECHO_ENABLED || !deviceName.trim() || registering) return;
    setRegistering(true);
    setError('');
    setRevealedToken(null);
    try {
      const jwt = await getJwt();
      if (!jwt) throw new Error('Sign in first to register a KAIRO Echo device.');
      const res = await fetch('/api/echo/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({
          device_name: deviceName.trim(),
          device_identifier: deviceIdent.trim() || undefined,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `Registration failed (${res.status})`);
      setDevices((prev) => [payload.device, ...prev]);
      setRevealedToken({
        deviceName: payload.device.device_name,
        token: payload.oneTimeToken,
      });
      setTestToken(payload.oneTimeToken);
      setDeviceName('');
      setDeviceIdent('');
      sound.playComplete();
    } catch (err) {
      setError(err?.message || 'Device registration failed.');
    } finally {
      setRegistering(false);
    }
  };

  const handleDeviceAction = async (device, action) => {
    setError('');
    setRevealedToken(null);
    try {
      const jwt = await getJwt();
      if (!jwt) throw new Error('Sign in required.');
      const res = await fetch('/api/echo/devices', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({ device_id: device.id, action }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `Action failed (${res.status})`);
      setDevices((prev) => prev.map((d) => (d.id === device.id ? payload.device : d)));
      if (payload.oneTimeToken) {
        setRevealedToken({
          deviceName: payload.device.device_name,
          token: payload.oneTimeToken,
        });
        setTestToken(payload.oneTimeToken);
      }
      sound.playClick();
    } catch (err) {
      setError(err?.message || 'Device action failed.');
    }
  };

  const handleRemoveDevice = async (device) => {
    if (
      !window.confirm(
        `Remove device "${device.device_name}"? Existing notes stay preserved, and the hardware token stops working immediately.`
      )
    ) {
      return;
    }
    setError('');
    try {
      const jwt = await getJwt();
      if (!jwt) throw new Error('Sign in required.');
      const res = await fetch('/api/echo/devices', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({ device_id: device.id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `Delete failed (${res.status})`);
      setDevices((prev) => prev.filter((d) => d.id !== device.id));
      sound.playDelete();
    } catch (err) {
      setError(err?.message || 'Unable to remove device.');
    }
  };

  const handleDevTestUpload = async (e) => {
    e.preventDefault();
    if (!testToken.trim() || !testCaptureId.trim() || testBusy) return;
    setTestBusy(true);
    setTestResponse('');
    try {
      const wavData = testWavFile
        ? await testWavFile.arrayBuffer()
        : buildTestMono16kWavBuffer(1.0);

      const headers = {
        Authorization: `Bearer ${testToken.trim()}`,
        'Content-Type': 'audio/wav',
        'x-capture-id': testCaptureId.trim(),
      };
      if (testLanguage) headers['x-echo-language'] = testLanguage;

      const res = await fetch('/api/echo/transcribe', {
        method: 'POST',
        headers,
        body: wavData,
      });
      const payload = await res.json().catch(() => ({}));
      setTestResponse(`HTTP ${res.status}\n${JSON.stringify(payload, null, 2)}`);
      if (res.ok) {
        sound.playComplete();
        fetchDevices();
        onNoteIngested?.();
      }
    } catch (err) {
      setTestResponse(`Request failed: ${err?.message || err}`);
    } finally {
      setTestBusy(false);
    }
  };

  const getDeviceStatusLabel = (d) => {
    if (!d.is_active) return { text: 'REVOKED', cls: 'border-[var(--kairo-danger)] text-[var(--kairo-danger)]' };
    if (d.last_sync_at) {
      const ageMin = (Date.now() - new Date(d.last_sync_at).getTime()) / 60000;
      if (ageMin <= 15) {
        return { text: 'ACTIVE SYNC', cls: 'border-[var(--kairo-primary)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]' };
      }
    }
    return { text: 'REGISTERED', cls: 'border-[var(--kairo-border-subtle)] text-[var(--kairo-muted)]' };
  };

  return (
    <div className="space-y-4 font-mono text-xs">
      {!IS_ECHO_ENABLED && (
        <div
          role="status"
          className="border-2 border-[var(--kairo-accent)] bg-[var(--kairo-today-bg)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] p-3 space-y-1 shadow-[var(--kairo-shadow-sm)]"
        >
          <div className="font-pixel text-[11px] font-bold text-[var(--kairo-accent)]">
            KAIRO ECHO DISABLED (HARDWARE STANDBY)
          </div>
          <p className="text-[11px] leading-relaxed">
            Echo device pairing and live voice ingestion remain disabled until the ESP32-C3 hardware
            unit is ready. Manual Notes Desk, Quick Notes, and Task Plans operate normally without
            Echo.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-3 py-2 border border-[var(--kairo-danger)] bg-[#FDECEC] text-[var(--kairo-danger)] rounded-[var(--kairo-radius)]"
        >
          {error}
        </div>
      )}

      {/* One-time Pairing Credential Display */}
      {revealedToken && (
        <div className="border-2 border-[var(--kairo-accent)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2 shadow-[var(--kairo-shadow-sm)]">
          <div className="font-pixel text-[11px] font-bold text-[var(--kairo-accent)]">
            ONE-TIME PAIRING CREDENTIAL · {revealedToken.deviceName}
          </div>
          <p className="text-[11px] text-[var(--kairo-muted)]">
            Copy this secret device token into your ESP32 firmware now. It will not be shown again;
            use Rotate Key to issue a replacement if lost.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-0 break-all px-2.5 py-1.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] rounded-[2px] text-[11px]">
              {revealedToken.token}
            </code>
            <RetroButton
              size="xs"
              variant="accent"
              onClick={() => {
                navigator.clipboard?.writeText(revealedToken.token);
                setCopiedToken(true);
                setTimeout(() => setCopiedToken(false), 2000);
              }}
            >
              {copiedToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedToken ? 'Copied' : 'Copy Token'}</span>
            </RetroButton>
          </div>
        </div>
      )}

      {/* Register New Echo Device Form */}
      <form
        onSubmit={handleRegister}
        className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2.5 shadow-[var(--kairo-shadow-sm)]"
      >
        <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)] flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-[var(--kairo-primary)]" />
          <span>REGISTER KAIRO ECHO HARDWARE (ESP32-C3 + INMP441)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            required
            disabled={!IS_ECHO_ENABLED}
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder="Device Name (e.g. Desk Echo)"
            className="border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 bg-[var(--kairo-surface)] disabled:opacity-60"
          />
          <input
            type="text"
            disabled={!IS_ECHO_ENABLED}
            value={deviceIdent}
            onChange={(e) => setDeviceIdent(e.target.value)}
            placeholder="Optional Hardware ID (e.g. echo-c3-01)"
            className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 bg-[var(--kairo-surface)] disabled:opacity-60"
          />
          <RetroButton
            type="submit"
            variant="primary"
            size="sm"
            disabled={!IS_ECHO_ENABLED || registering}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {!IS_ECHO_ENABLED ? 'Hardware Standby' : registering ? 'Pairing…' : 'Register & Generate Token'}
            </span>
          </RetroButton>
        </div>
      </form>

      {/* Registered Devices List */}
      {loading ? (
        <div className="p-6 text-center text-[var(--kairo-muted)]">Loading Echo devices…</div>
      ) : devices.length === 0 ? (
        <EmptyState
          icon={<Cpu className="w-8 h-8" />}
          title="No Echo devices registered"
          description="Register your ESP32-C3 voice capture module to stream 16kHz mono WAV transcripts directly to Notes Desk."
        />
      ) : (
        <div className="space-y-2.5">
          {devices.map((dev) => {
            const st = getDeviceStatusLabel(dev);
            return (
              <div
                key={dev.id}
                className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2 shadow-[var(--kairo-shadow-sm)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-pixel text-xs font-bold">{dev.device_name}</span>
                      <span className={`px-1.5 py-0.5 border rounded-[2px] text-[9px] font-bold ${st.cls}`}>
                        {st.text}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--kairo-muted)] flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>ID: {dev.device_identifier}</span>
                      <span>Key: {dev.token_prefix}</span>
                      <span>Notes: {dev.received_count || 0}</span>
                      <span>
                        Last Sync:{' '}
                        {dev.last_sync_at ? new Date(dev.last_sync_at).toLocaleString() : 'Never'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <RetroButton
                      size="xs"
                      variant="secondary"
                      onClick={() => handleDeviceAction(dev, 'rotate')}
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>Rotate Key</span>
                    </RetroButton>
                    <RetroButton
                      size="xs"
                      variant="secondary"
                      onClick={() =>
                        handleDeviceAction(dev, dev.is_active ? 'revoke' : 'reactivate')
                      }
                    >
                      {dev.is_active ? (
                        <>
                          <ShieldOff className="w-3 h-3" />
                          <span>Revoke</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-3 h-3" />
                          <span>Enable</span>
                        </>
                      )}
                    </RetroButton>
                    <RetroButton
                      size="xs"
                      variant="danger"
                      onClick={() => handleRemoveDevice(dev)}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </RetroButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Developer Test Workflow & ESP32 API Reference */}
      <div className="flex flex-wrap gap-2">
        <RetroButton
          size="xs"
          variant="secondary"
          onClick={() => setShowDevTest((v) => !v)}
        >
          <Upload className="w-3 h-3" />
          <span>{showDevTest ? 'Hide Developer Test Upload' : 'Developer WAV Test Upload'}</span>
        </RetroButton>
        <RetroButton
          size="xs"
          variant="secondary"
          onClick={() => setShowDocs((v) => !v)}
        >
          <Terminal className="w-3 h-3" />
          <span>{showDocs ? 'Hide ESP32 API Docs' : 'ESP32 Firmware API Docs'}</span>
        </RetroButton>
      </div>

      {showDevTest && (
        <form
          onSubmit={handleDevTestUpload}
          className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2.5"
        >
          <div className="text-[11px] font-bold">
            Developer Simulator · Submits to POST /api/echo/transcribe (does not fake hardware)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="password"
              required
              value={testToken}
              onChange={(e) => setTestToken(e.target.value)}
              placeholder="Paste kairo_echo_... device token"
              className="border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1.5 bg-[var(--kairo-surface)]"
            />
            <input
              type="text"
              required
              value={testCaptureId}
              onChange={(e) => setTestCaptureId(e.target.value)}
              placeholder="capture_id"
              className="border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2 py-1.5 bg-[var(--kairo-surface)]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={testLanguage}
              onChange={(e) => setTestLanguage(e.target.value)}
              className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] px-2 py-1 bg-[var(--kairo-surface)]"
            >
              <option value="">Auto Language (EN / ML)</option>
              <option value="en">English (en)</option>
              <option value="ml">Malayalam (ml)</option>
            </select>
            <input
              type="file"
              accept=".wav,audio/wav"
              onChange={(e) => setTestWavFile(e.target.files?.[0] || null)}
              className="text-[11px]"
            />
            <RetroButton type="submit" size="xs" variant="accent" disabled={!IS_ECHO_ENABLED || testBusy}>
              {!IS_ECHO_ENABLED ? 'Standby Mode' : testBusy ? 'Uploading…' : 'Send Test WAV'}
            </RetroButton>
          </div>
          {testResponse && (
            <pre className="p-2 bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] rounded-[2px] text-[10px] overflow-x-auto">
              {testResponse}
            </pre>
          )}
        </form>
      )}

      {showDocs && (
        <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] rounded-[var(--kairo-radius)] p-3 text-[11px] space-y-1.5 overflow-x-auto">
          <div className="font-bold text-[var(--kairo-accent)]">
            ESP32-C3 FIRMWARE UPLOAD CONTRACT · POST /api/echo/transcribe
          </div>
          <pre className="whitespace-pre-wrap leading-relaxed">{`Headers:
  Authorization: Bearer <kairo_echo_device_token>
  Content-Type: audio/wav  (or multipart/form-data with field "file")
  x-capture-id: <unique-microsd-capture-id>
  x-echo-language: en | ml  (optional; omit for mixed/auto detection)

WAV Spec:
  PCM (1), 16000 Hz, 16-bit signed, Mono (1 ch), max 60s (< 3.5 MB).

Retry Rules on ESP32:
  - HTTP 200 / 201 (success:true, status:"saved"): delete temp MicroSD WAV file.
  - HTTP 401 / 403: credential revoked or invalid -> stop retrying, blink error LED.
  - HTTP 400 / 422: malformed/silent audio -> quarantine or discard locally.
  - HTTP 409 / 429 / 500 / 502 / network timeout: RETAIN WAV on MicroSD and retry with same x-capture-id.`}</pre>
        </div>
      )}
    </div>
  );
}
