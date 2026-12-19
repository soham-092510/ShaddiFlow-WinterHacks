import type { AuthUser } from './auth';

interface ViteEnv {
  VITE_COGNITO_REGION?: string;
  VITE_COGNITO_USER_POOL_ID?: string;
  VITE_COGNITO_CLIENT_ID?: string;
}

function getEnv(): ViteEnv {
  return ((import.meta as { env?: ViteEnv }).env || {}) as ViteEnv;
}

export function getCognitoConfig(): { region: string; userPoolId: string; clientId: string } | null {
  const env = getEnv();
  const clientId = env.VITE_COGNITO_CLIENT_ID?.trim();
  const region = env.VITE_COGNITO_REGION?.trim() || 'ap-south-1';
  const userPoolId = env.VITE_COGNITO_USER_POOL_ID?.trim() || '';
  if (!clientId) return null;
  return { region, userPoolId, clientId };
}

export function isCognitoConfigured(): boolean {
  return getCognitoConfig() !== null;
}

function base64UrlDecode(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return atob(padded);
}

/**
 * Decodes claims from a Cognito ID token for UI display and expiry check.
 * Server-side authorization is ALWAYS verified cryptographically by API Gateway CognitoJwtAuthorizer.
 */
export function decodeCognitoIdToken(token: string): (AuthUser & { exp?: number }) | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(base64UrlDecode(parts[1])) as Record<string, unknown>;
    const exp = typeof payload.exp === 'number' ? payload.exp : undefined;
    if (exp && exp * 1000 <= Date.now()) return null;

    const groupsRaw = payload['cognito:groups'];
    const groups = Array.isArray(groupsRaw)
      ? groupsRaw.map(String)
      : typeof groupsRaw === 'string'
        ? groupsRaw.split(/[,\s]+/).filter(Boolean)
        : [];
    const customRole = typeof payload['custom:role'] === 'string' ? payload['custom:role'] : '';
    const role: 'organizer' | 'coordinator' =
      groups.includes('organizer') || customRole === 'organizer' ? 'organizer' : 'coordinator';

    return {
      id: String(payload.sub || ''),
      email: String(payload.email || ''),
      name: String(payload.name || payload.email || 'User'),
      role,
      exp,
    };
  } catch {
    return null;
  }
}

export async function cognitoSignIn(
  email: string,
  password: string
): Promise<{ token: string; user: AuthUser }> {
  const cfg = getCognitoConfig();
  if (!cfg) {
    throw new Error('Amazon Cognito is not configured.');
  }

  const endpoint = `https://cognito-idp.${cfg.region}.amazonaws.com/`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth',
    },
    body: JSON.stringify({
      AuthFlow: 'USER_PASSWORD_AUTH',
      ClientId: cfg.clientId,
      AuthParameters: {
        USERNAME: email.trim(),
        PASSWORD: password,
      },
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ChallengeName?: string;
    AuthenticationResult?: { IdToken?: string };
    message?: string;
    __type?: string;
  };

  if (!res.ok) {
    throw new Error(data.message || `Cognito sign-in failed (${data.__type || res.status}).`);
  }

  if (data.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
    throw new Error(
      'Temporary password detected. Ask your administrator to set a permanent password with `aws cognito-idp admin-set-user-password --permanent`.'
    );
  }

  const idToken = data.AuthenticationResult?.IdToken;
  if (!idToken) {
    throw new Error('Cognito did not return an ID token.');
  }

  const user = decodeCognitoIdToken(idToken);
  if (!user) {
    throw new Error('Unable to parse Cognito ID token claims.');
  }

  return { token: idToken, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
}
