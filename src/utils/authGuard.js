export const AUTH_REQUIRED_EVENT = 'kairo:auth-required';

export class AuthRequiredError extends Error {
  constructor(message = 'Sign in required before modifying or syncing KAIRO data.') {
    super(message);
    this.name = 'AuthRequiredError';
    this.code = 'AUTH_REQUIRED';
  }
}

export function emitAuthPrompt(actionLabel = 'continue') {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(AUTH_REQUIRED_EVENT, {
          detail: { actionLabel: String(actionLabel || 'continue') },
        })
      );
    }
  } catch {}
}

/**
 * Verifies the active Supabase Auth session and returns the authenticated user + bearer token.
 * Throws AuthRequiredError and opens the sign-in modal if guest or session expired.
 */
export async function requireAuthenticatedUser(supabaseClient, actionLabel = 'save changes') {
  if (!supabaseClient?.auth) {
    emitAuthPrompt(actionLabel);
    throw new AuthRequiredError(
      `Sign in required to ${actionLabel}. Guests can browse the read-only demo.`
    );
  }

  let session = null;
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) {
      emitAuthPrompt(actionLabel);
      throw new AuthRequiredError(`Session check failed: ${error.message}`);
    }
    session = data?.session || null;
  } catch (err) {
    if (err instanceof AuthRequiredError) throw err;
    emitAuthPrompt(actionLabel);
    throw new AuthRequiredError('Unable to verify sign-in session. Please sign in again.');
  }

  if (!session?.user?.id || !session?.access_token) {
    emitAuthPrompt(actionLabel);
    throw new AuthRequiredError(
      `Sign in required to ${actionLabel}. Guests can explore KAIRO in read-only demo mode.`
    );
  }

  // Verify user against Auth server (rejects forged or revoked JWTs)
  try {
    const { data, error } = await supabaseClient.auth.getUser();
    if (error || !data?.user?.id || data.user.id !== session.user.id) {
      emitAuthPrompt(actionLabel);
      throw new AuthRequiredError('Your session expired. Sign in again to save changes.');
    }
    return {
      user: data.user,
      session,
      accessToken: session.access_token,
    };
  } catch (err) {
    if (err instanceof AuthRequiredError) throw err;
    emitAuthPrompt(actionLabel);
    throw new AuthRequiredError('Your session expired. Sign in again before saving.');
  }
}

export async function getAccessToken(supabaseClient) {
  if (!supabaseClient?.auth) return null;
  try {
    const { data } = await supabaseClient.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}
