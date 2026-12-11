import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { gunzipSync, gzipSync } from 'fflate';
import { canonicalBytes, canonicalize } from '../core/canonical';
import { LIMITS, assertLimit } from '../core/limits';
import type { VaultState } from '../core/types';
import { vvecCovers } from '../core/vvec';
import { open, seal } from '../crypto/aead';
import { fromBase64, fromUtf8, toBase64 } from '../crypto/encoding';
import { randomBytes } from '../crypto/random';

export interface SyncEnvelope {
  format: 'qrvs';
  version: 1;
  keyId: string;
  vaultId: string;
  fromDevice: string;
  hlc: string;
  nonce: string;
  payload: string;
}

export interface OpenedSyncPackage {
  state: VaultState;
  envelope: SyncEnvelope;
  fingerprint: string;
}

export class SyncKeyMismatchError extends Error {
  readonly code = 'key_mismatch';

  constructor(
    readonly expectedKeyId: string,
    readonly actualKeyId: string,
  ) {
    super('sync package belongs to another vault key');
    this.name = 'SyncKeyMismatchError';
  }
}

function aadFor(envelope: Omit<SyncEnvelope, 'nonce' | 'payload'>): Uint8Array {
  return canonicalBytes(envelope);
}

export interface BuildSyncOptions {
  /** If set, send only items/settings this device has not seen yet. */
  peerDeviceId?: string;
}

function changedSince(state: VaultState, since: Record<string, number>): VaultState {
  const items = state.items.filter((item) => !vvecCovers(since, item.vvec));
  const itemIds = new Set(items.map((item) => item.id));
  const conflicts = state.conflicts.filter((conflict) => itemIds.has(conflict.itemId));
  const settings = Object.fromEntries(
    Object.entries(state.settings).filter(([, setting]) => !vvecCovers(since, setting.vvec)),
  );
  const settingsConflicts = Object.fromEntries(
    Object.entries(state.settingsConflicts).filter(([key]) => key in settings),
  );
  return { ...state, items, conflicts, settings, settingsConflicts };
}

export function buildSyncPackage(
  state: VaultState,
  dek: Uint8Array,
  deviceId: string,
  hlc: string,
  options: BuildSyncOptions = {},
): { bytes: Uint8Array; fingerprint: string } {
  const peer = options.peerDeviceId
    ? state.devices.find((device) => device.deviceId === options.peerDeviceId)
    : undefined;
  const outgoing = peer ? changedSince(state, peer.lastVvec) : state;

  const compressed = gzipSync(canonicalBytes(outgoing));
  assertLimit('maxSyncBody', compressed.length);

  const base: Omit<SyncEnvelope, 'nonce' | 'payload'> = {
    format: 'qrvs',
    version: 1,
    keyId: state.keyId,
    vaultId: state.vaultId,
    fromDevice: deviceId,
    hlc,
  };
  const nonce = randomBytes(24);
  const payload = seal(dek, nonce, compressed, aadFor(base));
  const envelope: SyncEnvelope = { ...base, nonce: toBase64(nonce), payload: toBase64(payload) };
  const bytes = canonicalBytes(envelope);
  assertLimit('maxSyncBody', bytes.length);
  const fingerprint = bytesToHex(sha256(bytes)).slice(0, 16);
  return { bytes, fingerprint };
}

export function openSyncPackage(
  dek: Uint8Array,
  bytes: Uint8Array,
  expectedKeyId?: string,
): OpenedSyncPackage {
  assertLimit('maxSyncBody', bytes.length);

  let envelope: SyncEnvelope;
  try {
    envelope = JSON.parse(fromUtf8(bytes)) as SyncEnvelope;
  } catch {
    throw new Error('sync package is not valid JSON');
  }
  if (envelope.format !== 'qrvs' || envelope.version !== 1) {
    throw new Error('unsupported sync package format');
  }
  // Check the public key id before attempting decryption: a different key
  // would otherwise surface as an opaque "invalid tag" from the AEAD.
  if (expectedKeyId && envelope.keyId !== expectedKeyId) {
    throw new SyncKeyMismatchError(expectedKeyId, envelope.keyId);
  }

  const aad = aadFor({
    format: envelope.format,
    version: envelope.version,
    keyId: envelope.keyId,
    vaultId: envelope.vaultId,
    fromDevice: envelope.fromDevice,
    hlc: envelope.hlc,
  });

  const compressed = open(dek, fromBase64(envelope.nonce), fromBase64(envelope.payload), aad);
  let plain: Uint8Array;
  try {
    plain = gunzipSync(compressed);
  } catch {
    throw new Error('sync package compression is invalid');
  }
  if (plain.length > LIMITS.maxTotalBytes) {
    throw new Error('sync package is too large after decompression');
  }

  let state: VaultState;
  try {
    state = JSON.parse(fromUtf8(plain)) as VaultState;
  } catch {
    throw new Error('sync package payload is not JSON');
  }
  if (state.format !== 'qrvault' || state.version !== 2) {
    throw new Error('unsupported vault state in sync package');
  }
  if (state.keyId !== envelope.keyId || state.vaultId !== envelope.vaultId) {
    throw new Error('sync package identity mismatch');
  }
  if (canonicalize(state).length === 0) {
    throw new Error('empty sync state');
  }

  return {
    state,
    envelope,
    fingerprint: bytesToHex(sha256(bytes)).slice(0, 16),
  };
}
