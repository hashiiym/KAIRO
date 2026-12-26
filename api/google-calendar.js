import { enforceUserRateAndQuota, verifyAuthenticatedRequest } from './_authGuard.js';
import { getServiceSupabase } from './echo/_shared.js';
import {
  encryptSecretToken,
  generatePkcePair,
  signOAuthState,
  verifyOAuthState,
  verifyWebhookChannelToken,
} from './google-calendar/_crypto.js';
import {
  GOOGLE_CALENDAR_SCOPE,
  ensureValidAccessToken,
  exchangeCodeForGoogleTokens,
  flushPendingOutbox,
  pushSingleTaskToGoogle,
  registerOrRenewWatchChannel,
  revokeGoogleConnection,
  runIncrementalGooglePull,
} from './google-calendar/_sync.js';

function parseBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return {};
}

function getBaseOrigin(req, env = process.env) {
  const configured = String(env.APP_BASE_URL || env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (configured) {
    return configured.startsWith('http') ? configured.replace(/\/$/, '') : `https://${configured.replace(/\/$/, '')}`;
  }
  const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'openkairo.vercel.app').split(',')[0].trim();
  return `${proto}://${host}`;
}

export default async function handler(req, res, deps = {}) {
  const env = deps.env || process.env;
  const fetchFn = deps.fetchFn || fetch;
  const adminClient = deps.adminClient !== undefined ? deps.adminClient : getServiceSupabase();

  // 1. Google Calendar Push Webhook Notification (`X-Goog-Channel-ID` + `X-Goog-Channel-Token`)
  const googChannelId = req.headers?.['x-goog-channel-id'];
  const googChannelToken = req.headers?.['x-goog-channel-token'];
  if (req.method === 'POST' && googChannelId && googChannelToken) {
    if (!adminClient) return res.status(503).json({ error: 'Database unavailable.' });
    const ownerId = verifyWebhookChannelToken(googChannelToken, googChannelId, env);
    if (!ownerId) {
      return res.status(401).json({ error: 'Invalid Google webhook channel token.' });
    }

    const { data: conn } = await adminClient
      .from('google_calendar_connections')
      .select('*')
      .eq('user_id', ownerId)
      .eq('channel_id', googChannelId)
      .maybeSingle();

    if (!conn || conn.status !== 'connected') {
      return res.status(200).json({ ignored: true });
    }

    const resourceState = String(req.headers?.['x-goog-resource-state'] || '');
    if (resourceState === 'sync') {
      return res.status(200).json({ ack: 'sync' });
    }

    try {
      const accessToken = await ensureValidAccessToken({ connection: conn, adminClient, env, fetchFn });
      const pull = await runIncrementalGooglePull({ connection: conn, accessToken, adminClient, fetchFn });
      return res.status(200).json({ ok: true, pull });
    } catch (err) {
      return res.status(err?.status === 401 ? 200 : 500).json({ ok: false, error: err.message });
    }
  }

  const action = String(req.query?.action || (parseBody(req)?.action ?? 'status')).trim();

  // 2. OAuth Callback GET redirect directly from Google OAuth 2.0 Web Server
  if (req.method === 'GET' && req.query?.code && req.query?.state) {
    if (!adminClient) return res.status(503).json({ error: 'Database unavailable.' });
    const verified = verifyOAuthState(String(req.query.state), env);
    if (!verified) {
      return res.status(400).json({ error: 'Invalid or expired OAuth state parameter.' });
    }

    const origin = getBaseOrigin(req, env);
    const redirectUri = `${origin}/api/google-calendar`;

    try {
      const tokens = await exchangeCodeForGoogleTokens({
        code: String(req.query.code),
        codeVerifier: verified.codeVerifier,
        redirectUri,
        env,
        fetchFn,
      });

      const { data: existingConn } = await adminClient
        .from('google_calendar_connections')
        .select('encrypted_refresh_token')
        .eq('user_id', verified.userId)
        .maybeSingle();

      const refreshPlain = tokens.refreshToken;
      if (!refreshPlain && !existingConn?.encrypted_refresh_token) {
        return res.status(400).json({
          error: 'Google did not issue a refresh token. Please reconnect with offline consent.',
        });
      }

      const nowIso = new Date().toISOString();
      const upsertRow = {
        user_id: verified.userId,
        google_email: tokens.googleEmail,
        calendar_id: 'primary',
        encrypted_refresh_token: refreshPlain
          ? encryptSecretToken(refreshPlain, env)
          : existingConn.encrypted_refresh_token,
        encrypted_access_token: encryptSecretToken(tokens.accessToken, env),
        access_token_expires_at: tokens.expiresAt,
        scope: tokens.scope,
        status: 'connected',
        last_error: null,
        updated_at: nowIso,
      };

      const { data: savedConn, error: saveErr } = await adminClient
        .from('google_calendar_connections')
        .upsert([upsertRow], { onConflict: 'user_id' })
        .select('*')
        .single();
      if (saveErr) throw new Error(saveErr.message);

      await runIncrementalGooglePull({
        connection: savedConn,
        accessToken: tokens.accessToken,
        adminClient,
        fetchFn,
      });

      await registerOrRenewWatchChannel({
        connection: savedConn,
        accessToken: tokens.accessToken,
        webhookUrl: redirectUri,
        adminClient,
        env,
        fetchFn,
      });

      const returnTarget = `${verified.origin || origin}/?gcal=connected`;
      res.setHeader('Location', returnTarget);
      return res.status(302).end();
    } catch (err) {
      const returnErr = `${verified.origin || origin}/?gcal_error=${encodeURIComponent(err.message || 'OAuth failed')}`;
      res.setHeader('Location', returnErr);
      return res.status(302).end();
    }
  }

  // 3. Periodic Cron Reconciliation + Webhook Renewal (authenticated with CRON_SECRET)
  if (action === 'cron_reconcile') {
    const cronSecret = String(env.CRON_SECRET || '').trim();
    const authHdr = String(req.headers?.authorization || '').trim();
    if (!cronSecret || authHdr !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: 'Unauthorized cron invocation.' });
    }
    if (!adminClient) return res.status(503).json({ error: 'Database unavailable.' });

    const { data: conns } = await adminClient
      .from('google_calendar_connections')
      .select('*')
      .eq('status', 'connected')
      .limit(100);

    const origin = getBaseOrigin(req, env);
    const webhookUrl = `${origin}/api/google-calendar`;
    let reconciled = 0;
    let renewed = 0;

    for (const conn of conns || []) {
      try {
        const token = await ensureValidAccessToken({ connection: conn, adminClient, env, fetchFn });
        await flushPendingOutbox({
          userId: conn.user_id,
          calendarId: conn.calendar_id || 'primary',
          accessToken: token,
          adminClient,
          fetchFn,
        });
        await runIncrementalGooglePull({ connection: conn, accessToken: token, adminClient, fetchFn });
        reconciled += 1;

        const expMs = conn.channel_expiration ? Date.parse(conn.channel_expiration) : 0;
        if (!conn.channel_id || !Number.isFinite(expMs) || expMs - Date.now() < 36 * 3600_000) {
          const watchRes = await registerOrRenewWatchChannel({
            connection: conn,
            accessToken: token,
            webhookUrl,
            adminClient,
            env,
            fetchFn,
          });
          if (watchRes.registered) renewed += 1;
        }
      } catch {}
    }

    return res.status(200).json({ ok: true, reconciled, renewed });
  }

  // 4. All interactive user endpoints strictly require verified Supabase JWT
  const auth = await verifyAuthenticatedRequest(req, { ...deps, adminClient });
  if (!auth.ok) {
    return res.status(auth.status || 401).json({ error: auth.error, code: 'AUTH_REQUIRED' });
  }
  const userId = auth.user.id;

  const quota = enforceUserRateAndQuota({
    userId,
    bucket: 'google_calendar',
    rpmLimit: Number(env.GCAL_USER_RPM_LIMIT) || 30,
    dailyLimit: Number(env.GCAL_USER_DAILY_LIMIT) || 300,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }

  if (!adminClient) {
    return res.status(503).json({ error: 'Server database configuration is missing.' });
  }

  // GET / POST status
  if (action === 'status' || (req.method === 'GET' && !action)) {
    const [{ data: conn }, { data: events }, { count: outboxCount }, { data: conflicts }] =
      await Promise.all([
        adminClient
          .from('google_calendar_connections')
          .select('google_email, calendar_id, status, last_error, last_synced_at, channel_expiration')
          .eq('user_id', userId)
          .maybeSingle(),
        adminClient
          .from('google_calendar_events')
          .select('*')
          .eq('user_id', userId)
          .order('event_date', { ascending: true }),
        adminClient
          .from('google_calendar_outbox')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('status', 'pending'),
        adminClient
          .from('google_calendar_sync_links')
          .select('id, task_id, google_event_id, conflict_payload, updated_at')
          .eq('user_id', userId)
          .eq('sync_status', 'conflict'),
      ]);

    const serverConfigured = Boolean(
      (env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID) && env.GOOGLE_CLIENT_SECRET
    );

    return res.status(200).json({
      serverConfigured,
      connection: conn || { status: 'disconnected' },
      events: events || [],
      pendingOutboxCount: outboxCount || 0,
      conflicts: conflicts || [],
    });
  }

  // Start OAuth 2.0 Web Server Offline Authorization
  if (action === 'oauth_start') {
    const clientId = String(env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) {
      return res.status(503).json({
        error: 'Server-side Google OAuth is incomplete. Add GOOGLE_CLIENT_SECRET in server environment variables.',
        code: 'MISSING_GOOGLE_CLIENT_SECRET',
      });
    }

    const origin = getBaseOrigin(req, env);
    const redirectUri = `${origin}/api/google-calendar`;
    const { verifier, challenge } = generatePkcePair();
    const state = signOAuthState(
      {
        userId,
        codeVerifier: verifier,
        origin,
        exp: Date.now() + 10 * 60_000,
      },
      env
    );

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', GOOGLE_CALENDAR_SCOPE);
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('include_granted_scopes', 'true');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', state);

    return res.status(200).json({ authUrl: authUrl.toString(), redirectUri });
  }

  const { data: conn } = await adminClient
    .from('google_calendar_connections')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (action === 'disconnect') {
    if (!conn) return res.status(200).json({ ok: true, disconnected: true });
    let token = null;
    try {
      token = await ensureValidAccessToken({ connection: conn, adminClient, env, fetchFn });
    } catch {}
    await revokeGoogleConnection({ connection: conn, accessToken: token, adminClient, env, fetchFn });
    return res.status(200).json({ ok: true, disconnected: true });
  }

  if (!conn || conn.status === 'disconnected') {
    return res.status(400).json({
      error: 'Google Calendar is not connected for this account.',
      code: 'NOT_CONNECTED',
    });
  }

  let accessToken;
  try {
    accessToken = await ensureValidAccessToken({ connection: conn, adminClient, env, fetchFn });
  } catch (err) {
    return res.status(err?.status || 401).json({
      error: err.message,
      code: err.code || 'RECONNECT_REQUIRED',
    });
  }

  if (action === 'sync_now') {
    const body = parseBody(req) || {};
    const outbox = await flushPendingOutbox({
      userId,
      calendarId: conn.calendar_id || 'primary',
      accessToken,
      adminClient,
      fetchFn,
      timeZone: String(body.timeZone || 'UTC'),
    });
    const pull = await runIncrementalGooglePull({ connection: conn, accessToken, adminClient, fetchFn });
    return res.status(200).json({ ok: true, outbox, pull });
  }

  if (action === 'push_task' || action === 'delete_task') {
    const body = parseBody(req) || {};
    const task = body.task;
    if (!task?.id) {
      return res.status(400).json({ error: 'Missing synchronized task payload.' });
    }
    const op = action === 'delete_task' ? 'delete' : 'upsert';
    try {
      const pushRes = await pushSingleTaskToGoogle({
        userId,
        task,
        operation: op,
        calendarId: conn.calendar_id || 'primary',
        accessToken,
        adminClient,
        fetchFn,
        timeZone: String(body.timeZone || 'UTC'),
      });
      return res.status(200).json({ ok: true, result: pushRes });
    } catch (err) {
      // Preserve unsynced mutation safely in persistent outbox for automatic retry!
      await adminClient.from('google_calendar_outbox').insert([
        {
          user_id: userId,
          task_id: task.id,
          operation: op,
          payload: { task },
          attempt_count: 1,
          next_retry_at: new Date(Date.now() + 30_000).toISOString(),
          last_error: err?.message || 'Temporary push failure.',
          status: 'pending',
        },
      ]);
      return res.status(202).json({
        queued: true,
        error: err?.message || 'Queued for automatic background retry.',
      });
    }
  }

  if (action === 'resolve_conflict') {
    const body = parseBody(req) || {};
    const linkId = String(body.linkId || '').trim();
    const resolution = body.resolution === 'keep_google' ? 'keep_google' : 'keep_kairo';

    const { data: link } = await adminClient
      .from('google_calendar_sync_links')
      .select('*')
      .eq('id', linkId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!link) return res.status(404).json({ error: 'Sync conflict record not found.' });

    if (resolution === 'keep_google') {
      const g = link.conflict_payload?.google || {};
      if (link.task_id && g.title) {
        await adminClient
          .from('tasks')
          .update({
            title: g.title,
            date: g.event_date,
            ...(g.start_time ? { time: g.start_time } : {}),
            ...(g.description !== undefined ? { notes: g.description } : {}),
          })
          .eq('id', link.task_id)
          .eq('user_id', userId);
      }
      await adminClient
        .from('google_calendar_sync_links')
        .update({
          sync_status: 'synced',
          last_synced_title: g.title || link.last_synced_title,
          last_synced_date: g.event_date || link.last_synced_date,
          last_synced_start_time: g.start_time || link.last_synced_start_time,
          conflict_payload: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', link.id)
        .eq('user_id', userId);
      return res.status(200).json({ ok: true, resolution: 'keep_google' });
    }

    // keep_kairo: force overwrite remote Google event cleanly without ETag blocker
    const { data: taskRow } = await adminClient
      .from('tasks')
      .select('*')
      .eq('id', link.task_id)
      .eq('user_id', userId)
      .maybeSingle();
    if (!taskRow) return res.status(404).json({ error: 'Linked KAIRO task not found.' });

    await adminClient
      .from('google_calendar_sync_links')
      .update({ google_etag: null })
      .eq('id', link.id);
    const pushed = await pushSingleTaskToGoogle({
      userId,
      task: taskRow,
      operation: 'upsert',
      calendarId: conn.calendar_id || 'primary',
      accessToken,
      adminClient,
      fetchFn,
      timeZone: String(body.timeZone || 'UTC'),
    });
    return res.status(200).json({ ok: true, resolution: 'keep_kairo', pushed });
  }

  return res.status(400).json({ error: `Unknown Google Calendar action: ${action}` });
}
