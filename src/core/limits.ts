/** Single source of truth for all size/count limits (SPEC §4.8). */
export const LIMITS = {
  maxItems: 5_000,
  maxTitleChars: 200,
  maxFieldChars: 10_000,
  maxTagChars: 50,
  maxItemBytes: 64 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxEncryptedVault: 20 * 1024 * 1024,
  maxImportFile: 20 * 1024 * 1024,
  maxSyncBody: 24 * 1024 * 1024,
  maxQrPayload: 450 * 1024,
  maxFrames: 500,
  maxTagsPerItem: 32,
} as const;

export class LimitError extends Error {
  readonly code = 'limit_exceeded';

  constructor(
    readonly limit: keyof typeof LIMITS,
    readonly actual: number,
  ) {
    super(`limit ${limit} exceeded: ${actual} > ${LIMITS[limit]}`);
    this.name = 'LimitError';
  }
}

export function assertLimit(limit: keyof typeof LIMITS, actual: number): void {
  if (!Number.isSafeInteger(actual) || actual < 0 || actual > LIMITS[limit]) {
    throw new LimitError(limit, actual);
  }
}
