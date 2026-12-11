import { randomUuid } from './ids';
import type { VaultState } from './types';

export function createEmptyState(): VaultState {
  return {
    format: 'qrvault',
    version: 2,
    vaultId: randomUuid(),
    keyId: randomUuid(),
    createdAt: new Date().toISOString(),
    items: [],
    conflicts: [],
    settings: {},
    settingsConflicts: {},
    devices: [],
  };
}
