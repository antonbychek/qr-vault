import { translate } from '../i18n';

export interface HostInfo {
  ips: string[];
  primaryIp: string;
  httpsPort: number;
  httpPort: number;
  httpsOrigin: string;
  caFingerprint: string;
  caFingerprintShort: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function fetchInfo(url: string): Promise<HostInfo> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as HostInfo;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function getHostInfo(): Promise<HostInfo> {
  const errors: string[] = [];

  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<HostInfo>('host_info');
    } catch (cause) {
      errors.push(`IPC: ${messageOf(cause)}`);
    }
  }

  for (const url of ['/api/info', 'http://127.0.0.1:47814/api/info']) {
    try {
      return await fetchInfo(url);
    } catch (cause) {
      errors.push(`${url}: ${messageOf(cause)}`);
    }
  }

  throw new Error(errors.join(' | '));
}

export async function startHostServer(): Promise<HostInfo> {
  if (!isTauriRuntime()) {
    throw new Error(translate('Запуск сервера доступен только в desktop-приложении.'));
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<HostInfo>('start_host_server');
}

export async function stopHostServer(): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error(translate('Остановка сервера доступна только в desktop-приложении.'));
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('stop_host_server');
}
