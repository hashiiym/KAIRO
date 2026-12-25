import crypto from 'node:crypto';
import {
  extractBearerToken,
  generateEchoToken,
  getServiceSupabase,
  hashEchoToken,
  isEchoHardwareEnabled,
} from './_shared.js';

async function authenticateUserJwt(req, adminClient) {
  const jwt = extractBearerToken(req);
  if (!jwt) return { error: 'Authentication required. Sign in to manage Echo devices.', status: 401 };
  const { data, error } = await adminClient.auth.getUser(jwt);
  if (error || !data?.user?.id) {
    return { error: 'Invalid or expired session token.', status: 401 };
  }
  return { user: data.user };
}

function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  if (Buffer.isBuffer(req._rawBuffer)) {
    try {
      return JSON.parse(req._rawBuffer.toString('utf8'));
    } catch {
      return null;
    }
  }
  return {};
}

export default async function handler(req, res, deps = {}) {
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
      error:
        'Echo backend not configured yet: missing SUPABASE_URL/VITE_SUPABASE_URL or server-only SUPABASE_SERVICE_ROLE_KEY.',
    });
  }

  const auth = await authenticateUserJwt(req, adminClient);
  if (auth.error) {
    return res.status(auth.status).json({ error: auth.error });
  }
  const userId = auth.user.id;

  try {
    if (req.method === 'GET') {
      const [{ data: devices, error: devErr }, { data: creds }] = await Promise.all([
        adminClient
          .from('echo_devices')
          .select(
            'id, user_id, device_name, device_identifier, is_active, received_count, last_seen_at, last_sync_at, created_at, revoked_at'
          )
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        adminClient
          .from('echo_device_credentials')
          .select('device_id, token_prefix, rotated_at')
          .eq('user_id', userId),
      ]);

      if (devErr) {
        return res.status(500).json({ error: `Unable to fetch devices: ${devErr.message}` });
      }

      const prefixMap = new Map((creds || []).map((c) => [c.device_id, c]));
      const enriched = (devices || []).map((d) => {
        const meta = prefixMap.get(d.id);
        return {
          ...d,
          token_prefix: meta?.token_prefix || 'kairo_echo_••••',
          rotated_at: meta?.rotated_at || null,
        };
      });

      return res.status(200).json({ devices: enriched });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody(req);
      if (!body) return res.status(400).json({ error: 'Invalid JSON request payload' });

      const deviceName = String(body.device_name || '').trim().slice(0, 64);
      const customIdentifier = String(body.device_identifier || '')
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 48);

      if (!deviceName) {
        return res.status(400).json({ error: 'Device name is required.' });
      }

      const deviceIdentifier =
        customIdentifier || `echo-${crypto.randomBytes(4).toString('hex')}`;
      const rawToken = generateEchoToken();
      const tokenHash = hashEchoToken(rawToken);
      const tokenPrefix = rawToken.slice(0, 17) + '••••';

      const { data: createdDevice, error: createErr } = await adminClient
        .from('echo_devices')
        .insert([
          {
            user_id: userId,
            device_name: deviceName,
            device_identifier: deviceIdentifier,
            is_active: true,
          },
        ])
        .select(
          'id, user_id, device_name, device_identifier, is_active, received_count, last_seen_at, last_sync_at, created_at, revoked_at'
        )
        .single();

      if (createErr || !createdDevice) {
        return res.status(400).json({
          error: createErr?.message || 'Unable to register Echo device.',
        });
      }

      const { error: credErr } = await adminClient.from('echo_device_credentials').insert([
        {
          device_id: createdDevice.id,
          user_id: userId,
          token_prefix: tokenPrefix,
          credential_hash: tokenHash,
        },
      ]);

      if (credErr) {
        await adminClient.from('echo_devices').delete().eq('id', createdDevice.id).eq('user_id', userId);
        return res.status(500).json({ error: `Failed to store device credential: ${credErr.message}` });
      }

      return res.status(201).json({
        device: {
          ...createdDevice,
          token_prefix: tokenPrefix,
        },
        oneTimeToken: rawToken,
      });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody(req);
      if (!body || !body.device_id) {
        return res.status(400).json({ error: 'Missing device_id.' });
      }
      const { device_id: deviceId, action } = body;

      const { data: owned, error: findErr } = await adminClient
        .from('echo_devices')
        .select('*')
        .eq('id', deviceId)
        .eq('user_id', userId)
        .single();

      if (findErr || !owned) {
        return res.status(404).json({ error: 'Echo device not found.' });
      }

      if (action === 'rotate') {
        const rawToken = generateEchoToken();
        const tokenHash = hashEchoToken(rawToken);
        const tokenPrefix = rawToken.slice(0, 17) + '••••';
        const nowIso = new Date().toISOString();

        const { error: credErr } = await adminClient.from('echo_device_credentials').upsert(
          [
            {
              device_id: deviceId,
              user_id: userId,
              token_prefix: tokenPrefix,
              credential_hash: tokenHash,
              rotated_at: nowIso,
            },
          ],
          { onConflict: 'device_id' }
        );
        if (credErr) {
          return res.status(500).json({ error: `Failed to rotate credential: ${credErr.message}` });
        }

        const { data: updated } = await adminClient
          .from('echo_devices')
          .update({ is_active: true, revoked_at: null })
          .eq('id', deviceId)
          .eq('user_id', userId)
          .select('*')
          .single();

        return res.status(200).json({
          device: { ...(updated || owned), token_prefix: tokenPrefix, rotated_at: nowIso },
          oneTimeToken: rawToken,
        });
      }

      if (action === 'revoke' || action === 'reactivate') {
        const isRevoke = action === 'revoke';
        const { data: updated, error: updErr } = await adminClient
          .from('echo_devices')
          .update({
            is_active: !isRevoke,
            revoked_at: isRevoke ? new Date().toISOString() : null,
          })
          .eq('id', deviceId)
          .eq('user_id', userId)
          .select('*')
          .single();

        if (updErr) {
          return res.status(500).json({ error: updErr.message });
        }
        return res.status(200).json({ device: updated });
      }

      return res.status(400).json({ error: 'Unsupported device action.' });
    }

    if (req.method === 'DELETE') {
      const body = parseJsonBody(req) || {};
      const deviceId = body.device_id || req.query?.device_id;
      if (!deviceId) return res.status(400).json({ error: 'Missing device_id.' });

      const { error: delErr } = await adminClient
        .from('echo_devices')
        .delete()
        .eq('id', deviceId)
        .eq('user_id', userId);
      if (delErr) {
        return res.status(500).json({ error: delErr.message });
      }
      return res.status(200).json({ deleted: true, device_id: deviceId });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    console.error('Echo devices API error:', err?.message || err);
    return res.status(500).json({ error: 'Internal server error handling Echo devices.' });
  }
}
