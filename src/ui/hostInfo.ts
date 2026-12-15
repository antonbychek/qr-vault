export interface HostInfo {
  ips: string[];
  primaryIp: string;
  httpsPort: number;
  httpPort: number;
  httpsOrigin: string;
  caFingerprint: string;
  caFingerprintShort: string;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getHostInfo(): Promise<HostInfo> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<HostInfo>('host_info');
  }

  const response = await fetch('/api/info', { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as HostInfo;
}
