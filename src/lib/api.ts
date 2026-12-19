interface DasmanDesktopBridge {
  isElectron: boolean;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  getServerUrl?: () => string;
  setServerUrl?: (url: string) => Promise<{ ok: boolean; serverUrl: string; error?: string }>;
  isLocalProxy?: boolean;
}

declare global {
  interface Window {
    dasmanDesktop?: DasmanDesktopBridge;
  }
}

export function isElectronApp(): boolean {
  return Boolean(window.dasmanDesktop?.isElectron);
}

/**
 * Returns the backend API base URL.
 * - On the web (or when Electron runs through its built-in local HTTP proxy),
 *   returns '' so relative '/api/...' hits the same origin cleanly.
 * - On Electron without local proxy, returns the configured remote server URL.
 */
export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  if (window.location.protocol === 'file:') {
    const remote = window.dasmanDesktop?.getServerUrl?.() || '';
    return remote.replace(/\/+$/, '');
  }
  return '';
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalized}`;
}

/**
 * Returns the WebSocket URL for presence, typing indicators, and WebRTC signaling.
 * In Electron, connects directly to the configured remote backend when present,
 * otherwise falls back to the current host.
 */
export function getWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/ws';
  const desktopUrl = window.dasmanDesktop?.getServerUrl?.()?.trim();
  if (isElectronApp() && desktopUrl && /^https?:\/\//i.test(desktopUrl)) {
    const parsed = new URL(desktopUrl);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${parsed.host}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export async function safeFetchJson<T = Record<string, unknown>>(
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  const resp = await fetch(apiUrl(path), init);
  const data = (await resp.json().catch(() => ({}))) as T;
  return { ok: resp.ok, status: resp.status, data };
}
