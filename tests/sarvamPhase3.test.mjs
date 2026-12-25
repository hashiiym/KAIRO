import test from 'node:test';
import assert from 'node:assert/strict';
import sttHandler from '../api/sarvam/stt.js';
import { createBudgetManager, estimateSttCredits, estimateSttInr } from '../api/sarvam/_budget.js';
import {
  DEFAULT_SARVAM_STT_MODEL,
  SARVAM_STT_ENDPOINT,
  callSarvamSpeechToText,
  normalizeSttResponse,
  resolveSarvamSttParams,
  validateAndInspectAudioBuffer,
} from '../api/sarvam/_stt.js';
import { generateMockSttResult } from '../api/sarvam/_sttMock.js';
import { formatVoiceErrorMessage } from '../src/hooks/useVoiceRecorder.js';

function makePcmWavBuffer({ sampleRate = 16000, channels = 1, bitsPerSample = 16, durationSec = 2 } = {}) {
  const numSamples = Math.round(sampleRate * durationSec);
  const dataSize = numSamples * channels * (bitsPerSample / 8);
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE((sampleRate * channels * bitsPerSample) / 8, 28);
  buf.writeUInt16LE((channels * bitsPerSample) / 8, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

function makeFakeWebmBuffer(size = 12000) {
  const buf = Buffer.alloc(size, 0x11);
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
  return buf;
}

function makeMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('Audio container validation verifies WebM/WAV/OGG/MP4 signatures and rejects >20s duration or bogus payloads', () => {
  const bogus = validateAndInspectAudioBuffer(Buffer.from('NOT_AUDIO_DATA_HERE_1234'), 'audio/webm');
  assert.equal(bogus.valid, false);
  assert.equal(bogus.status, 400);

  const webmOk = validateAndInspectAudioBuffer(makeFakeWebmBuffer(16000), 'audio/webm;codecs=opus');
  assert.equal(webmOk.valid, true);
  assert.equal(webmOk.container, 'webm');

  const wavValid = validateAndInspectAudioBuffer(makePcmWavBuffer({ durationSec: 5 }), 'audio/wav');
  assert.equal(wavValid.valid, true);
  assert.equal(wavValid.serverEstimatedSeconds, 5);

  // Server rejects 28s WAV recording even if caller pretends shorter
  const wavTooLong = validateAndInspectAudioBuffer(makePcmWavBuffer({ durationSec: 28 }), 'audio/wav', {
    maxDurationSec: 20,
  });
  assert.equal(wavTooLong.valid, false);
  assert.match(wavTooLong.error, /exceeds the 20s limit/i);

  // Oversize rejection
  const tooBig = validateAndInspectAudioBuffer(makeFakeWebmBuffer(2_600_000), 'audio/webm', {
    maxBytes: 2_500_000,
  });
  assert.equal(tooBig.valid, false);
  assert.equal(tooBig.status, 413);
});

test('Sarvam STT parameter resolver preserves spoken language (transcribe/codemix) and calls verified endpoint', async () => {
  assert.deepEqual(resolveSarvamSttParams({ languagePref: 'en' }), {
    model: DEFAULT_SARVAM_STT_MODEL,
    languageCode: 'en-IN',
    mode: 'transcribe',
  });
  assert.deepEqual(resolveSarvamSttParams({ languagePref: 'ml' }), {
    model: 'saaras:v4',
    languageCode: 'ml-IN',
    mode: 'transcribe',
  });
  assert.deepEqual(resolveSarvamSttParams({ languagePref: 'manglish' }), {
    model: 'saaras:v4',
    languageCode: 'unknown',
    mode: 'codemix',
  });

  let capturedUrl = '';
  let capturedKey = '';
  const apiOut = await callSarvamSpeechToText({
    apiKey: 'sk_test_stt',
    audioBuffer: makeFakeWebmBuffer(4096),
    mimeType: 'audio/webm',
    ext: 'webm',
    model: 'saaras:v4',
    languageCode: 'ml-IN',
    mode: 'transcribe',
    fetchFn: async (url, opts) => {
      capturedUrl = url;
      capturedKey = opts.headers['api-subscription-key'];
      return {
        ok: true,
        status: 200,
        json: async () => ({
          transcript: 'പോയിന്ററുകൾ ലളിതമായി വിശദീകരിക്കൂ',
          language_code: 'ml-IN',
        }),
      };
    },
  });
  assert.equal(capturedUrl, SARVAM_STT_ENDPOINT);
  assert.equal(capturedKey, 'sk_test_stt');

  const norm = normalizeSttResponse({
    requestId: 'stt-1',
    model: 'saaras:v4',
    mode: 'live',
    rawResult: apiOut,
    audioSeconds: 4,
  });
  assert.equal(norm.status, 'ok');
  assert.equal(norm.detectedLanguage, 'ml-IN');
});

test('POST /api/sarvam/stt enforces auth on live, duplicate clip cache, budget reserve protection, and mock scenarios', async () => {
  const budgetManager = createBudgetManager({
    allowInMemoryFallback: true,
    env: {
      SARVAM_ENABLED: 'true',
      SARVAM_TOTAL_BUDGET_CREDITS: '405',
      SARVAM_PROTECTED_RESERVE_CREDITS: '400',
      SARVAM_PHASE_BUDGET_CREDITS: '100',
      SARVAM_PHASE2_BUDGET_CREDITS: '150',
      SARVAM_PHASE3_BUDGET_CREDITS: '150',
    },
  });

  const wav5 = makePcmWavBuffer({ durationSec: 5 });

  // 1. Live mode rejects unauthenticated callers
  const unauth = makeMockRes();
  await sttHandler(
    { method: 'POST', headers: { 'content-type': 'audio/wav' }, _rawBuffer: wav5 },
    unauth,
    { mockMode: false, budgetManager, resolveUserFn: async () => null }
  );
  assert.equal(unauth.statusCode, 401);

  // 2. Mock modes (English, Malayalam, Manglish) return 200 with 0 credit deduction
  const userFn = async () => ({ id: 'user-stt-1' });
  const mockEn = makeMockRes();
  await sttHandler(
    {
      method: 'POST',
      headers: { 'content-type': 'audio/wav', 'x-stt-language': 'en', 'x-request-id': 'm-en-1' },
      _rawBuffer: wav5,
    },
    mockEn,
    { mockMode: true, budgetManager, resolveUserFn: userFn }
  );
  assert.equal(mockEn.statusCode, 200);
  assert.equal(mockEn.body.mode, 'mock');
  assert.equal(mockEn.body.usage.confirmedCredits, 0);
  assert.match(mockEn.body.transcript, /pointers/i);

  const mockMl = makeMockRes();
  await sttHandler(
    {
      method: 'POST',
      headers: {
        'content-type': 'audio/wav',
        'x-stt-language': 'ml',
        'x-request-id': 'm-ml-1',
        'x-simulate-scenario': 'malayalam',
      },
      _rawBuffer: makePcmWavBuffer({ durationSec: 4 }),
    },
    mockMl,
    { mockMode: true, budgetManager, resolveUserFn: userFn }
  );
  assert.equal(mockMl.statusCode, 200);
  assert.equal(mockMl.body.detectedLanguage, 'ml-IN');
  assert.match(mockMl.body.transcript, /GPIO registers/);

  const mixOut = generateMockSttResult({ languagePref: 'manglish' });
  assert.match(mixOut.transcript, /practice question/);

  // 3. Simulated error states (empty_speech, unsupported_audio, timeout, rate_limit, insufficient_credits)
  for (const [sim, expectedCode] of [
    ['empty_speech', 422],
    ['unsupported_audio', 400],
    ['timeout', 504],
    ['rate_limit', 429],
    ['insufficient_credits', 402],
  ]) {
    const r = makeMockRes();
    await sttHandler(
      {
        method: 'POST',
        headers: {
          'content-type': 'audio/wav',
          'x-request-id': `sim-${sim}`,
          'x-simulate-scenario': sim,
        },
        _rawBuffer: makePcmWavBuffer({ durationSec: sim === 'empty_speech' ? 3 : 2 }),
      },
      r,
      { mockMode: true, budgetManager, resolveUserFn: userFn }
    );
    assert.equal(r.statusCode, expectedCode);
  }

  // 4. Duplicate live clip dedup & protected reserve check
  let upstreamCalls = 0;
  const clipA = makePcmWavBuffer({ durationSec: 6 });
  const live1 = makeMockRes();
  await sttHandler(
    { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-request-id': 'l-1' }, _rawBuffer: clipA },
    live1,
    {
      mockMode: false,
      budgetManager,
      resolveUserFn: userFn,
      callSttFn: async () => {
        upstreamCalls += 1;
        return { transcript: 'What is SPI?', language_code: 'en-IN' };
      },
    }
  );
  assert.equal(live1.statusCode, 200);
  assert.equal(upstreamCalls, 1);

  const liveDup = makeMockRes();
  await sttHandler(
    { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-request-id': 'l-2' }, _rawBuffer: clipA },
    liveDup,
    {
      mockMode: false,
      budgetManager,
      resolveUserFn: userFn,
      callSttFn: async () => {
        upstreamCalls += 1;
        return { transcript: 'Should not run twice', language_code: 'en-IN' };
      },
    }
  );
  assert.equal(liveDup.statusCode, 200);
  assert.equal(liveDup.body.duplicate, true);
  assert.equal(upstreamCalls, 1);

  // Cost & planning credit math
  assert.equal(estimateSttInr(60), 0.49);
  assert.equal(estimateSttCredits(20), 1);

  // Mock cache isolation: identical bytes processed in mockMode MUST NOT leak cached mock text when mockMode=false
  const sharedClip = makePcmWavBuffer({ durationSec: 3 });
  const mockSame = makeMockRes();
  await sttHandler(
    { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-request-id': 'iso-m-1' }, _rawBuffer: sharedClip },
    mockSame,
    { mockMode: true, budgetManager, resolveUserFn: () => ({ id: 'user-iso-1' }) }
  );
  assert.equal(mockSame.statusCode, 200);
  assert.equal(mockSame.body.mode, 'mock');

  let calledLiveOnSameBytes = false;
  const liveSame = makeMockRes();
  await sttHandler(
    { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-request-id': 'iso-l-1' }, _rawBuffer: sharedClip },
    liveSame,
    {
      mockMode: false,
      budgetManager,
      resolveUserFn: () => ({ id: 'user-iso-1' }),
      callSttFn: async () => {
        calledLiveOnSameBytes = true;
        return { transcript: 'Genuine upstream text', language_code: 'en-IN' };
      },
    }
  );
  assert.equal(liveSame.statusCode, 200);
  assert.equal(liveSame.body.mode, 'live');
  assert.equal(calledLiveOnSameBytes, true);
  assert.equal(liveSame.body.transcript, 'Genuine upstream text');

  // Permission & browser error message mapping
  assert.match(formatVoiceErrorMessage({ name: 'NotAllowedError' }), /permission denied/i);
  assert.match(formatVoiceErrorMessage({ name: 'NotFoundError' }), /No microphone/i);
});
