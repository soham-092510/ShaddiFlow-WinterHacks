const TOKEN_KEY = 'shaadiflow_session_token';

/**
 * Resolves the API base URL cleanly for both local dev and AWS Amplify production:
 * - Set `VITE_API_BASE_URL` in AWS Amplify (e.g. `https://<id>.execute-api.ap-south-1.amazonaws.com/api`).
 * - Defaults to `'/api'` locally so Vite proxy and Express single-server mode work unchanged.
 */
export function resolveApiBaseUrl(): string {
  const configured = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }
  return '/api';
}

/**
 * Returns true ONLY when running on a deployed static origin (e.g. AWS Amplify)
 * where neither `VITE_API_BASE_URL` nor `VITE_COGNITO_CLIENT_ID` has been configured yet.
 * Never activates on local dev (`localhost` / `127.0.0.1`) or when connected to AWS.
 */
export function isStaticBrowserDemoMode(): boolean {
  const env = ((import.meta as { env?: Record<string, string | undefined> }).env || {}) as Record<string, string | undefined>;
  if (env.VITE_API_BASE_URL?.trim() || env.VITE_COGNITO_CLIENT_ID?.trim()) return false;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  if (isStaticBrowserDemoMode()) {
    const { browserDemoFetch } = await import('./browserDemoApi');
    try {
      return await browserDemoFetch<T>(path, init);
    } catch (err) {
      const e = err as Error & { status?: number };
      throw new ApiError(e.message || 'Demo operation failed', e.status || 400);
    }
  }

  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const base = resolveApiBaseUrl();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers,
  });

  if (res.headers.get('content-type')?.includes('text/csv')) {
    const text = await res.text();
    if (!res.ok) throw new ApiError('Export failed', res.status);
    return text as unknown as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string })?.error || `Request failed (${res.status})`,
      res.status,
      data
    );
  }
  return data as T;
}

export async function downloadCsvReport(weddingId: string, reportType: string, filename: string): Promise<void> {
  let blob: Blob;
  if (isStaticBrowserDemoMode()) {
    const { browserDemoCsv } = await import('./browserDemoApi');
    blob = new Blob([browserDemoCsv(reportType)], { type: 'text/csv;charset=utf-8' });
  } else {
    const token = getStoredToken();
    const base = resolveApiBaseUrl();
    const res = await fetch(`${base}/weddings/${weddingId}/reports/${reportType}/csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new ApiError('Failed to download CSV report', res.status);
    blob = await res.blob();
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
