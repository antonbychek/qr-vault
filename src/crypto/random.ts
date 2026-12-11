const MAX_CHUNK = 65_536;

export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length <= 0) {
    throw new RangeError('randomBytes: length must be a positive integer');
  }
  const output = new Uint8Array(length);
  const crypto = globalThis.crypto;
  if (!crypto?.getRandomValues) {
    throw new Error('crypto.getRandomValues is not available');
  }
  for (let offset = 0; offset < length; offset += MAX_CHUNK) {
    crypto.getRandomValues(output.subarray(offset, Math.min(offset + MAX_CHUNK, length)));
  }
  return output;
}
