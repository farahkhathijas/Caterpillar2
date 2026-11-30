const STORAGE_KEY_SERVER_URL = 'titangrid_backend_url';
const STORAGE_KEY_AUTH_TOKEN = 'titangrid_auth_token';

/**
 * Determine the backend API base URL.
 * - On desktop web via Vite dev proxy, empty string '' uses relative `/api/...`.
 * - On Capacitor Android APK or custom remote host, uses the configured URL (e.g. `http://192.168.0.102:8000`).
 */
export function getBackendBaseUrl(): string {
  const saved = localStorage.getItem(STORAGE_KEY_SERVER_URL);
  if (saved && saved.trim()) {
    return saved.trim().replace(/\/+$/, '');
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (envUrl && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  // In Capacitor native shell (`capacitor://` or `http://localhost` on Android), default to local network placeholder if unset
  if (typeof window !== 'undefined' && window.location.protocol === 'capacitor:') {
    return 'http://10.0.2.2:8000';
  }
  return '';
}

export function setBackendBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned) {
    localStorage.removeItem(STORAGE_KEY_SERVER_URL);
  } else {
    localStorage.setItem(STORAGE_KEY_SERVER_URL, cleaned);
  }
}

export function getWebSocketUrl(): string {
  const base = getBackendBaseUrl();
  if (base) {
    const wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${wsBase}/ws/monitoring`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/monitoring`;
}

export function getAuthToken(): string | null {
  return localStorage.getItem(STORAGE_KEY_AUTH_TOKEN);
}

export function setAuthToken(token: string | null): void {
  if (!token) {
    localStorage.removeItem(STORAGE_KEY_AUTH_TOKEN);
  } else {
    localStorage.setItem(STORAGE_KEY_AUTH_TOKEN, token);
  }
}
