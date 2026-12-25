import crypto from 'node:crypto';

// Verified Sarvam Speech-to-Text REST endpoint (docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api)
export const SARVAM_STT_ENDPOINT = 'https://api.sarvam.ai/speech-to-text';
export const DEFAULT_SARVAM_STT_MODEL = 'saaras:v4';
export const ALLOWED_SARVAM_STT_MODELS = new Set(['saaras:v4', 'saaras:v3']);
export const DEFAULT_MAX_STT_BYTES = Number(process.env.SARVAM_STT_MAX_BYTES) || 2_500_000;
export const DEFAULT_MAX_STT_DURATION_SEC = Number(process.env.SARVAM_STT_MAX_DURATION_SEC) || 20;
export const STT_REQUEST_TIMEOUT_MS = 24_000;

export const SUPPORTED_STT_MIME_EXT = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
};

/**
 * Inspects container magic signature and estimates/validates actual duration server-side.
 * Never trusts client-supplied claimed duration.
 */
export function validateAndInspectAudioBuffer(
  buffer,
  mimeType = '',
  {
    maxBytes = DEFAULT_MAX_STT_BYTES,
    maxDurationSec = DEFAULT_MAX_STT_DURATION_SEC,
  } = {}
) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return { valid: false, status: 400, error: 'Audio recording is empty or too short.' };
  }
  if (buffer.length > maxBytes) {
    return {
      valid: false,
      status: 413,
      error: `Recording exceeds ${(maxBytes / (1024 * 1024)).toFixed(1)} MB limit.`,
    };
  }

  const headAscii = buffer.subarray(0, 16).toString('latin1');
  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];

  let detectedContainer = null;
  let durationSec = null;

  // WebM / Matroska EBML header: 1A 45 DF A3
  if (b0 === 0x1a && b1 === 0x45 && b2 === 0xdf && b3 === 0xa3) {
    detectedContainer = 'webm';
    // Conservative compressed speech size check (~48 kbps Opus ceiling => > 350KB could still be <25s; check upper bound)
    durationSec = Math.min(maxDurationSec + 5, Math.max(1, Math.round(buffer.length / 8000)));
  } else if (headAscii.startsWith('OggS')) {
    detectedContainer = 'ogg';
    durationSec = Math.min(maxDurationSec + 5, Math.max(1, Math.round(buffer.length / 6000)));
  } else if (buffer.length >= 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
    detectedContainer = 'mp4';
    durationSec = Math.min(maxDurationSec + 5, Math.max(1, Math.round(buffer.length / 8000)));
  } else if (headAscii.startsWith('RIFF') && buffer.subarray(8, 12).toString('latin1') === 'WAVE') {
    detectedContainer = 'wav';
    // Exact PCM byte-rate duration calculation from WAVE header
    let offset = 12;
    let byteRate = 32000;
    let dataSize = buffer.length - 44;
    while (offset + 8 <= buffer.length) {
      const id = buffer.subarray(offset, offset + 4).toString('latin1');
      const sz = buffer.readUInt32LE(offset + 4);
      if (id === 'fmt ' && offset + 20 <= buffer.length) {
        const br = buffer.readUInt32LE(offset + 16);
        if (br > 0) byteRate = br;
      } else if (id === 'data') {
        dataSize = Math.min(sz, buffer.length - (offset + 8));
        break;
      }
      offset += 8 + sz + (sz % 2);
    }
    durationSec = Number((dataSize / byteRate).toFixed(2));
  } else if (
    headAscii.startsWith('ID3') ||
    (b0 === 0xff && (b1 & 0xe0) === 0xe0)
  ) {
    detectedContainer = 'mp3';
    durationSec = Math.min(maxDurationSec + 5, Math.max(1, Math.round(buffer.length / 8000)));
  } else if (headAscii.startsWith('fLaC')) {
    detectedContainer = 'flac';
    durationSec = Math.min(maxDurationSec + 5, Math.max(1, Math.round(buffer.length / 16000)));
  }

  if (!detectedContainer) {
    const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
    return {
      valid: false,
      status: 400,
      error: `Unsupported or corrupted audio format${cleanMime ? ` (${cleanMime})` : ''}. Expected WebM, OGG, MP4, WAV, MP3, or FLAC.`,
    };
  }

  // Reject recordings exceeding allowed max duration (+2s header tolerance)
  if (durationSec > maxDurationSec + 2) {
    return {
      valid: false,
      status: 400,
      error: `Recording duration (${durationSec.toFixed(1)}s) exceeds the ${maxDurationSec}s limit.`,
    };
  }

  const serverEstimatedSeconds = Math.max(1, Math.min(maxDurationSec, Math.ceil(durationSec || 1)));

  return {
    valid: true,
    container: detectedContainer,
    ext: detectedContainer,
    sizeBytes: buffer.length,
    serverEstimatedSeconds,
  };
}

