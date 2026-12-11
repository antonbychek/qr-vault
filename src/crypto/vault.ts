import { canonicalBytes } from '../core/canonical';
import { LIMITS, assertLimit } from '../core/limits';
import type { VaultState } from '../core/types';
import { seal, open, XCHACHA_KEY_BYTES, XCHACHA_NONCE_BYTES } from './aead';
import { concatBytes, fromBase64, fromUtf8, toBase64, utf8 } from './encoding';
import { DEFAULT_ARGON2, deriveKek, type Argon2Params } from './kdf';
import { randomBytes } from './random';

const MAGIC = utf8('QRV2');
const FORMAT_VERSION = 2;
const HEADER_LENGTH_BYTES = 4;
const SALT_BYTES = 16;
const WRAP_AAD_PURPOSE = 'qr-vault-dek';

export type VaultErrorCode =
  | 'bad_magic'
  | 'unsupported_version'
  | 'corrupt'
  | 'bad_password'
  | 'invalid_state';

export class VaultError extends Error {
  constructor(
    readonly code: VaultErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'VaultError';
  }
}

export interface VaultHeader {
  v: number;
  keyId: string;
  kdf: {
    alg: 'argon2id';
    m: number;
    t: number;
    p: number;
    salt: string;
  };
  wrappedDek: string;
  wrappedDekNonce: string;
  payloadNonce: string;
}

export interface UnlockedVault {
  state: VaultState;
  dek: Uint8Array;
  header: VaultHeader;
}

interface ParsedVault {
  header: VaultHeader;
  headerBytes: Uint8Array;
  ciphertext: Uint8Array;
}

function writeU32(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError('u32 out of range');
  }
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function readU32(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) throw new VaultError('corrupt', 'truncated header length');
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

function startsWith(bytes: Uint8Array, prefix: Uint8Array): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function validateHeader(value: unknown): VaultHeader {
  if (typeof value !== 'object' || value === null) {
    throw new VaultError('corrupt', 'invalid header');
  }
  const header = value as Record<string, unknown>;
  const kdf = header.kdf;
  if (
    typeof header.v !== 'number' ||
    typeof header.keyId !== 'string' ||
    !header.keyId ||
    typeof header.wrappedDek !== 'string' ||
    typeof header.wrappedDekNonce !== 'string' ||
    typeof header.payloadNonce !== 'string' ||
    typeof kdf !== 'object' ||
    kdf === null
  ) {
    throw new VaultError('corrupt', 'invalid header fields');
  }
  const params = kdf as Record<string, unknown>;
  if (
    params.alg !== 'argon2id' ||
    typeof params.m !== 'number' ||
    typeof params.t !== 'number' ||
    typeof params.p !== 'number' ||
    typeof params.salt !== 'string'
  ) {
    throw new VaultError('corrupt', 'invalid KDF parameters');
  }
  return value as VaultHeader;
}

export function assertValidState(state: VaultState): void {
  if (state?.format !== 'qrvault' || state.version !== 2) {
    throw new VaultError('invalid_state', 'unsupported vault state');
  }
  if (!state.vaultId || !state.keyId) {
    throw new VaultError('invalid_state', 'missing vault identity');
  }
  if (!Array.isArray(state.items) || !Array.isArray(state.conflicts) || !Array.isArray(state.devices)) {
    throw new VaultError('invalid_state', 'invalid collections');
  }
}

export function readVaultHeader(bytes: Uint8Array): ParsedVault {
  if (!startsWith(bytes, MAGIC)) {
    throw new VaultError('bad_magic', 'not a qr-vault file');
  }
  if (bytes.length < MAGIC.length + 1 + HEADER_LENGTH_BYTES) {
    throw new VaultError('corrupt', 'truncated vault');
  }
  const version = bytes[MAGIC.length]!;
  if (version !== FORMAT_VERSION) {
    throw new VaultError('unsupported_version', `unsupported vault version ${version}`);
  }
  const length = readU32(bytes, MAGIC.length + 1);
  const headerStart = MAGIC.length + 1 + HEADER_LENGTH_BYTES;
  const headerEnd = headerStart + length;
  if (length <= 0 || headerEnd > bytes.length) {
    throw new VaultError('corrupt', 'truncated header');
  }
  const headerBytes = bytes.slice(headerStart, headerEnd);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromUtf8(headerBytes));
  } catch {
    throw new VaultError('corrupt', 'header is not JSON');
  }
  const header = validateHeader(parsed);
  if (header.v !== FORMAT_VERSION) {
    throw new VaultError('unsupported_version', `unsupported header version ${header.v}`);
  }
  return { header, headerBytes, ciphertext: bytes.slice(headerEnd) };
}

