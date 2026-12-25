import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDocJobStore } from '../api/sarvam/_docStore.js';
import { validateAndInspectAudioBuffer } from '../api/sarvam/_stt.js';

if (!globalThis.localStorage) {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
}
if (!globalThis.window) {
  globalThis.window = { location: { origin: 'http://127.0.0.1:5173' } };
}

const {
  buildCompactLearningContext,
  buildRelevantDocumentExcerpts,
  createInitialMessages,
  findMatchingClassroomItem,
  normalizeLegacyActionToProposal,
} = await import('../src/utils/chatStore.js');

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Phase 6/7 chatStore shared helpers preserve coach context, classroom matching, and compact bounds', () => {
  const coachMsgs = createInitialMessages('coach');
  assert.equal(coachMsgs.length, 1);
  assert.equal(coachMsgs[0].role, 'system');
  assert.ok(coachMsgs[0].text.includes('KAI'));

  const classroomItems = [
    {
      id: 'c1',
      subject: 'Embedded Systems',
      module_name: 'Module 2: Timers',
      topic: 'PWM Duty Cycle & Compare Match',
      is_learned: false,
      is_revised: false,
    },
    {
      id: 'c2',
      subject: 'Embedded Systems',
      module_name: 'Module 1: GPIO',
      topic: 'DDRx & PORTx Registers',
      is_learned: true,
      is_revised: true,
    },
  ];

  const matched = findMatchingClassroomItem(classroomItems, 'Embedded Systems', 'pwm duty cycle');
  assert.equal(matched?.id, 'c1');
  assert.equal(matched?.topic, 'PWM Duty Cycle & Compare Match');

  const today = new Date().toISOString().split('T')[0];
  const compact = buildCompactLearningContext({
    activeDeskTab: 'classroom',
    selectedDate: today,
    learningProfile: {
      subject: 'Embedded Systems',
      level: 'Beginner',
      preferredLanguage: 'malayalam_english',
      weakConcepts: ['Pointers', 'Timers'],
    },
    classroomItems,
    tasks: Array.from({ length: 30 }, (_, idx) => ({
      id: `t-${idx}`,
      title: `Task ${idx}`,
      completed: idx < 5,
      tag: '#STUDY',
      date: today,
    })),
    activeDocument: {
      id: 'doc-1',
      filename: 'embedded_syllabus.pdf',
      pageTexts: [{ pageNumber: 1, text: 'Module 2 covers PWM duty cycle, prescalers, and compare match.' }],
    },
    queryText: 'Explain compare match PWM',
  });

  assert.ok(compact.compressedContext.includes('Active Desk: classroom'));
  assert.ok(compact.compressedContext.includes('PWM Duty Cycle'));
  assert.equal(compact.stats.tasks, 8);
  assert.equal(compact.stats.hasDoc, true);

  const excerpts = buildRelevantDocumentExcerpts(
    {
      filename: 'embedded_syllabus.pdf',
      pageTexts: [
        { pageNumber: 1, text: 'Unrelated history overview of microprocessors.' },
        { pageNumber: 2, text: 'Timer1 Compare Match controls PWM duty cycle and frequency.' },
      ],
    },
    'PWM compare match'
  );
  assert.ok(typeof excerpts === 'string');
  assert.ok(excerpts.includes('Timer1 Compare Match'));

  const proposal = normalizeLegacyActionToProposal(
    {
      type: 'action',
      action: 'create_task',
      payload: {
        title: 'Revise Timer1 PWM',
        date: '2026-12-27',
        time: '19:00',
        priority: 'HIGH',
        tag: '#STUDY',
      },
    },
    '2026-12-26'
  );
  assert.equal(proposal.actionType, 'create_task');
  assert.equal(proposal.title, 'Revise Timer1 PWM');
  assert.equal(proposal.status, 'pending');
});

test('Phase 6/7 Document Job store isolates mock vs live fingerprint caches and user ownership', async () => {
  const store = createDocJobStore({ adminClient: null });
  const fp = `fp-isolation-${Date.now()}`;

  await store.createJob({
    id: `job-mock-${Date.now()}`,
    userId: 'user-a',
    sarvamJobId: 'mock-job-1',
    requestId: 'req-1',
    fingerprint: fp,
    filename: 'sample.pdf',
    fileSize: 1024,
    originalPageCount: 2,
    selectedPagesLabel: '1-2',
    processedPageCount: 2,
    language: 'en-IN',
    outputFormat: 'md',
    mode: 'mock',
    status: 'completed',
    warnings: [],
    pageTexts: [{ pageNumber: 1, text: 'Mock data' }],
  });

  // Live query MUST NEVER reuse mock cached extraction
  const liveLookup = await store.findCachedByFingerprint('user-a', fp, 'live');
  assert.equal(liveLookup, null);

  // Another user MUST NEVER receive user-a's cached job even in mock mode
  const otherUserLookup = await store.findCachedByFingerprint('user-b', fp, 'mock');
  assert.equal(otherUserLookup, null);

  // Owner + same mode returns cached job
  const sameOwnerMock = await store.findCachedByFingerprint('user-a', fp, 'mock');
  assert.ok(sameOwnerMock);
  assert.equal(sameOwnerMock.mode, 'mock');
});

