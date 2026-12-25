import Groq, { toFile } from 'groq-sdk';
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_DURATION_SEC,
  extractBearerToken,
  getServiceSupabase,
  hashEchoToken,
  isEchoHardwareEnabled,
  parseAndValidateWav,
  parseMultipartBuffer,
  readRawBodyBuffer,
} from './_shared.js';

// Note: disable default framework body parser where supported so binary audio/wav & multipart streams stay intact
export const config = {
  api: {
    bodyParser: false,
  },
  maxDuration: 30,
};

// Lightweight per-instance sliding window limiter (defense in depth)
const deviceMinuteHits = new Map();
const MAX_HITS_PER_MIN = Number(process.env.ECHO_MAX_REQUESTS_PER_MIN) || 15;

function checkDeviceRateLimit(deviceId) {
  const now = Date.now();
  const prev = deviceMinuteHits.get(deviceId) || [];
  const recent = prev.filter((ts) => now - ts < 60_000);
  if (recent.length >= MAX_HITS_PER_MIN) {
    deviceMinuteHits.set(deviceId, recent);
    return false;
  }
  recent.push(now);
  deviceMinuteHits.set(deviceId, recent);
  return true;
}

async function transcribeWithGroq({ wavBuffer, model, languageHint }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('Transcription provider key not configured.'), { status: 503 });
  }

  const groq = new Groq({ apiKey });
  const runOnce = async () => {
    const uploadable = await toFile(wavBuffer, 'echo-capture.wav', { type: 'audio/wav' });
    const reqOpts = {
      file: uploadable,
      model,
      response_format: 'verbose_json',
      temperature: 0,
    };
    // Preserve spoken language automatically unless caller explicitly passes a valid language hint (e.g. 'en' or 'ml')
    if (languageHint && /^[a-z]{2}(-[A-Z]{2})?$/.test(languageHint)) {
      reqOpts.language = languageHint;
    }
    return await groq.audio.transcriptions.create(reqOpts);
  };

  try {
    return await runOnce();
  } catch (err) {
    const transient = err?.status === 429 || (err?.status >= 500 && err?.status < 600);
    if (!transient) throw err;
    await new Promise((r) => setTimeout(r, 450));
    return await runOnce();
  }
}

