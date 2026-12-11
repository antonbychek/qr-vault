import { argon2id } from 'hash-wasm';
import { utf8 } from './encoding';

export interface Argon2Params {
  /** Memory in KiB. */
  m: number;
  /** Iterations. */
  t: number;
  /** Parallelism. */
  p: number;
}

/** Desktop default (SPEC §4.6). Android profile is selected after the spike. */
export const DEFAULT_ARGON2: Argon2Params = { m: 65_536, t: 3, p: 1 };
export const ANDROID_ARGON2: Argon2Params = { m: 32_768, t: 3, p: 1 };

export const MIN_ARGON2: Argon2Params = { m: 19 * 1024, t: 2, p: 1 };

export function assertValidArgon2(params: Argon2Params): void {
  if (!Number.isInteger(params.m) || params.m < 8) throw new RangeError('invalid Argon2 memory');
  if (!Number.isInteger(params.t) || params.t < 1) throw new RangeError('invalid Argon2 iterations');
  if (!Number.isInteger(params.p) || params.p < 1) throw new RangeError('invalid Argon2 parallelism');
  if (params.m < params.p * 8) throw new RangeError('Argon2 memory too small for parallelism');
}

/** Derives the 32-byte key-encryption key (KEK) from the master password. */
export async function deriveKek(
  password: string,
  salt: Uint8Array,
  params: Argon2Params,
): Promise<Uint8Array> {
  assertValidArgon2(params);
  const result = await argon2id({
    password: utf8(password),
    salt,
    parallelism: params.p,
    iterations: params.t,
    memorySize: params.m,
    hashLength: 32,
    outputType: 'binary',
  });
  return result as Uint8Array;
}
