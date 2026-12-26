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
  assertDbOk,
  computeStableGoogleEventId,
  ensureValidAccessToken,
  exchangeCodeForGoogleTokens,
  flushPendingOutbox,
  normalizeTaskTime,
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

    const { data: conn, error: connErr } = await adminClient
      .from('google_calendar_connections')
      .select('*')
      .eq('user_id', ownerId)
      .eq('channel_id', googChannelId)
      .maybeSingle();
    if (connErr) {
      return res.status(500).json({ error: connErr.message });
    }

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

      const { data: existingConn, error: existingConnErr } = await adminClient
        .from('google_calendar_connections')
        .select('encrypted_refresh_token, google_email, sync_token, channel_id, channel_resource_id')
        .eq('user_id', verified.userId)
        .maybeSingle();
      if (existingConnErr) throw new Error(existingConnErr.message);

      const refreshPlain = tokens.refreshToken;
      if (!refreshPlain && !existingConn?.encrypted_refresh_token) {
        return res.status(400).json({
          error: 'Google did not issue a refresh token. Please reconnect with offline consent.',
        });
      }

      const prevEmail = String(existingConn?.google_email || '').trim().toLowerCase();
      const nextEmail = String(tokens.googleEmail || '').trim().toLowerCase();
      const accountSwitched = Boolean(prevEmail && nextEmail && prevEmail !== nextEmail);

      if (accountSwitched) {
        assertDbOk(
          await adminClient.from('google_calendar_outbox').delete().eq('user_id', verified.userId),
          'Clear prior Google account outbox on switch'
        );
        assertDbOk(
          await adminClient.from('google_calendar_sync_links').delete().eq('user_id', verified.userId),
          'Clear prior Google account sync links on switch'
        );
        assertDbOk(
          await adminClient.from('google_calendar_events').delete().eq('user_id', verified.userId),
          'Clear prior Google account cached events on switch'
        );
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
        sync_token: accountSwitched ? null : existingConn?.sync_token || null,
        ...(accountSwitched
          ? {
              channel_id: null,
              channel_resource_id: null,
              channel_token: null,
              channel_expiration: null,
            }
          : {}),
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
    const [connRes, eventsRes, outboxRes, conflictsRes] = await Promise.all([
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

    const firstErr = connRes.error || eventsRes.error || outboxRes.error || conflictsRes.error;
    if (firstErr) {
      return res.status(500).json({ error: firstErr.message || 'Failed to read Google Calendar sync status.' });
    }

    const serverConfigured = Boolean(
      (env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID) && env.GOOGLE_CLIENT_SECRET
    );

    return res.status(200).json({
      serverConfigured,
      connection: connRes.data || { status: 'disconnected' },
      events: eventsRes.data || [],
      pendingOutboxCount: outboxRes.count || 0,
      conflicts: conflictsRes.data || [],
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

  // Durable pre-delete capture: runs BEFORE local tasks are deleted so FK ON DELETE SET NULL cannot lose Google event IDs
  if (action === 'queue_delete') {
    const body = parseBody(req) || {};
    const ids = Array.isArray(body.taskIds)
      ? body.taskIds.map((x) => String(x || '').trim()).filter(Boolean)
      : body.taskId
      ? [String(body.taskId).trim()]
      : [];

    if (ids.length === 0) {
      return res.status(200).json({ ok: true, queued: 0 });
    }

    const ownedTasks = assertDbOk(
      await adminClient
        .from('tasks')
        .select('id, sync_revision')
        .eq('user_id', userId)
        .in('id', ids),
      'Verify task ownership before queueing delete'
    );
    const ownedSet = new Set((ownedTasks || []).map((t) => t.id));
    const links = assertDbOk(
      await adminClient
        .from('google_calendar_sync_links')
        .select('*')
        .eq('user_id', userId)
        .in('task_id', ids),
      'Fetch sync links before local task deletion'
    );

    const nowIso = new Date().toISOString();
    const outboxRows = [];
    const linkIdsToMark = [];
    for (const lnk of links || []) {
      if (ownedTasks.length > 0 && !ownedSet.has(lnk.task_id)) continue;
      linkIdsToMark.push(lnk.id);
      const rev =
        Number(ownedTasks.find((t) => t.id === lnk.task_id)?.sync_revision || lnk.sync_revision || 0) + 1;
      outboxRows.push({
        user_id: userId,
        task_id: lnk.task_id,
        google_event_id: lnk.google_event_id,
        task_revision: rev,
        operation: 'delete',
        payload: {
          task: { id: lnk.task_id, google_event_id: lnk.google_event_id },
          link: {
            google_event_id: lnk.google_event_id,
            is_kairo_managed: lnk.is_kairo_managed !== false,
          },
        },
        attempt_count: 0,
        next_retry_at: nowIso,
        last_error: null,
        status: 'pending',
        updated_at: nowIso,
      });
    }

    if (linkIdsToMark.length > 0) {
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .update({
            sync_status: 'pending_delete',
            conflict_payload: null,
            updated_at: nowIso,
          })
          .eq('user_id', userId)
          .in('id', linkIdsToMark),
        'Mark sync links pending_delete'
      );
    }
    if (outboxRows.length > 0) {
      assertDbOk(
        await adminClient
          .from('google_calendar_outbox')
          .upsert(outboxRows, { onConflict: 'user_id,task_id' }),
        'Queue durable delete outbox items'
      );
    }

    return res.status(200).json({
      ok: true,
      queued: outboxRows.length,
      links: outboxRows.map((r) => ({ taskId: r.task_id, googleEventId: r.google_event_id })),
    });
  }

  if (!conn || conn.status === 'disconnected') {
    return res.status(400).json({
      error: 'Google Calendar is not connected for this account.',
      code: 'NOT_CONNECTED',
    });
  }

  const queueOutboxForTasks = async ({ items, operation, errorMsg }) => {
    const nowIso = new Date().toISOString();
    const retryIso = new Date(Date.now() + 30_000).toISOString();
    const rows = items.map(({ task: t, explicitLink: lnk, revision }) => ({
      user_id: userId,
      task_id: t.id,
      google_event_id: lnk?.google_event_id || t.google_event_id || null,
      task_revision: Number(revision || t.sync_revision || 1),
      operation,
      payload: {
        task: t,
        ...(lnk ? { link: lnk } : {}),
      },
      attempt_count: 1,
      next_retry_at: retryIso,
      last_error: errorMsg || 'Temporary sync failure.',
      status: 'pending',
      updated_at: nowIso,
    }));
    if (rows.length > 0) {
      assertDbOk(
        await adminClient
          .from('google_calendar_outbox')
          .upsert(rows, { onConflict: 'user_id,task_id' }),
        'Persist failed mutation into Google Calendar outbox'
      );
    }
  };

  let accessToken = null;
  let tokenErr = null;
  try {
    accessToken = await ensureValidAccessToken({ connection: conn, adminClient, env, fetchFn });
  } catch (err) {
    tokenErr = err;
  }

  // Allow push_task / push_tasks / delete_task to queue durably in outbox even when token requires reconnect
  if (tokenErr && action !== 'push_task' && action !== 'push_tasks' && action !== 'delete_task') {
    return res.status(tokenErr?.status || 401).json({
      error: tokenErr.message,
      code: tokenErr.code || 'RECONNECT_REQUIRED',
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

  if (action === 'push_task' || action === 'push_tasks' || action === 'delete_task') {
    const body = parseBody(req) || {};
    const op = action === 'delete_task' ? 'delete' : 'upsert';
    const timeZone = String(body.timeZone || 'UTC');
    const rawItems = Array.isArray(body.tasks)
      ? body.tasks
      : body.task
      ? [body.task]
      : Array.isArray(body.taskIds)
      ? body.taskIds.map((id) => ({ id }))
      : [];

    const validItems = rawItems.filter((t) => t && t.id);
    if (validItems.length === 0) {
      return res.status(400).json({ error: 'Missing synchronized task payload.' });
    }

    if (op === 'upsert') {
      const ids = validItems.map((t) => String(t.id));
      const dbTasks = assertDbOk(
        await adminClient
          .from('tasks')
          .select('*')
          .eq('user_id', userId)
          .in('id', ids),
        'Verify task ownership and Google sync opt-in'
      );
      const dbMap = new Map((dbTasks || []).map((t) => [t.id, t]));
      const existingLinks = assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .select('*')
          .eq('user_id', userId)
          .in('task_id', ids),
        'Inspect existing sync links for tasks'
      );
      const linkMap = new Map((existingLinks || []).map((l) => [l.task_id, l]));

      const results = [];
      let queuedCount = 0;
      let reconnectRequired = false;

      for (const rawTask of validItems) {
        const dbTask = dbMap.get(rawTask.id);
        if (!dbTask) {
          return res.status(403).json({
            error: 'Unauthorized or missing task for Google Calendar sync.',
            code: 'TASK_OWNERSHIP_REQUIRED',
          });
        }

        const existingLink = linkMap.get(dbTask.id) || null;
        // Enforce server-side sync_to_google opt-in check: if unchecked, delete/unlink any existing synced event instead of upserting!
        const effectiveOp = dbTask.sync_to_google === true ? 'upsert' : existingLink ? 'delete' : null;
        if (!effectiveOp) {
          results.push({ id: dbTask.id, ok: true, skipped: true, reason: 'sync_to_google is disabled' });
          continue;
        }

        if (tokenErr) {
          await queueOutboxForTasks({
            items: [
              {
                task: dbTask,
                explicitLink: existingLink
                  ? {
                      google_event_id: existingLink.google_event_id,
                      is_kairo_managed: existingLink.is_kairo_managed !== false,
                    }
                  : { google_event_id: computeStableGoogleEventId(userId, dbTask.id), is_kairo_managed: true },
                revision: dbTask.sync_revision || 1,
              },
            ],
            operation: effectiveOp,
            errorMsg: tokenErr.message,
          });
          queuedCount += 1;
          reconnectRequired = tokenErr.code === 'RECONNECT_REQUIRED';
          results.push({ id: dbTask.id, queued: true });
          continue;
        }

        try {
          const pushRes = await pushSingleTaskToGoogle({
            userId,
            task: dbTask,
            operation: effectiveOp,
            explicitLink: existingLink,
            taskRevision: dbTask.sync_revision || 1,
            calendarId: conn.calendar_id || 'primary',
            accessToken,
            adminClient,
            fetchFn,
            timeZone,
          });
          assertDbOk(
            await adminClient
              .from('google_calendar_outbox')
              .delete()
              .eq('user_id', userId)
              .eq('task_id', dbTask.id),
            'Clear superseded outbox row after direct push'
          );
          results.push({ id: dbTask.id, ok: true, result: pushRes });
        } catch (err) {
          await queueOutboxForTasks({
            items: [
              {
                task: dbTask,
                explicitLink: existingLink,
                revision: dbTask.sync_revision || 1,
              },
            ],
            operation: effectiveOp,
            errorMsg: err?.message,
          });
          queuedCount += 1;
          results.push({ id: dbTask.id, queued: true, error: err?.message });
        }
      }

      if (queuedCount > 0) {
        return res.status(202).json({
          queued: true,
          queuedCount,
          reconnectRequired,
          results,
          error: tokenErr?.message || 'Queued for automatic background retry.',
        });
      }

      return res.status(200).json({
        ok: true,
        result: action === 'push_task' ? results[0]?.result || results[0] : undefined,
        results,
      });
    }

    // op === 'delete'
    const delIds = validItems.map((t) => String(t.id));
    const [linksByTask, outboxDeletes] = await Promise.all([
      adminClient.from('google_calendar_sync_links').select('*').eq('user_id', userId).in('task_id', delIds),
      adminClient.from('google_calendar_outbox').select('*').eq('user_id', userId).in('task_id', delIds),
    ]);
    const linksData = assertDbOk(linksByTask, 'Fetch sync links for delete_task') || [];
    const outboxData = assertDbOk(outboxDeletes, 'Fetch outbox items for delete_task') || [];
    const linkByTaskMap = new Map(linksData.map((l) => [l.task_id, l]));
    const outboxByTaskMap = new Map(outboxData.map((o) => [o.task_id, o]));

    const results = [];
    let queuedCount = 0;

    for (const rawTask of validItems) {
      const lnk = linkByTaskMap.get(rawTask.id);
      const outboxItem = outboxByTaskMap.get(rawTask.id);
      const explicitLink = lnk
        ? { google_event_id: lnk.google_event_id, is_kairo_managed: lnk.is_kairo_managed !== false }
        : outboxItem?.payload?.link ||
          (outboxItem?.google_event_id
            ? {
                google_event_id: outboxItem.google_event_id,
                is_kairo_managed: outboxItem.payload?.is_kairo_managed !== false,
              }
            : rawTask.google_event_id
            ? { google_event_id: rawTask.google_event_id, is_kairo_managed: true }
            : null);

      if (tokenErr) {
        if (explicitLink?.google_event_id) {
          await queueOutboxForTasks({
            items: [{ task: rawTask, explicitLink, revision: rawTask.sync_revision || 1 }],
            operation: 'delete',
            errorMsg: tokenErr.message,
          });
          queuedCount += 1;
          results.push({ id: rawTask.id, queued: true });
        } else {
          results.push({ id: rawTask.id, ok: true, skipped: true });
        }
        continue;
      }

      try {
        const pushRes = await pushSingleTaskToGoogle({
          userId,
          task: rawTask,
          operation: 'delete',
          explicitLink,
          calendarId: conn.calendar_id || 'primary',
          accessToken,
          adminClient,
          fetchFn,
          timeZone,
        });
        assertDbOk(
          await adminClient
            .from('google_calendar_outbox')
            .delete()
            .eq('user_id', userId)
            .eq('task_id', rawTask.id),
          'Clear outbox after confirmed delete'
        );
        results.push({ id: rawTask.id, ok: true, result: pushRes });
      } catch (err) {
        await queueOutboxForTasks({
          items: [{ task: rawTask, explicitLink, revision: rawTask.sync_revision || 1 }],
          operation: 'delete',
          errorMsg: err?.message,
        });
        queuedCount += 1;
        results.push({ id: rawTask.id, queued: true, error: err?.message });
      }
    }

    if (queuedCount > 0) {
      return res.status(202).json({
        queued: true,
        queuedCount,
        reconnectRequired: tokenErr?.code === 'RECONNECT_REQUIRED',
        results,
        error: tokenErr?.message || 'Delete queued for automatic background retry.',
      });
    }

    return res.status(200).json({
      ok: true,
      result: validItems.length === 1 ? results[0]?.result || results[0] : undefined,
      results,
    });
  }

  if (action === 'resolve_conflict') {
    const body = parseBody(req) || {};
    const linkId = String(body.linkId || '').trim();
    const resolution = body.resolution === 'keep_google' ? 'keep_google' : 'keep_kairo';

    const link = assertDbOk(
      await adminClient
        .from('google_calendar_sync_links')
        .select('*')
        .eq('id', linkId)
        .eq('user_id', userId)
        .maybeSingle(),
      'Fetch sync conflict record'
    );
    if (!link) return res.status(404).json({ error: 'Sync conflict record not found.' });

    const deletedRemotely = Boolean(link.conflict_payload?.deletedRemotely);

    if (resolution === 'keep_google') {
      if (deletedRemotely) {
        if (link.task_id) {
          assertDbOk(
            await adminClient.from('tasks').delete().eq('id', link.task_id).eq('user_id', userId),
            'Delete local task when accepting remote Google deletion'
          );
          assertDbOk(
            await adminClient
              .from('google_calendar_outbox')
              .delete()
              .eq('user_id', userId)
              .eq('task_id', link.task_id),
            'Clear outbox when accepting remote Google deletion'
          );
        }
        assertDbOk(
          await adminClient
            .from('google_calendar_events')
            .delete()
            .eq('user_id', userId)
            .eq('google_event_id', link.google_event_id),
          'Delete cached event when accepting remote deletion'
        );
        assertDbOk(
          await adminClient
            .from('google_calendar_sync_links')
            .delete()
            .eq('id', link.id)
            .eq('user_id', userId),
          'Delete sync link when accepting remote deletion'
        );
        return res.status(200).json({ ok: true, resolution: 'keep_google', deletedLocally: true });
      }

      const g = link.conflict_payload?.google || {};
      const nextTime = normalizeTaskTime(g.start_time);
      const nextNotes = g.description !== undefined ? String(g.description || '') : '';
      const nextRev = Number(link.sync_revision || 1) + 1;
      if (link.task_id && g.title) {
        assertDbOk(
          await adminClient
            .from('tasks')
            .update({
              title: g.title,
              date: g.event_date,
              time: nextTime,
              notes: nextNotes,
              sync_revision: nextRev,
            })
            .eq('id', link.task_id)
            .eq('user_id', userId),
          'Apply keep_google conflict resolution to task'
        );
        assertDbOk(
          await adminClient
            .from('google_calendar_outbox')
            .delete()
            .eq('user_id', userId)
            .eq('task_id', link.task_id),
          'Clear outbox after keep_google resolution'
        );
      }
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .update({
            sync_status: 'synced',
            sync_revision: nextRev,
            last_synced_title: g.title || link.last_synced_title,
            last_synced_date: g.event_date || link.last_synced_date,
            last_synced_start_time: nextTime,
            last_synced_notes: nextNotes,
            conflict_payload: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', link.id)
          .eq('user_id', userId),
        'Update sync link after keep_google resolution'
      );
      return res.status(200).json({ ok: true, resolution: 'keep_google' });
    }

    // keep_kairo: force overwrite remote Google event cleanly (or recreate if deleted remotely)
    const taskRow = assertDbOk(
      await adminClient
        .from('tasks')
        .select('*')
        .eq('id', link.task_id)
        .eq('user_id', userId)
        .maybeSingle(),
      'Fetch linked task for keep_kairo resolution'
    );
    if (!taskRow) return res.status(404).json({ error: 'Linked KAIRO task not found.' });

    if (deletedRemotely) {
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .delete()
          .eq('id', link.id)
          .eq('user_id', userId),
        'Clear dead sync link before re-creating remotely deleted event'
      );
    } else {
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .update({ google_etag: null })
          .eq('id', link.id)
          .eq('user_id', userId),
        'Clear ETag before force overwrite'
      );
    }

    const pushed = await pushSingleTaskToGoogle({
      userId,
      task: taskRow,
      operation: 'upsert',
      taskRevision: Number(taskRow.sync_revision || link.sync_revision || 1) + 1,
      calendarId: conn.calendar_id || 'primary',
      accessToken,
      adminClient,
      fetchFn,
      timeZone: String(body.timeZone || 'UTC'),
    });
    assertDbOk(
      await adminClient
        .from('google_calendar_outbox')
        .delete()
        .eq('user_id', userId)
        .eq('task_id', taskRow.id),
      'Clear outbox after keep_kairo resolution'
    );
    return res.status(200).json({ ok: true, resolution: 'keep_kairo', pushed });
  }

  return res.status(400).json({ error: `Unknown Google Calendar action: ${action}` });
}