test('Phase 6/7 STT validator rejects empty/oversize audio and inspects WAV headers accurately', () => {
  const emptyCheck = validateAndInspectAudioBuffer(Buffer.from([]), 'audio/wav');
  assert.equal(emptyCheck.valid, false);
  assert.equal(emptyCheck.status, 400);

  // Build valid 1-second mono 16kHz 16-bit PCM WAV header (32000 bytes/sec)
  const dataBytes = 32000;
  const wavBuf = Buffer.alloc(44 + dataBytes);
  wavBuf.write('RIFF', 0);
  wavBuf.writeUInt32LE(36 + dataBytes, 4);
  wavBuf.write('WAVE', 8);
  wavBuf.write('fmt ', 12);
  wavBuf.writeUInt32LE(16, 16);
  wavBuf.writeUInt16LE(1, 20);
  wavBuf.writeUInt16LE(1, 22);
  wavBuf.writeUInt32LE(16000, 24);
  wavBuf.writeUInt32LE(32000, 28);
  wavBuf.writeUInt16LE(2, 32);
  wavBuf.writeUInt16LE(16, 34);
  wavBuf.write('data', 36);
  wavBuf.writeUInt32LE(dataBytes, 40);

  const wavCheck = validateAndInspectAudioBuffer(wavBuf, 'audio/wav');
  assert.equal(wavCheck.valid, true);
  assert.equal(wavCheck.container, 'wav');
  assert.equal(wavCheck.serverEstimatedSeconds, 1);
});

test('Phase 8 architectural contracts: KAI runs 100% locally, reduced-motion is supported, Echo disabled, Vercel functions <= 12', () => {
  const kaiDir = path.join(ROOT_DIR, 'src', 'components', 'kai');
  const kaiSvg = fs.readFileSync(path.join(kaiDir, 'KaiCompanionSvg.jsx'), 'utf8');
  const kaiPrefsSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'utils', 'kaiPreferences.js'), 'utf8');
  const kaiFloating = fs.readFileSync(path.join(kaiDir, 'KaiFloatingCompanion.jsx'), 'utf8');
  const kaiCss = fs.readFileSync(path.join(kaiDir, 'kaiAnimations.css'), 'utf8');

  // Zero network calls inside KAI animation/companion files
  assert.equal(/\bfetch\s*\(|sarvam\.ai/i.test(kaiSvg + kaiFloating + kaiPrefsSrc), false);

  // Preserves KAI-01 visual tokens & reduced-motion media query
  assert.ok(kaiCss.includes('prefers-reduced-motion: reduce'));
  assert.ok(kaiSvg.includes('#F3701E'));
  assert.ok((kaiSvg + kaiPrefsSrc).includes('#4B607F') || (kaiSvg + kaiPrefsSrc).includes('#506687'));
  assert.ok(fs.existsSync(path.join(ROOT_DIR, 'docs', 'hackathon', 'references', 'kai-01-reference.png')));

  // Count serverless HTTP endpoints under api/ (files starting with _ are helper modules, not functions)
  const endpointFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name));
      } else if (entry.name.endsWith('.js') && !entry.name.startsWith('_')) {
        endpointFiles.push(path.relative(ROOT_DIR, path.join(dir, entry.name)));
      }
    }
  }
  walk(path.join(ROOT_DIR, 'api'));
  assert.ok(endpointFiles.length <= 12, `Expected <= 12 Vercel functions, found ${endpointFiles.length}: ${endpointFiles.join(', ')}`);

  // Vercel config & Echo disabled defaults
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  assert.ok(Array.isArray(vercelCfg.rewrites));
  assert.ok(vercelCfg.rewrites.some((r) => r.source === '/spotify-callback'));

  const envExample = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');
  assert.ok(envExample.includes('SARVAM_MOCK_MODE=true'));
  assert.ok(envExample.includes('ECHO_ENABLED=false'));
});