export function resolveSarvamSttParams({ languagePref = 'unknown', model = DEFAULT_SARVAM_STT_MODEL } = {}) {
  const safeModel = ALLOWED_SARVAM_STT_MODELS.has(model) ? model : DEFAULT_SARVAM_STT_MODEL;
  const pref = String(languagePref || 'unknown').trim().toLowerCase();

  let languageCode = 'unknown';
  let sttMode = 'transcribe';

  if (pref === 'en' || pref === 'en-in') {
    languageCode = 'en-IN';
    sttMode = 'transcribe';
  } else if (pref === 'ml' || pref === 'ml-in') {
    languageCode = 'ml-IN';
    sttMode = 'transcribe';
  } else if (pref === 'manglish' || pref === 'codemix' || pref === 'mixed') {
    // Mixed Malayalam-English speech: keep auto/ml detection + codemix output (preserves English technical words)
    languageCode = 'unknown';
    sttMode = 'codemix';
  }

  return { model: safeModel, languageCode, mode: sttMode };
}

export function computeAudioFingerprint({ audioBuffer, languageCode, mode }) {
  const hash = crypto.createHash('sha256').update(audioBuffer).digest('hex');
  return crypto.createHash('sha256').update(`${hash}::${languageCode}::${mode}`).digest('hex');
}

/**
 * Calls Sarvam Speech-to-Text REST API (`POST https://api.sarvam.ai/speech-to-text`).
 * Audio bytes live strictly in memory and are never persisted.
 */
export async function callSarvamSpeechToText({
  apiKey,
  audioBuffer,
  mimeType = 'audio/webm',
  ext = 'webm',
  model = DEFAULT_SARVAM_STT_MODEL,
  languageCode = 'unknown',
  mode = 'transcribe',
  timeoutMs = STT_REQUEST_TIMEOUT_MS,
  fetchFn = fetch,
}) {
  if (!apiKey) {
    throw Object.assign(new Error('Sarvam API key is not configured on the server.'), {
      status: 503,
      code: 'missing_api_key',
    });
  }

  const cleanMime = String(mimeType || '').split(';')[0].trim() || `audio/${ext}`;
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type: cleanMime }), `voice-question.${ext}`);
  form.append('model', model);
  form.append('mode', mode);
  if (languageCode) {
    form.append('language_code', languageCode);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(SARVAM_STT_ENDPOINT, {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
      },
      body: form,
      signal: controller.signal,
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        body?.error?.message ||
        body?.message ||
        (res.status === 402
          ? 'Sarvam credits exhausted.'
          : res.status === 429
            ? 'Sarvam STT rate limit reached. Retry shortly.'
            : `Sarvam Speech-to-Text failed (${res.status})`);
      throw Object.assign(new Error(msg), {
        status: res.status,
        code: body?.error?.code || `http_${res.status}`,
      });
    }

    return body;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw Object.assign(new Error('Speech transcription timed out. Please retry.'), {
        status: 504,
        code: 'timeout',
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeSttResponse({
  requestId,
  model,
  mode = 'mock',
  sttMode = 'transcribe',
  rawResult,
  audioSeconds = 1,
}) {
  const transcript = String(rawResult?.transcript || rawResult?.text || '').trim();
  const detectedLanguage =
    rawResult?.language_code || rawResult?.detected_language || null;

  return {
    requestId,
    status: transcript ? 'ok' : 'empty_speech',
    provider: 'sarvam',
    model,
    mode,
    sttMode,
    transcript,
    detectedLanguage,
    audioSeconds,
    error: transcript
      ? null
      : 'No intelligible speech detected in the recording. Please speak clearly and try again.',
  };
}
