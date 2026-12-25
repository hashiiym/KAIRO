import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const DEFAULT_MAX_BYTES = Number(process.env.ECHO_MAX_BYTES) || 3_500_000; // Under Vercel's 4.5MB limit
export const DEFAULT_MAX_DURATION_SEC = Number(process.env.ECHO_MAX_DURATION_SEC) || 65;

export function isEchoHardwareEnabled(env = process.env) {
  return String(env?.ECHO_ENABLED || '').trim().toLowerCase() === 'true';
}

export function getServiceSupabase() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function hashEchoToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function generateEchoToken() {
  const secret = crypto.randomBytes(24).toString('base64url');
  return `kairo_echo_${secret}`;
}

export function extractBearerToken(req) {
  const auth = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  const alt = req.headers?.['x-echo-token'];
  return typeof alt === 'string' ? alt.trim() : '';
}

export async function readRawBodyBuffer(req, maxBytes = DEFAULT_MAX_BYTES) {
  if (Buffer.isBuffer(req._rawBuffer)) {
    if (req._rawBuffer.length > maxBytes) {
      throw Object.assign(new Error(`Payload exceeds ${maxBytes} byte limit`), { status: 413 });
    }
    return req._rawBuffer;
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) {
      throw Object.assign(new Error(`Payload exceeds ${maxBytes} byte limit`), { status: 413 });
    }
    return req.body;
  }

  return await new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        settled = true;
        reject(Object.assign(new Error(`Payload exceeds ${maxBytes} byte limit`), { status: 413 }));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Parses `multipart/form-data` buffers cleanly in zero external dependencies.
 */
export function parseMultipartBuffer(buffer, contentType = '') {
  const match = String(contentType).match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) return null;
  const boundary = match[1] || match[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const crlf = Buffer.from('\r\n\r\n');

  const fields = {};
  const files = {};

  let pos = buffer.indexOf(boundaryBuf);
  while (pos !== -1) {
    pos += boundaryBuf.length;
    // End marker "--"
    if (buffer[pos] === 45 && buffer[pos + 1] === 45) break;
    // Skip CRLF after boundary
    if (buffer[pos] === 13 && buffer[pos + 1] === 10) pos += 2;

    const nextBoundary = buffer.indexOf(boundaryBuf, pos);
    if (nextBoundary === -1) break;

    const headerEnd = buffer.indexOf(crlf, pos);
    if (headerEnd === -1 || headerEnd > nextBoundary) {
      pos = nextBoundary;
      continue;
    }

    const headerStr = buffer.subarray(pos, headerEnd).toString('utf8');
    let bodyEnd = nextBoundary - 2; // trim trailing \r\n before next boundary
    if (bodyEnd < headerEnd + 4) bodyEnd = headerEnd + 4;
    const partBody = buffer.subarray(headerEnd + 4, bodyEnd);

    const nameMatch = headerStr.match(/name="([^"]+)"/i);
    const fileMatch = headerStr.match(/filename="([^"]*)"/i);
    const typeMatch = headerStr.match(/content-type:\s*([^\r\n;]+(?:;[^\r\n]+)?)/i);
    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (fileMatch) {
        files[fieldName] = {
          filename: fileMatch[1],
          mimeType: typeMatch ? typeMatch[1].trim() : '',
          buffer: partBody,
        };
      } else {
        fields[fieldName] = partBody.toString('utf8').trim();
      }
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

/**
 * Validates PCM 16kHz 16-bit Mono WAV header and computes duration cleanly.
 */
export function parseAndValidateWav(
  buffer,
  { maxBytes = DEFAULT_MAX_BYTES, maxDurationSec = DEFAULT_MAX_DURATION_SEC } = {}
) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    return { valid: false, error: 'Recording buffer is too small to be a valid WAV file.' };
  }
  if (buffer.length > maxBytes) {
    return { valid: false, error: `Recording exceeds max payload limit (${maxBytes} bytes).` };
  }
  if (buffer.subarray(0, 4).toString('ascii') !== 'RIFF') {
    return { valid: false, error: 'Invalid audio header: expected RIFF signature.' };
  }
  if (buffer.subarray(8, 12).toString('ascii') !== 'WAVE') {
    return { valid: false, error: 'Invalid audio format: expected WAVE container.' };
  }

  let offset = 12;
  let fmt = null;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;

    if (chunkId === 'fmt ' && dataStart + 16 <= buffer.length) {
      fmt = {
        audioFormat: buffer.readUInt16LE(dataStart),
        numChannels: buffer.readUInt16LE(dataStart + 2),
        sampleRate: buffer.readUInt32LE(dataStart + 4),
        byteRate: buffer.readUInt32LE(dataStart + 8),
        blockAlign: buffer.readUInt16LE(dataStart + 12),
        bitsPerSample: buffer.readUInt16LE(dataStart + 14),
      };
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, Math.max(0, buffer.length - dataStart));
    }

    // Chunks are word-aligned (padded to even size)
    const step = 8 + chunkSize + (chunkSize % 2);
    if (step <= 8) break;
    offset += step;
  }

  if (!fmt) {
    return { valid: false, error: 'WAV file missing fmt descriptor chunk.' };
  }
  if (fmt.audioFormat !== 1) {
    return { valid: false, error: 'Unsupported WAV encoding: uncompressed PCM (format 1) required.' };
  }
  if (fmt.numChannels !== 1) {
    return { valid: false, error: `Expected Mono (1 channel) audio, got ${fmt.numChannels}.` };
  }
  if (fmt.sampleRate !== 16000) {
    return { valid: false, error: `Expected 16000 Hz sample rate, got ${fmt.sampleRate} Hz.` };
  }
  if (fmt.bitsPerSample !== 16) {
    return { valid: false, error: `Expected 16-bit PCM depth, got ${fmt.bitsPerSample}-bit.` };
  }
  if (dataSize <= 0) {
    return { valid: false, error: 'WAV recording contains empty audio data.' };
  }

  const bytesPerSec = fmt.sampleRate * fmt.numChannels * (fmt.bitsPerSample / 8);
  const durationSec = Number((dataSize / bytesPerSec).toFixed(2));
  if (durationSec < 0.15) {
    return { valid: false, error: 'Recording too short (< 0.15s).' };
  }
  if (durationSec > maxDurationSec) {
    return {
      valid: false,
      error: `Recording duration (${durationSec}s) exceeds maximum limit (${maxDurationSec}s).`,
    };
  }

  return {
    valid: true,
    durationSec,
    sampleRate: fmt.sampleRate,
    channels: fmt.numChannels,
    bitsPerSample: fmt.bitsPerSample,
    byteLength: buffer.length,
  };
}