export default async function handler(req, res, deps = {}) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const echoEnabled = deps.echoEnabled ?? isEchoHardwareEnabled();
  if (!echoEnabled) {
    return res.status(503).json({
      error: 'KAIRO Echo is disabled while hardware is in standby (ECHO_ENABLED=false).',
      disabled: true,
    });
  }

  const adminClient = deps.adminClient || getServiceSupabase();
  if (!adminClient) {
    return res.status(503).json({
      error: 'Echo backend not configured: SUPABASE_SERVICE_ROLE_KEY missing.',
    });
  }

  // 1. Authenticate registered Echo device BEFORE parsing body or calling Groq
  const rawToken = extractBearerToken(req);
  if (!rawToken || !rawToken.startsWith('kairo_echo_')) {
    return res.status(401).json({ error: 'Missing or malformed Echo device credential.' });
  }

  const tokenHash = hashEchoToken(rawToken);
  const { data: credRow, error: credErr } = await adminClient
    .from('echo_device_credentials')
    .select('device_id, user_id')
    .eq('credential_hash', tokenHash)
    .maybeSingle();

  if (credErr || !credRow?.device_id) {
    return res.status(401).json({ error: 'Invalid Echo device credential.' });
  }

  const { data: device, error: devErr } = await adminClient
    .from('echo_devices')
    .select('id, user_id, device_name, is_active, received_count')
    .eq('id', credRow.device_id)
    .maybeSingle();

  if (devErr || !device) {
    return res.status(401).json({ error: 'Echo device registration not found.' });
  }
  if (!device.is_active) {
    return res.status(403).json({ error: 'Echo device access has been revoked.' });
  }

  if (!checkDeviceRateLimit(device.id)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Device upload rate limit exceeded. Retry shortly.' });
  }

  const nowIso = new Date().toISOString();
  await adminClient
    .from('echo_devices')
    .update({ last_seen_at: nowIso })
    .eq('id', device.id);

  // 2. Read payload & extract capture_id + WAV buffer (zero disk persistence)
  let rawBuffer;
  try {
    rawBuffer = await readRawBodyBuffer(req, DEFAULT_MAX_BYTES);
  } catch (readErr) {
    return res.status(readErr?.status || 400).json({
      error: readErr?.message || 'Unable to read audio upload.',
    });
  }

  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
  let wavBuffer = rawBuffer;
  let captureId = String(req.headers?.['x-capture-id'] || '').trim();
  let languageHint = String(req.headers?.['x-echo-language'] || '').trim();
  let capturedAt = String(req.headers?.['x-captured-at'] || '').trim();

  if (contentType.includes('multipart/form-data')) {
    const parsedForm = parseMultipartBuffer(rawBuffer, req.headers['content-type']);
    if (!parsedForm?.files?.file?.buffer) {
      return res.status(400).json({ error: 'Multipart upload must include a "file" field.' });
    }
    wavBuffer = parsedForm.files.file.buffer;
    captureId = captureId || parsedForm.fields.capture_id || '';
    languageHint = languageHint || parsedForm.fields.language || '';
    capturedAt = capturedAt || parsedForm.fields.captured_at || '';
  }

  captureId = captureId.replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 128);
  if (!captureId) {
    return res.status(400).json({
      error: 'Missing capture_id (provide x-capture-id header or multipart capture_id field).',
    });
  }

  // 3. Validate 16kHz 16-bit Mono PCM WAV signature and duration before hitting provider
  const wavCheck = parseAndValidateWav(wavBuffer, {
    maxBytes: DEFAULT_MAX_BYTES,
    maxDurationSec: DEFAULT_MAX_DURATION_SEC,
  });
  if (!wavCheck.valid) {
    return res.status(400).json({ error: wavCheck.error });
  }

  // 4. Idempotency / duplicate capture guard (survives network retries and concurrent requests)
  const { data: existingNote } = await adminClient
    .from('notes')
    .select('id, language')
    .eq('user_id', device.user_id)
    .eq('capture_id', captureId)
    .maybeSingle();

  if (existingNote?.id) {
    return res.status(200).json({
      success: true,
      status: 'saved',
      duplicate: true,
      capture_id: captureId,
      note_id: existingNote.id,
      language: existingNote.language || null,
      message: 'Transcript already saved for this capture_id',
    });
  }

  const { data: existingIngest } = await adminClient
    .from('echo_ingestions')
    .select('id, status, note_id, attempts')
    .eq('user_id', device.user_id)
    .eq('capture_id', captureId)
    .maybeSingle();

  if (existingIngest?.status === 'saved' && existingIngest?.note_id) {
    return res.status(200).json({
      success: true,
      status: 'saved',
      duplicate: true,
      capture_id: captureId,
      note_id: existingIngest.note_id,
      message: 'Transcript already saved for this capture_id',
    });
  }

  if (existingIngest?.status === 'processing') {
    return res.status(409).json({
      error: 'Capture is currently processing. Retain recording briefly and retry if needed.',
    });
  }

  await adminClient.from('echo_ingestions').upsert(
    [
      {
        user_id: device.user_id,
        device_id: device.id,
        capture_id: captureId,
        status: 'processing',
        attempts: (existingIngest?.attempts || 0) + 1,
        last_error: null,
        updated_at: nowIso,
      },
    ],
    { onConflict: 'user_id,capture_id' }
  );

  // 5. Submit audio buffer directly to Groq Whisper transcription
  const model = process.env.GROQ_ECHO_MODEL || 'whisper-large-v3-turbo';
  const doTranscribe = deps.transcribeFn || transcribeWithGroq;
  let transcriptResult;
  try {
    transcriptResult = await doTranscribe({ wavBuffer, model, languageHint });
  } catch (txErr) {
    await adminClient
      .from('echo_ingestions')
      .update({
        status: 'failed',
        last_error: 'Transcription provider error',
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', device.user_id)
      .eq('capture_id', captureId);

    return res.status(txErr?.status || 502).json({
      error: 'Cloud transcription failed. Keep recording on device and retry.',
    });
  }

  const transcriptText = String(transcriptResult?.text || '').trim();
  if (!transcriptText) {
    await adminClient
      .from('echo_ingestions')
      .update({
        status: 'failed',
        last_error: 'Empty speech transcript',
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', device.user_id)
      .eq('capture_id', captureId);

    return res.status(422).json({
      error: 'No intelligible speech detected in recording.',
    });
  }

  const detectedLanguage = String(transcriptResult?.language || languageHint || '').trim() || null;
  const parsedCapturedAt =
    capturedAt && !Number.isNaN(Date.parse(capturedAt)) ? new Date(capturedAt).toISOString() : nowIso;

  // 6. Save transcript ONLY (no permanent audio storage) to owner's Supabase `notes`
  const titleLine = transcriptText.split(/[\.\n!?]/)[0]?.trim().slice(0, 72) || 'Echo Voice Note';
  const { data: savedNote, error: saveErr } = await adminClient
    .from('notes')
    .insert([
      {
        user_id: device.user_id,
        title: titleLine,
        content: transcriptText,
        original_transcript: transcriptText,
        source: 'echo',
        device_id: device.id,
        capture_id: captureId,
        language: detectedLanguage,
        category: 'ECHO',
        tags: ['echo'],
        is_pinned: false,
        captured_at: parsedCapturedAt,
      },
    ])
    .select('id, language')
    .single();

  if (saveErr || !savedNote?.id) {
    await adminClient
      .from('echo_ingestions')
      .update({
        status: 'failed',
        last_error: 'Database note insert failed',
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', device.user_id)
      .eq('capture_id', captureId);

    return res.status(500).json({
      error: 'Failed to save transcript to database. Retain audio and retry.',
    });
  }

  // 7. Confirm ingestion saved & update device metrics BEFORE returning success acknowledgement
  const finishIso = new Date().toISOString();
  await Promise.all([
    adminClient
      .from('echo_ingestions')
      .update({
        status: 'saved',
        note_id: savedNote.id,
        last_error: null,
        updated_at: finishIso,
      })
      .eq('user_id', device.user_id)
      .eq('capture_id', captureId),
    adminClient
      .from('echo_devices')
      .update({
        last_sync_at: finishIso,
        received_count: (device.received_count || 0) + 1,
      })
      .eq('id', device.id),
  ]);

  return res.status(201).json({
    success: true,
    status: 'saved',
    capture_id: captureId,
    note_id: savedNote.id,
    language: savedNote.language || detectedLanguage,
    message: 'Transcript saved successfully',
  });
}
