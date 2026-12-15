import { fromBase64 } from '../crypto/encoding';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

interface PickedFile {
  name: string;
  data: string;
}

export async function pickImportFile(): Promise<File | null> {
  if (!isTauriRuntime()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  const picked = await invoke<PickedFile | null>('open_import_file');
  if (!picked) return null;
  const bytes = fromBase64(picked.data);
  return new File([bytes], picked.name, { type: 'application/octet-stream' });
}

export async function getVaultPath(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('vault_path');
}
