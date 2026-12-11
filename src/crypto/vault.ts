import { canonicalBytes } from '../core/canonical';
import { LIMITS, assertLimit } from '../core/limits';
import type { VaultState } from '../core/types';
import { normalizeState, StateValidationError } from '../core/validate';
import { seal, open, XCHACHA_KEY_BYTES, XCHACHA_NONCE_BYTES } from './aead';
import { concatBytes, fromBase64, fromUtf8, toBase64, utf8 } from './encoding';
import { DEFAULT_ARGON2, MIN_ARGON2, deriveKek, type Argon2Params } from './kdf';
import { randomBytes } from './random';

const MAGIC = utf8('QRV2');
const FORMAT_VERSION = 2;
const HEADER_LENGTH_BYTES = 4;
const SALT_BYTES = 16;
const WRAP_AAD_PURPOSE = 'qr-vault-dek';
const ARGON2_VERSION = 19;
const MAX_HEADER_BYTES = 64 * 1024;
const MAX_KDF_MEMORY_KIB = 262_144;
const MAX_KDF_ITERATIONS = 10;
const MAX_KDF_PARALLELISM = 4;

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
    v: number;
    m: number;
    t: number;
    p: number;
    salt: string;
  };
  wrappedDek: string;
  wrappedDekNonce: string;
  payloadNonce: string;
}

