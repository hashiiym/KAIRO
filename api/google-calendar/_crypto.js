import crypto from 'node:crypto';

function resolveKeyMaterial(env = process.env, purpose = 'enc') {
  const explicit = String(env.GOOGLE_TOKEN_ENCRYPTION_KEY || '').trim();
  if (explicit) {
    if (/^[0-9a-fA-F]{64}$/.test(explicit)) {
      return Buffer.from(explicit, 'hex');
    }
    return crypto.createHash('sha256').update(`${purpose}:${explicit}`).digest();
  }
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (clientSecret && serviceKey) {
    return crypto
      .createHash('sha256')
      .update(`${purpose}:${clientSecret}:${serviceKey.slice(0, 24)}`)
      .digest();
  }
  throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY or GOOGLE_CLIENT_SECRET must be configured on the server.');
}

export function encryptSecretToken(plainText, env = process.env) {
  if (!plainText || typeof plainText !== 'string') {
    throw new Error('Cannot encrypt empty OAuth token.');
  }
  const key = resolveKeyMaterial(env, 'token-aes');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecretToken(cipherPayload, env = process.env) {
  if (!cipherPayload || typeof cipherPayload !== 'string') return '';
  const parts = cipherPayload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted token format.');
  }
  const key = resolveKeyMaterial(env, 'token-aes');
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const encrypted = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function signOAuthState(payload, env = process.env) {
  const key = resolveKeyMaterial(env, 'oauth-state');
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(stateToken, env = process.env) {
  if (!stateToken || typeof stateToken !== 'string' || !stateToken.includes('.')) {
    return null;
  }
  const [encoded, providedSig] = stateToken.split('.');
  if (!encoded || !providedSig) return null;
  try {
    const key = resolveKeyMaterial(env, 'oauth-state');
    const expectedSig = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.userId || !parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function signWebhookChannelToken(userId, channelId, env = process.env) {
  const key = resolveKeyMaterial(env, 'gcal-webhook');
  const msg = `${userId}:${channelId}`;
  const sig = crypto.createHmac('sha256', key).update(msg).digest('hex').slice(0, 32);
  return `${userId}:${sig}`;
}

export function verifyWebhookChannelToken(tokenHeader, channelId, env = process.env) {
  if (!tokenHeader || !channelId || !tokenHeader.includes(':')) return null;
  const [userId] = tokenHeader.split(':');
  if (!userId) return null;
  const expected = signWebhookChannelToken(userId, channelId, env);
  const a = Buffer.from(tokenHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return userId;
}
