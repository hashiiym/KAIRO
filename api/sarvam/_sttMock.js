/**
 * Deterministic Mock Saaras v4 Speech-to-Text Generator (0 credits).
 * Traverses the exact same request validation, fingerprint cache & response normalization
 * pathways as live `POST https://api.sarvam.ai/speech-to-text`.
 */

export function generateMockSttResult({
  languagePref = 'en',
  simulateScenario = '',
  subjectHint = '',
} = {}) {
  const sim = String(simulateScenario || '').trim().toLowerCase();

  if (sim === 'timeout') {
    throw Object.assign(new Error('[MOCK] Sarvam STT request timed out after 24s.'), {
      status: 504,
      code: 'mock_timeout',
    });
  }
  if (sim === 'rate_limit') {
    throw Object.assign(new Error('[MOCK] Sarvam STT rate limit reached (429). Retry shortly.'), {
      status: 429,
      code: 'mock_rate_limit',
    });
  }
  if (sim === 'insufficient_credits') {
    throw Object.assign(
      new Error('[MOCK] Protected reserve threshold reached (402). Live STT blocked.'),
      { status: 402, code: 'mock_insufficient_credits' }
    );
  }
  if (sim === 'empty_speech') {
    return {
      request_id: `mock_stt_${Date.now()}`,
      transcript: '   ',
      language_code: null,
    };
  }

  const pref = String(languagePref || 'en').trim().toLowerCase();
  const subj = subjectHint ? `${subjectHint} ` : '';

  if (pref === 'ml' || sim === 'malayalam') {
    return {
      request_id: `mock_stt_${Date.now()}`,
      transcript: 'GPIO registers മലയാളത്തിൽ ഒരു ചെറിയ ഉദാഹരണത്തോടെ വിശദീകരിക്കാമോ?',
      language_code: 'ml-IN',
    };
  }

  if (pref === 'manglish' || sim === 'manglish') {
    return {
      request_id: `mock_stt_${Date.now()}`,
      transcript: 'Module 2-ലെ interrupt handling-നെക്കുറിച്ച് ഒരു practice question തരാമോ?',
      language_code: 'ml-IN',
    };
  }

  return {
    request_id: `mock_stt_${Date.now()}`,
    transcript: `Explain ${subj}pointers with a simple everyday example and create a revision task tomorrow at 7 PM.`.trim(),
    language_code: 'en-IN',
  };
}