export interface VaultSession {
  state: VaultState;
  dek: Uint8Array;
  kek: Uint8Array;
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

function validateKdf(value: unknown): VaultHeader['kdf'] {
  if (typeof value !== 'object' || value === null) {
    throw new VaultError('corrupt', 'invalid KDF parameters');
  }
  const kdf = value as Record<string, unknown>;
  const m = kdf.m;
  const t = kdf.t;
  const p = kdf.p;

  if (kdf.alg !== 'argon2id' || kdf.v !== ARGON2_VERSION) {
    throw new VaultError('unsupported_version', 'unsupported KDF');
  }
  if (
    typeof m !== 'number' ||
    !Number.isSafeInteger(m) ||
    m < 8 ||
    m > MAX_KDF_MEMORY_KIB ||
    typeof t !== 'number' ||
    !Number.isSafeInteger(t) ||
    t < 1 ||
    t > MAX_KDF_ITERATIONS ||
    typeof p !== 'number' ||
    !Number.isSafeInteger(p) ||
    p < 1 ||
    p > MAX_KDF_PARALLELISM
  ) {
    throw new VaultError('corrupt', 'KDF parameters are outside safe bounds');
  }
  if (typeof kdf.salt !== 'string') throw new VaultError('corrupt', 'invalid KDF salt');
  try {
    const salt = fromBase64(kdf.salt);
    if (salt.length < SALT_BYTES) throw new Error('short salt');
  } catch {
    throw new VaultError('corrupt', 'invalid KDF salt');
  }
  return kdf as unknown as VaultHeader['kdf'];
}

function validateHeader(value: unknown): VaultHeader {
  if (typeof value !== 'object' || value === null) {
    throw new VaultError('corrupt', 'invalid header');
  }
  const header = value as Record<string, unknown>;
  if (
    typeof header.v !== 'number' ||
    typeof header.keyId !== 'string' ||
    !header.keyId ||
    typeof header.wrappedDek !== 'string' ||
    typeof header.wrappedDekNonce !== 'string' ||
    typeof header.payloadNonce !== 'string'
  ) {
    throw new VaultError('corrupt', 'invalid header fields');
  }
  const kdf = validateKdf(header.kdf);
  for (const [name, encoded] of [
    ['wrappedDek', header.wrappedDek],
    ['wrappedDekNonce', header.wrappedDekNonce],
    ['payloadNonce', header.payloadNonce],
  ] as const) {
    try {
      fromBase64(encoded);
    } catch {
      throw new VaultError('corrupt', `invalid ${name}`);
    }
  }
  return { ...(value as VaultHeader), kdf };
}

export function assertValidState(state: VaultState): void {
  normalizeState(state);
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
  if (length <= 0 || length > MAX_HEADER_BYTES) {
    throw new VaultError('corrupt', 'invalid header length');
  }
  const headerStart = MAGIC.length + 1 + HEADER_LENGTH_BYTES;
  const headerEnd = headerStart + length;
  if (headerEnd > bytes.length) {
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
  const ciphertext = bytes.slice(headerEnd);
  if (ciphertext.length === 0) throw new VaultError('corrupt', 'empty ciphertext');
  return { header, headerBytes, ciphertext };
}

function dekAad(keyId: string): Uint8Array {
  return canonicalBytes({ purpose: WRAP_AAD_PURPOSE, v: FORMAT_VERSION, keyId });
}

function assemble(
  payload: Uint8Array,
  payloadNonce: Uint8Array,
  dek: Uint8Array,
  headerWithoutNonce: Omit<VaultHeader, 'payloadNonce'>,
): Uint8Array {
  const header: VaultHeader = { ...headerWithoutNonce, payloadNonce: toBase64(payloadNonce) };
  const headerBytes = canonicalBytes(header);
  if (headerBytes.length > MAX_HEADER_BYTES) throw new VaultError('invalid_state', 'header too large');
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

function ensureStrongKdf(params: Argon2Params, allowInsecure: boolean): Argon2Params {
  const snapshot = { m: params.m, t: params.t, p: params.p };
  if (!allowInsecure && (snapshot.m < MIN_ARGON2.m || snapshot.t < MIN_ARGON2.t || snapshot.p < MIN_ARGON2.p)) {
    throw new VaultError('invalid_state', 'KDF parameters are below the minimum');
  }
  return snapshot;
}

interface PackOptions {
  kdf?: Argon2Params;
  allowInsecureKdf?: boolean;
}

async function packWithPassword(
  state: VaultState,
  dek: Uint8Array,
  password: string,
  options: PackOptions,
): Promise<Uint8Array> {
  if (dek.length !== XCHACHA_KEY_BYTES) {
    throw new VaultError('invalid_state', 'invalid DEK length');
  }
  const params = ensureStrongKdf(options.kdf ?? DEFAULT_ARGON2, options.allowInsecureKdf === true);
  const normalized = normalizeState(state);
  const payload = canonicalBytes(normalized);
  assertLimit('maxTotalBytes', payload.length);

  try {
    const salt = randomBytes(SALT_BYTES);
    const kek = await deriveKek(password, salt, params);
    try {
      const wrappedDekNonce = randomBytes(XCHACHA_NONCE_BYTES);
      const wrappedDek = seal(kek, wrappedDekNonce, dek, dekAad(normalized.keyId));
      const headerWithoutNonce: Omit<VaultHeader, 'payloadNonce'> = {
        v: FORMAT_VERSION,
        keyId: normalized.keyId,
        kdf: {
          alg: 'argon2id',
          v: ARGON2_VERSION,
          m: params.m,
          t: params.t,
          p: params.p,
          salt: toBase64(salt),
        },
        wrappedDek: toBase64(wrappedDek),
        wrappedDekNonce: toBase64(wrappedDekNonce),
      };
      return assemble(payload, randomBytes(XCHACHA_NONCE_BYTES), dek, headerWithoutNonce);
    } finally {
      kek.fill(0);
    }
  } finally {
    payload.fill(0);
  }
}

export async function createVault(
  password: string,
  state: VaultState,
  options: PackOptions = {},
): Promise<Uint8Array> {
  const dek = randomBytes(XCHACHA_KEY_BYTES);
  try {
    return await packWithPassword(state, dek, password, options);
  } finally {
    dek.fill(0);
  }
}

export async function unlockVaultWithKey(
  password: string,
  bytes: Uint8Array,
): Promise<VaultSession> {
  assertLimit('maxEncryptedVault', bytes.length);
  const { header, headerBytes, ciphertext } = readVaultHeader(bytes);

  const kek = await deriveKek(password, fromBase64(header.kdf.salt), {
    m: header.kdf.m,
    t: header.kdf.t,
    p: header.kdf.p,
  });

  let dek: Uint8Array;
  try {
    dek = open(kek, fromBase64(header.wrappedDekNonce), fromBase64(header.wrappedDek), dekAad(header.keyId));
  } catch {
    kek.fill(0);
    throw new VaultError('bad_password', 'wrong master password or corrupted vault');
  }

  if (dek.length !== XCHACHA_KEY_BYTES) {
    dek.fill(0);
    kek.fill(0);
    throw new VaultError('corrupt', 'invalid DEK');
  }

  let payload: Uint8Array;
  try {
    payload = open(dek, fromBase64(header.payloadNonce), ciphertext, headerBytes);
  } catch {
    dek.fill(0);
    kek.fill(0);
    throw new VaultError('bad_password', 'wrong master password or corrupted vault');
  }

  try {
    assertLimit('maxTotalBytes', payload.length);
    const json = fromUtf8(payload);
    payload.fill(0);
    const state = normalizeState(JSON.parse(json) as unknown);
    if (state.keyId !== header.keyId) {
      throw new VaultError('corrupt', 'keyId mismatch');
    }
    return { state, dek, kek, header };
  } catch (cause) {
    payload.fill(0);
    dek.fill(0);
    kek.fill(0);
    if (cause instanceof VaultError) throw cause;
    if (cause instanceof StateValidationError) {
      throw new VaultError('corrupt', `invalid vault state: ${cause.message}`);
    }
    throw new VaultError('corrupt', 'invalid vault payload');
  }
}

export async function unlockVault(password: string, bytes: Uint8Array): Promise<VaultState> {
  const session = await unlockVaultWithKey(password, bytes);
  session.dek.fill(0);
  session.kek.fill(0);
  return session.state;
}

/** Re-encrypts the current state with the already-derived KEK/DEK. */
export function saveVault(session: VaultSession, state: VaultState): Uint8Array {
  if (state.keyId !== session.header.keyId) {
    throw new VaultError('invalid_state', 'keyId mismatch on save');
  }
  const normalized = normalizeState(state);
  const payload = canonicalBytes(normalized);
  assertLimit('maxTotalBytes', payload.length);

  try {
    const headerWithoutNonce: Omit<VaultHeader, 'payloadNonce'> = {
      v: session.header.v,
      keyId: session.header.keyId,
      kdf: session.header.kdf,
      wrappedDek: session.header.wrappedDek,
      wrappedDekNonce: session.header.wrappedDekNonce,
    };
    const payloadNonce = randomBytes(XCHACHA_NONCE_BYTES);
    const bytes = assemble(payload, payloadNonce, session.dek, headerWithoutNonce);
    session.header = { ...headerWithoutNonce, payloadNonce: toBase64(payloadNonce) };
    return bytes;
  } finally {
    payload.fill(0);
  }
}

export function lockSession(session: VaultSession): void {
  session.dek.fill(0);
  session.kek.fill(0);
}

/**
 * Re-wraps the same DEK with a new KEK. The DEK and keyId are unchanged,
 * so sync packages stay compatible (SPEC §4.6).
 */
export async function changePassword(
  bytes: Uint8Array,
  oldPassword: string,
  newPassword: string,
  options: PackOptions = {},
): Promise<Uint8Array> {
  const session = await unlockVaultWithKey(oldPassword, bytes);
  try {
    return await packWithPassword(session.state, session.dek, newPassword, {
      kdf: options.kdf ?? {
        m: session.header.kdf.m,
        t: session.header.kdf.t,
        p: session.header.kdf.p,
      },
      allowInsecureKdf: options.allowInsecureKdf,
    });
  } finally {
    lockSession(session);
  }
}

export { LIMITS };
