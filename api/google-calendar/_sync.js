import crypto from 'node:crypto';
import {
  decryptSecretToken,
  encryptSecretToken,
  signWebhookChannelToken,
} from './_crypto.js';

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';

export function assertDbOk(res, context = 'Database operation') {
  if (res?.error) {
    throw Object.assign(
      new Error(`${context}: ${res.error.message || JSON.stringify(res.error)}`),
      { status: 500, code: res.error.code || 'DB_ERROR', cause: res.error }
    );
  }
  return res?.data ?? null;
}

export function normalizeTaskTime(value) {
  const s = String(value || '').trim();
  return /^\d{2}:\d{2}$/.test(s) ? s : null;
}

export function computeStableGoogleEventId(userId, taskId) {
  const hashHex = crypto
    .createHash('sha256')
    .update(`${String(userId || '')}:${String(taskId || '')}`)
    .digest('hex')
    .slice(0, 40);
  // Google Calendar custom event IDs must use lowercase base32hex ([a-v0-9]) and length 5-1024
  return `kairo${hashHex}`;
}

export function buildGoogleEventFromTask(task, timeZone = 'UTC', { stableId = null } = {}) {
  const dateStr = String(task?.date || '').slice(0, 10);
  const startTime = normalizeTaskTime(task?.time);
  const isAllDay = !startTime;

  let start;
  let end;
  if (isAllDay) {
    const startDt = new Date(`${dateStr}T00:00:00Z`);
    const endDt = new Date(startDt.getTime() + 86400_000);
    start = { date: dateStr };
    end = { date: endDt.toISOString().slice(0, 10) };
  } else {
    const startIso = `${dateStr}T${startTime}:00`;
    const [hh, mm] = startTime.split(':').map(Number);
    const totalMins = hh * 60 + mm + 60;
    const endDayOffset = Math.floor(totalMins / 1440);
    const endHh = String(Math.floor((totalMins % 1440) / 60)).padStart(2, '0');
    const endMm = String(totalMins % 60).padStart(2, '0');
    const endDate =
      endDayOffset > 0
        ? new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + endDayOffset * 86400_000)
            .toISOString()
            .slice(0, 10)
        : dateStr;

    start = { dateTime: startIso, timeZone };
    end = { dateTime: `${endDate}T${endHh}:${endMm}:00`, timeZone };
  }

  return {
    ...(stableId ? { id: stableId } : {}),
    summary: String(task?.title || 'KAIRO Task').slice(0, 200),
    description: String(task?.notes || '').slice(0, 4000),
    start,
    end,
    status: 'confirmed',
    extendedProperties: {
      private: {
        kairoManaged: 'true',
        kairoTaskId: String(task?.id || ''),
        kairoTag: String(task?.tag || '#WORK'),
        kairoPriority: String(task?.priority || 'MEDIUM'),
      },
    },
  };
}

export function parseGoogleEventToLocal(evt) {
  if (!evt || !evt.id) return null;
  const startRaw = evt.start?.dateTime || evt.start?.date || '';
  const endRaw = evt.end?.dateTime || evt.end?.date || '';
  const dateStr = String(startRaw).slice(0, 10);
  const startTime = String(startRaw).includes('T') ? String(startRaw).slice(11, 16) : null;
  const endTime = String(endRaw).includes('T') ? String(endRaw).slice(11, 16) : null;
  const priv = evt.extendedProperties?.private || {};

  return {
    google_event_id: String(evt.id),
    title: String(evt.summary || '(Untitled Event)').slice(0, 240),
    event_date: /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : new Date().toISOString().slice(0, 10),
    start_time: startTime,
    end_time: endTime,
    description: String(evt.description || '').slice(0, 4000),
    location: String(evt.location || '').slice(0, 400),
    html_link: evt.htmlLink || null,
    etag: evt.etag || null,
    status: evt.status === 'cancelled' ? 'cancelled' : 'confirmed',
    is_kairo_managed: priv.kairoManaged === 'true',
    kairo_task_id: priv.kairoTaskId || null,
    google_updated_at: evt.updated || new Date().toISOString(),
  };
}