function dekAad(keyId: string): Uint8Array {
  return canonicalBytes({ purpose: WRAP_AAD_PURPOSE, v: FORMAT_VERSION, keyId });
}

async function packVault(
  state: VaultState,
  dek: Uint8Array,
  password: string,
  params: Argon2Params,
): Promise<Uint8Array> {
  assertValidState(state);
  if (dek.length !== XCHACHA_KEY_BYTES) {
    throw new VaultError('invalid_state', 'invalid DEK length');
  }

  const payload = canonicalBytes(state);
  assertLimit('maxTotalBytes', payload.length);

  const salt = randomBytes(SALT_BYTES);
  const kek = await deriveKek(password, salt, params);

  const wrappedDekNonce = randomBytes(XCHACHA_NONCE_BYTES);
  const wrappedDek = seal(kek, wrappedDekNonce, dek, dekAad(state.keyId));
  kek.fill(0);

  const payloadNonce = randomBytes(XCHACHA_NONCE_BYTES);

  const header: VaultHeader = {
    v: FORMAT_VERSION,
    keyId: state.keyId,
    kdf: { alg: 'argon2id', m: params.m, t: params.t, p: params.p, salt: toBase64(salt) },
    wrappedDek: toBase64(wrappedDek),
    wrappedDekNonce: toBase64(wrappedDekNonce),
    payloadNonce: toBase64(payloadNonce),
  };

  const headerBytes = canonicalBytes(header);
  const ciphertext = seal(dek, payloadNonce, payload, headerBytes);
  const output = concatBytes(
    MAGIC,
    new Uint8Array([FORMAT_VERSION]),
    writeU32(headerBytes.length),
    headerBytes,
    ciphertext,
  );
  assertLimit('maxEncryptedVault', output.length);
  return output;
}

export async function createVault(
  password: string,
  state: VaultState,
  options: { kdf?: Argon2Params } = {},
): Promise<Uint8Array> {
  return packVault(state, randomBytes(XCHACHA_KEY_BYTES), password, options.kdf ?? DEFAULT_ARGON2);
}

export async function unlockVaultWithKey(
  password: string,
  bytes: Uint8Array,
): Promise<UnlockedVault> {
  const { header, headerBytes, ciphertext } = readVaultHeader(bytes);

  const kek = await deriveKek(
    password,
    fromBase64(header.kdf.salt),
    { m: header.kdf.m, t: header.kdf.t, p: header.kdf.p },
  );

  let dek: Uint8Array;
  try {
    dek = open(kek, fromBase64(header.wrappedDekNonce), fromBase64(header.wrappedDek), dekAad(header.keyId));
  } catch {
    throw new VaultError('bad_password', 'wrong master password or corrupted vault');
  } finally {
    kek.fill(0);
  }

  if (dek.length !== XCHACHA_KEY_BYTES) {
    dek.fill(0);
    throw new VaultError('corrupt', 'invalid DEK');
  }

  let payload: Uint8Array;
  try {
    payload = open(dek, fromBase64(header.payloadNonce), ciphertext, headerBytes);
  } catch {
    dek.fill(0);
    throw new VaultError('bad_password', 'wrong master password or corrupted vault');
  }

  let state: VaultState;
  try {
    state = JSON.parse(fromUtf8(payload)) as VaultState;
  } catch {
    dek.fill(0);
    throw new VaultError('corrupt', 'payload is not JSON');
  }

  if (state.format !== 'qrvault' || state.version !== 2) {
    dek.fill(0);
    throw new VaultError('unsupported_version', 'unsupported vault payload');
  }
  if (state.keyId !== header.keyId) {
    dek.fill(0);
    throw new VaultError('corrupt', 'keyId mismatch');
  }

  return { state, dek, header };
}

export async function unlockVault(password: string, bytes: Uint8Array): Promise<VaultState> {
  const unlocked = await unlockVaultWithKey(password, bytes);
  unlocked.dek.fill(0);
  return unlocked.state;
}

/**
 * Re-wraps the same DEK with a new KEK. The DEK and keyId are unchanged,
 * so sync packages stay compatible (SPEC §4.6).
 */
export async function changePassword(
  bytes: Uint8Array,
  oldPassword: string,
  newPassword: string,
  options: { kdf?: Argon2Params } = {},
): Promise<Uint8Array> {
  const unlocked = await unlockVaultWithKey(oldPassword, bytes);
  try {
    return await packVault(
      unlocked.state,
      unlocked.dek,
      newPassword,
      options.kdf ?? { m: unlocked.header.kdf.m, t: unlocked.header.kdf.t, p: unlocked.header.kdf.p },
    );
  } finally {
    unlocked.dek.fill(0);
  }
}

export { LIMITS };