export async function exchangeCodeForGoogleTokens({
  code,
  codeVerifier,
  redirectUri,
  env = process.env,
  fetchFn = fetch,
}) {
  const clientId = String(env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('Server Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured.');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
  });

  const res = await fetchFn(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `Google token exchange failed (${res.status})`);
  }

  let googleEmail = null;
  try {
    const uRes = await fetchFn(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${json.access_token}` },
    });
    const uJson = await uRes.json().catch(() => ({}));
    if (uRes.ok && uJson.email) googleEmail = uJson.email;
  } catch {}

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token || null,
    expiresAt: new Date(Date.now() + (Number(json.expires_in) || 3600) * 1000).toISOString(),
    scope: json.scope || GOOGLE_CALENDAR_SCOPE,
    googleEmail,
  };
}

export async function ensureValidAccessToken({
  connection,
  adminClient,
  env = process.env,
  fetchFn = fetch,
}) {
  if (!connection || connection.status === 'disconnected' || connection.status === 'reconnect_required') {
    throw Object.assign(new Error('Google Calendar authorization required. Please reconnect your Google account.'), {
      code: 'RECONNECT_REQUIRED',
      status: 401,
    });
  }

  const expMs = connection.access_token_expires_at
    ? Date.parse(connection.access_token_expires_at)
    : 0;
  if (
    connection.encrypted_access_token &&
    Number.isFinite(expMs) &&
    expMs - Date.now() > 60_000
  ) {
    return decryptSecretToken(connection.encrypted_access_token, env);
  }

  const refreshToken = decryptSecretToken(connection.encrypted_refresh_token, env);
  const clientId = String(env.VITE_GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw Object.assign(new Error('Missing Google OAuth credentials for token refresh.'), {
      code: 'RECONNECT_REQUIRED',
      status: 401,
    });
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetchFn(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const json = await res.json().catch(() => ({}));

  if (!res.ok || !json.access_token) {
    const isRevoked =
      res.status === 400 ||
      res.status === 401 ||
      ['invalid_grant', 'unauthorized_client'].includes(json.error);

    if (adminClient && isRevoked) {
      assertDbOk(
        await adminClient
          .from('google_calendar_connections')
          .update({
            status: 'reconnect_required',
            last_error: json.error_description || json.error || 'Google authorization expired or revoked.',
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', connection.user_id),
        'Mark Google connection reconnect_required'
      );
    }

    throw Object.assign(
      new Error(
        isRevoked
          ? 'Google Calendar authorization expired or was revoked. Reconnect to resume syncing.'
          : json.error_description || `Google token refresh failed (${res.status})`
      ),
      {
        code: isRevoked ? 'RECONNECT_REQUIRED' : 'TRANSIENT_AUTH_ERROR',
        status: isRevoked ? 401 : 502,
      }
    );
  }

  const nextExpiresAt = new Date(
    Date.now() + (Number(json.expires_in) || 3600) * 1000
  ).toISOString();
  const encryptedAccess = encryptSecretToken(json.access_token, env);
  const encryptedRefresh = json.refresh_token
    ? encryptSecretToken(json.refresh_token, env)
    : connection.encrypted_refresh_token;

  if (adminClient) {
    assertDbOk(
      await adminClient
        .from('google_calendar_connections')
        .update({
          encrypted_access_token: encryptedAccess,
          encrypted_refresh_token: encryptedRefresh,
          access_token_expires_at: nextExpiresAt,
          status: 'connected',
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', connection.user_id),
      'Persist refreshed Google access token'
    );
  }

  return json.access_token;
}

export async function pushSingleTaskToGoogle({
  userId,
  task,
  operation = 'upsert',
  explicitLink = null,
  taskRevision = null,
  calendarId = 'primary',
  accessToken,
  adminClient,
  fetchFn = fetch,
  timeZone = 'UTC',
}) {
  let link = null;
  if (task?.id) {
    link = assertDbOk(
      await adminClient
        .from('google_calendar_sync_links')
        .select('*')
        .eq('user_id', userId)
        .eq('task_id', task.id)
        .maybeSingle(),
      'Lookup sync link by task_id'
    );
  }

  const fallbackGoogleEventId =
    link?.google_event_id ||
    explicitLink?.google_event_id ||
    task?.google_event_id ||
    null;

  if (!link && (explicitLink?.google_event_id || task?.google_event_id)) {
    link = assertDbOk(
      await adminClient
        .from('google_calendar_sync_links')
        .select('*')
        .eq('user_id', userId)
        .eq('calendar_id', calendarId)
        .eq('google_event_id', explicitLink?.google_event_id || task?.google_event_id)
        .maybeSingle(),
      'Lookup sync link by google_event_id'
    );
  }

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  if (operation === 'delete') {
    const targetGoogleEventId = link?.google_event_id || fallbackGoogleEventId;
    if (!targetGoogleEventId) {
      return { ok: true, skipped: true, reason: 'No linked Google event.' };
    }
    const isKairoManaged = link
      ? Boolean(link.is_kairo_managed)
      : explicitLink
      ? explicitLink.is_kairo_managed !== false
      : true;

    // Safety rule: never delete unrelated non-KAIRO-managed Google events unless explicitly linked & owned
    if (!isKairoManaged) {
      if (link?.id) {
        assertDbOk(
          await adminClient
            .from('google_calendar_sync_links')
            .delete()
            .eq('id', link.id)
            .eq('user_id', userId),
          'Unlink external Google event'
        );
      }
      return { ok: true, unlinkedOnly: true };
    }

    const delRes = await fetchFn(
      `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(targetGoogleEventId)}`,
      { method: 'DELETE', headers }
    );
    if (!delRes.ok && delRes.status !== 404 && delRes.status !== 410) {
      const errJson = await delRes.json().catch(() => ({}));
      throw Object.assign(new Error(errJson.error?.message || `Google event delete failed (${delRes.status})`), {
        status: delRes.status,
      });
    }

    assertDbOk(
      await adminClient
        .from('google_calendar_events')
        .delete()
        .eq('user_id', userId)
        .eq('google_event_id', targetGoogleEventId),
      'Delete cached Google event after remote confirm'
    );
    if (link?.id) {
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .delete()
          .eq('id', link.id)
          .eq('user_id', userId),
        'Delete sync link after remote confirm'
      );
    } else {
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .delete()
          .eq('user_id', userId)
          .eq('google_event_id', targetGoogleEventId),
        'Delete orphaned sync link after remote confirm'
      );
    }
    return { ok: true, deletedGoogleEventId: targetGoogleEventId };
  }

  const incomingRev = taskRevision != null ? Number(taskRevision) : Number(task?.sync_revision || 0) || null;
  if (incomingRev != null && link?.sync_revision != null && Number(link.sync_revision) > incomingRev) {
    return {
      ok: true,
      skippedStale: true,
      googleEventId: link.google_event_id,
      reason: 'Superseded by a newer synced task revision.',
    };
  }

  const stableId = !link?.google_event_id && task?.id ? computeStableGoogleEventId(userId, task.id) : null;
  if (!link && stableId) {
    link = assertDbOk(
      await adminClient
        .from('google_calendar_sync_links')
        .select('*')
        .eq('user_id', userId)
        .eq('calendar_id', calendarId)
        .eq('google_event_id', stableId)
        .maybeSingle(),
      'Lookup sync link by stable Google event ID'
    );
  }

  const eventPayload = buildGoogleEventFromTask(task, timeZone, {
    stableId: link?.google_event_id ? null : stableId,
  });
  let res;
  if (link?.google_event_id) {
    res = await fetchFn(
      `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(link.google_event_id)}`,
      {
        method: 'PUT',
        headers: link.google_etag ? { ...headers, 'If-Match': link.google_etag } : headers,
        body: JSON.stringify(eventPayload),
      }
    );
  } else {
    res = await fetchFn(
      `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(eventPayload),
      }
    );

    // Idempotent recovery: if concurrent retry hit HTTP 409 for our deterministic event ID, PUT the existing remote resource
    if (res.status === 409 && stableId) {
      const existingRes = await fetchFn(
        `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(stableId)}`,
        { method: 'GET', headers }
      );
      const existingEvt = existingRes.ok ? await existingRes.json().catch(() => null) : null;
      const putPayload = buildGoogleEventFromTask(task, timeZone);
      const putHeaders = existingEvt?.etag ? { ...headers, 'If-Match': existingEvt.etag } : headers;
      res = await fetchFn(
        `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(stableId)}`,
        {
          method: 'PUT',
          headers: putHeaders,
          body: JSON.stringify(putPayload),
        }
      );
    }
  }

  if (res.status === 412 && (link || stableId)) {
    const conflictEventId = link?.google_event_id || stableId;
    // ETag conflict: Google event was modified remotely since our last sync! Fetch remote version for explicit conflict review
    const remoteRes = await fetchFn(
      `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(conflictEventId)}`,
      { headers }
    );
    const remoteEvt = remoteRes.ok ? await remoteRes.json().catch(() => null) : null;
    const parsedRemote = parseGoogleEventToLocal(remoteEvt);
    const deletedRemotely =
      remoteRes.status === 404 ||
      remoteRes.status === 410 ||
      parsedRemote?.status === 'cancelled';

    if (link?.id) {
      assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .update({
            sync_status: 'conflict',
            conflict_payload: {
              detectedAt: new Date().toISOString(),
              deletedRemotely,
              kairo: {
                title: task.title,
                date: String(task.date || '').slice(0, 10),
                time: normalizeTaskTime(task.time),
                notes: task.notes || '',
              },
              google: deletedRemotely ? null : parsedRemote,
            },
            updated_at: new Date().toISOString(),
          })
          .eq('id', link.id)
          .eq('user_id', userId),
        'Record ETag conflict on sync link'
      );
    }

    return { ok: false, conflict: true, deletedRemotely, googleEventId: conflictEventId };
  }

  const savedEvt = await res.json().catch(() => null);
  if (!res.ok || !savedEvt?.id) {
    throw Object.assign(new Error(savedEvt?.error?.message || `Google event save failed (${res.status})`), {
      status: res.status,
    });
  }

  const parsed = parseGoogleEventToLocal(savedEvt);
  const nowIso = new Date().toISOString();
  const nextSyncRev = Math.max(Number(link?.sync_revision || 0) + 1, incomingRev || 1);

  assertDbOk(
    await adminClient.from('google_calendar_events').upsert(
      [
        {
          user_id: userId,
          calendar_id: calendarId,
          google_event_id: parsed.google_event_id,
          title: parsed.title,
          event_date: parsed.event_date,
          start_time: parsed.start_time,
          end_time: parsed.end_time,
          description: parsed.description,
          location: parsed.location,
          html_link: parsed.html_link,
          etag: parsed.etag,
          status: parsed.status,
          is_kairo_managed: true,
          google_updated_at: parsed.google_updated_at,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'user_id,calendar_id,google_event_id' }
    ),
    'Upsert Google Calendar cached event'
  );

  assertDbOk(
    await adminClient.from('google_calendar_sync_links').upsert(
      [
        {
          user_id: userId,
          calendar_id: calendarId,
          task_id: task.id,
          google_event_id: parsed.google_event_id,
          google_etag: parsed.etag,
          sync_origin: link?.sync_origin || 'kairo',
          is_kairo_managed: true,
          sync_status: 'synced',
          sync_revision: nextSyncRev,
          last_synced_title: task.title,
          last_synced_date: String(task.date || '').slice(0, 10),
          last_synced_start_time: normalizeTaskTime(task.time),
          last_synced_notes: task.notes || '',
          kairo_updated_at: nowIso,
          google_updated_at: parsed.google_updated_at,
          conflict_payload: null,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'user_id,calendar_id,google_event_id' }
    ),
    'Upsert Google Calendar sync link'
  );

  return { ok: true, googleEventId: parsed.google_event_id, etag: parsed.etag, syncRevision: nextSyncRev };
}

export async function flushPendingOutbox({
  userId,
  calendarId = 'primary',
  accessToken,
  adminClient,
  fetchFn = fetch,
  timeZone = 'UTC',
}) {
  const nowIso = new Date().toISOString();
  const rows = assertDbOk(
    await adminClient
      .from('google_calendar_outbox')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .lte('next_retry_at', nowIso)
      .order('created_at', { ascending: true })
      .limit(25),
    'Read pending Google Calendar outbox'
  );

  let flushed = 0;
  let conflicts = 0;
  let retried = 0;
  let skippedStale = 0;

  for (const item of rows || []) {
    try {
      let taskObj = item.payload?.task || { id: item.task_id, ...item.payload };
      let liveTask = null;

      if (item.operation === 'upsert' && item.task_id) {
        liveTask = assertDbOk(
          await adminClient
            .from('tasks')
            .select('*')
            .eq('id', item.task_id)
            .eq('user_id', userId)
            .maybeSingle(),
          'Verify live task before flushing outbox upsert'
        );

        if (liveTask) {
          if (liveTask.sync_to_google === false) {
            assertDbOk(
              await adminClient.from('google_calendar_outbox').delete().eq('id', item.id),
              'Remove opt-out outbox item'
            );
            skippedStale += 1;
            continue;
          }
          const liveRev = Number(liveTask.sync_revision || 0);
          const itemRev = Number(item.task_revision || 0);
          if (liveRev > itemRev) {
            taskObj = liveTask;
          }
        }
      }

      const explicitLink =
        item.payload?.link ||
        (item.google_event_id
          ? {
              google_event_id: item.google_event_id,
              is_kairo_managed: item.payload?.is_kairo_managed !== false,
            }
          : null);

      const res = await pushSingleTaskToGoogle({
        userId,
        task: taskObj,
        operation: item.operation,
        explicitLink,
        taskRevision: Math.max(Number(item.task_revision || 0), Number(liveTask?.sync_revision || 0)) || null,
        calendarId,
        accessToken,
        adminClient,
        fetchFn,
        timeZone,
      });

      if (res.skippedStale) {
        skippedStale += 1;
      } else if (res.conflict) {
        conflicts += 1;
      } else {
        flushed += 1;
      }

      assertDbOk(
        await adminClient.from('google_calendar_outbox').delete().eq('id', item.id),
        'Delete completed outbox row'
      );
    } catch (err) {
      const nextAttempts = (Number(item.attempt_count) || 0) + 1;
      const delaySec = Math.min(1800, 30 * 2 ** Math.min(6, nextAttempts - 1));
      const isPermanent = err?.status === 400 || err?.status === 403 || nextAttempts >= 6;
      assertDbOk(
        await adminClient
          .from('google_calendar_outbox')
          .update({
            attempt_count: nextAttempts,
            status: isPermanent ? 'failed_permanent' : 'pending',
            next_retry_at: new Date(Date.now() + delaySec * 1000).toISOString(),
            last_error: err?.message || 'Push sync failed.',
            updated_at: new Date().toISOString(),
          })
          .eq('id', item.id),
        'Update failed outbox backoff'
      );
      retried += 1;
    }
  }

  return { flushed, conflicts, retried, skippedStale };
}

export async function runIncrementalGooglePull({
  connection,
  accessToken,
  adminClient,
  fetchFn = fetch,
}) {
  const userId = connection.user_id;
  const calendarId = connection.calendar_id || 'primary';
  let activeSyncToken = connection.sync_token || null;

  const fetchPages = async (syncTokenToUse) => {
    const items = [];
    let pageToken = null;
    let nextSyncToken = null;

    do {
      const url = new URL(
        `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`
      );
      if (syncTokenToUse) {
        url.searchParams.set('syncToken', syncTokenToUse);
        url.searchParams.set('showDeleted', 'true');
      } else {
        url.searchParams.set('timeMin', new Date(Date.now() - 30 * 86400_000).toISOString());
        url.searchParams.set('timeMax', new Date(Date.now() + 180 * 86400_000).toISOString());
        url.searchParams.set('singleEvents', 'false');
        url.searchParams.set('showDeleted', 'true');
      }
      url.searchParams.set('maxResults', '250');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const res = await fetchFn(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.status === 410 && syncTokenToUse) {
        const err = new Error('Google syncToken expired (410 Gone)');
        err.status = 410;
        throw err;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        throw Object.assign(new Error(data?.error?.message || `Google Calendar list failed (${res.status})`), {
          status: res.status,
        });
      }
      if (Array.isArray(data.items)) items.push(...data.items);
      pageToken = data.nextPageToken || null;
      if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;
    } while (pageToken);

    return { items, nextSyncToken };
  };

  let pullResult;
  let fullResyncPerformed = false;
  try {
    pullResult = await fetchPages(activeSyncToken);
  } catch (err) {
    if (err.status === 410) {
      // Official Google sync guide: clear invalid syncToken and execute full bounded sync
      fullResyncPerformed = true;
      pullResult = await fetchPages(null);
    } else {
      throw err;
    }
  }

  let updatedEvents = 0;
  let cancelledEvents = 0;
  let updatedTasks = 0;
  let detectedConflicts = 0;
  const nowIso = new Date().toISOString();

  for (const rawEvt of pullResult.items) {
    const parsed = parseGoogleEventToLocal(rawEvt);
    if (!parsed) continue;

    if (parsed.status === 'cancelled') {
      cancelledEvents += 1;
      assertDbOk(
        await adminClient
          .from('google_calendar_events')
          .delete()
          .eq('user_id', userId)
          .eq('calendar_id', calendarId)
          .eq('google_event_id', parsed.google_event_id),
        'Delete cancelled Google cached event'
      );

      const link = assertDbOk(
        await adminClient
          .from('google_calendar_sync_links')
          .select('*')
          .eq('user_id', userId)
          .eq('calendar_id', calendarId)
          .eq('google_event_id', parsed.google_event_id)
          .maybeSingle(),
        'Lookup sync link for cancelled Google event'
      );

      if (link?.task_id) {
        const localTask = assertDbOk(
          await adminClient
            .from('tasks')
            .select('*')
            .eq('id', link.task_id)
            .eq('user_id', userId)
            .maybeSingle(),
          'Fetch local task for cancelled Google event'
        );

        const pendingUpsert = assertDbOk(
          await adminClient
            .from('google_calendar_outbox')
            .select('id')
            .eq('user_id', userId)
            .eq('task_id', link.task_id)
            .eq('operation', 'upsert')
            .maybeSingle(),
          'Check pending outbox upsert before remote delete'
        );

        const localChangedSinceSync =
          localTask &&
          link.last_synced_title != null &&
          (localTask.title !== link.last_synced_title ||
            String(localTask.date || '').slice(0, 10) !== String(link.last_synced_date || '').slice(0, 10) ||
            normalizeTaskTime(localTask.time) !== normalizeTaskTime(link.last_synced_start_time) ||
            String(localTask.notes || '') !== String(link.last_synced_notes ?? ''));

        if (localTask && (localChangedSinceSync || pendingUpsert)) {
          // Conflict: deleted remotely on Google while KAIRO also has unsynced local edits
          detectedConflicts += 1;
          assertDbOk(
            await adminClient
              .from('google_calendar_sync_links')
              .update({
                sync_status: 'conflict',
                google_etag: null,
                google_updated_at: parsed.google_updated_at,
                conflict_payload: {
                  detectedAt: nowIso,
                  deletedRemotely: true,
                  kairo: {
                    title: localTask.title,
                    date: String(localTask.date || '').slice(0, 10),
                    time: normalizeTaskTime(localTask.time),
                    notes: localTask.notes || '',
                  },
                  google: null,
                },
                updated_at: nowIso,
              })
              .eq('id', link.id),
            'Mark remote deletion conflict on sync link'
          );
          continue;
        }

        if (localTask) {
          assertDbOk(
            await adminClient.from('tasks').delete().eq('id', link.task_id).eq('user_id', userId),
            'Delete local task removed on Google Calendar'
          );
        }
      }
      if (link?.id) {
        assertDbOk(
          await adminClient.from('google_calendar_sync_links').delete().eq('id', link.id),
          'Delete sync link for cancelled Google event'
        );
      }
      continue;
    }

    updatedEvents += 1;
    assertDbOk(
      await adminClient.from('google_calendar_events').upsert(
        [
          {
            user_id: userId,
            calendar_id: calendarId,
            google_event_id: parsed.google_event_id,
            title: parsed.title,
            event_date: parsed.event_date,
            start_time: parsed.start_time,
            end_time: parsed.end_time,
            description: parsed.description,
            location: parsed.location,
            html_link: parsed.html_link,
            etag: parsed.etag,
            status: 'confirmed',
            is_kairo_managed: parsed.is_kairo_managed,
            google_updated_at: parsed.google_updated_at,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'user_id,calendar_id,google_event_id' }
      ),
      'Upsert Google Calendar event during pull'
    );

    const link = assertDbOk(
      await adminClient
        .from('google_calendar_sync_links')
        .select('*')
        .eq('user_id', userId)
        .eq('calendar_id', calendarId)
        .eq('google_event_id', parsed.google_event_id)
        .maybeSingle(),
      'Lookup sync link during pull'
    );

    if (link?.task_id) {
      const localTask = assertDbOk(
        await adminClient
          .from('tasks')
          .select('*')
          .eq('id', link.task_id)
          .eq('user_id', userId)
          .maybeSingle(),
        'Lookup linked local task during pull'
      );

      if (localTask) {
        const localTime = normalizeTaskTime(localTask.time);
        const lastSyncedTime = normalizeTaskTime(link.last_synced_start_time);
        const parsedTime = normalizeTaskTime(parsed.start_time);
        const localNotes = String(localTask.notes || '');
        const lastSyncedNotes = String(link.last_synced_notes ?? '');
        const parsedNotes = String(parsed.description || '');

        const localChangedSinceSync =
          link.last_synced_title != null &&
          (localTask.title !== link.last_synced_title ||
            String(localTask.date || '').slice(0, 10) !== String(link.last_synced_date || '').slice(0, 10) ||
            (link.last_synced_start_time !== undefined && localTime !== lastSyncedTime) ||
            (link.last_synced_notes !== undefined && localNotes !== lastSyncedNotes));

        const googleDiffersFromLocal =
          localTask.title !== parsed.title ||
          String(localTask.date || '').slice(0, 10) !== parsed.event_date ||
          localTime !== parsedTime ||
          localNotes !== parsedNotes;

        if (localChangedSinceSync && googleDiffersFromLocal) {
          detectedConflicts += 1;
          assertDbOk(
            await adminClient
              .from('google_calendar_sync_links')
              .update({
                sync_status: 'conflict',
                google_etag: parsed.etag,
                google_updated_at: parsed.google_updated_at,
                conflict_payload: {
                  detectedAt: nowIso,
                  deletedRemotely: false,
                  kairo: {
                    title: localTask.title,
                    date: String(localTask.date || '').slice(0, 10),
                    time: localTime,
                    notes: localNotes,
                  },
                  google: parsed,
                },
                updated_at: nowIso,
              })
              .eq('id', link.id),
            'Record pull conflict on sync link'
          );
        } else if (googleDiffersFromLocal) {
          updatedTasks += 1;
          const nextRev = Number(localTask.sync_revision || link.sync_revision || 1) + 1;
          assertDbOk(
            await adminClient
              .from('tasks')
              .update({
                title: parsed.title,
                date: parsed.event_date,
                time: parsedTime,
                notes: parsedNotes,
                sync_revision: nextRev,
              })
              .eq('id', localTask.id)
              .eq('user_id', userId),
            'Apply remote Google edit to local task'
          );

          assertDbOk(
            await adminClient
              .from('google_calendar_sync_links')
              .update({
                google_etag: parsed.etag,
                sync_status: 'synced',
                sync_revision: nextRev,
                last_synced_title: parsed.title,
                last_synced_date: parsed.event_date,
                last_synced_start_time: parsedTime,
                last_synced_notes: parsedNotes,
                google_updated_at: parsed.google_updated_at,
                updated_at: nowIso,
              })
              .eq('id', link.id),
            'Update sync link baseline after remote pull'
          );
        }
      }
    }
  }

  if (pullResult.nextSyncToken) {
    assertDbOk(
      await adminClient
        .from('google_calendar_connections')
        .update({
          sync_token: pullResult.nextSyncToken,
          last_synced_at: nowIso,
          status: 'connected',
          last_error: null,
          updated_at: nowIso,
        })
        .eq('user_id', userId),
      'Save next Google Calendar syncToken'
    );
  }

  return {
    incremental: Boolean(activeSyncToken) && !fullResyncPerformed,
    fullResyncPerformed,
    updatedEvents,
    cancelledEvents,
    updatedTasks,
    detectedConflicts,
    nextSyncTokenSaved: Boolean(pullResult.nextSyncToken),
  };
}

export async function registerOrRenewWatchChannel({
  connection,
  accessToken,
  webhookUrl,
  adminClient,
  env = process.env,
  fetchFn = fetch,
}) {
  if (!webhookUrl || !webhookUrl.startsWith('https://')) {
    return { skipped: true, reason: 'Webhook watch requires a public HTTPS endpoint.' };
  }

  // Stop existing watch channel cleanly first if present
  if (connection.channel_id && connection.channel_resource_id) {
    try {
      await fetchFn(`${GOOGLE_CALENDAR_API_BASE}/channels/stop`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: connection.channel_id,
          resourceId: connection.channel_resource_id,
        }),
      });
    } catch {}
  }

  const channelId = crypto.randomUUID();
  const channelToken = signWebhookChannelToken(connection.user_id, channelId, env);
  const calendarId = connection.calendar_id || 'primary';

  const res = await fetchFn(
    `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/watch`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: channelId,
        type: 'web_hook',
        address: webhookUrl,
        token: channelToken,
      }),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.resourceId) {
    return {
      skipped: true,
      error: data?.error?.message || `Google watch registration failed (${res.status})`,
    };
  }

  const expirationIso = data.expiration
    ? new Date(Number(data.expiration)).toISOString()
    : new Date(Date.now() + 6 * 86400_000).toISOString();

  assertDbOk(
    await adminClient
      .from('google_calendar_connections')
      .update({
        channel_id: channelId,
        channel_resource_id: data.resourceId,
        channel_token: channelToken,
        channel_expiration: expirationIso,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', connection.user_id),
    'Persist Google webhook watch channel'
  );

  return { registered: true, channelId, expirationIso };
}

export async function revokeGoogleConnection({
  connection,
  accessToken,
  adminClient,
  env = process.env,
  fetchFn = fetch,
}) {
  if (connection?.channel_id && connection?.channel_resource_id && accessToken) {
    try {
      await fetchFn(`${GOOGLE_CALENDAR_API_BASE}/channels/stop`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: connection.channel_id,
          resourceId: connection.channel_resource_id,
        }),
      });
    } catch {}
  }

  if (connection?.encrypted_refresh_token) {
    try {
      const refresh = decryptSecretToken(connection.encrypted_refresh_token, env);
      if (refresh) {
        await fetchFn(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(refresh)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
      }
    } catch {}
  }

  assertDbOk(
    await adminClient
      .from('google_calendar_connections')
      .delete()
      .eq('user_id', connection.user_id),
    'Delete Google connection row'
  );
  assertDbOk(
    await adminClient
      .from('google_calendar_outbox')
      .delete()
      .eq('user_id', connection.user_id),
    'Delete Google outbox rows'
  );
  assertDbOk(
    await adminClient
      .from('google_calendar_sync_links')
      .delete()
      .eq('user_id', connection.user_id),
    'Delete Google sync link rows'
  );
  assertDbOk(
    await adminClient
      .from('google_calendar_events')
      .delete()
      .eq('user_id', connection.user_id),
    'Delete cached Google events'
  );
}
