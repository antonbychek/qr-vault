import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { fromBase64, toBase64, utf8 } from '../crypto/encoding';

export const FRAME_PREFIX = 'QRV1';
export const FRAME_VERSION = 1;
export const FRAME_CHUNK_CHARS = 700;
export const MAX_FRAMES = 500;

export interface Frame {
  syncId: string;
  index: number;
  total: number;
  crc: number;
  chunk: string;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

export function crc32(value: string): number {
  const bytes = utf8(value);
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function fingerprint(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes)).slice(0, 16);
}

export function encodeFrames(
  bytes: Uint8Array,
  chunkChars = FRAME_CHUNK_CHARS,
): string[] {
  const base64 = toBase64(bytes);
  const chunks: string[] = [];
  for (let offset = 0; offset < base64.length; offset += chunkChars) {
    chunks.push(base64.slice(offset, offset + chunkChars));
  }
  if (chunks.length === 0) chunks.push('');
  if (chunks.length > MAX_FRAMES) {
    throw new Error(`too many QR frames: ${chunks.length} > ${MAX_FRAMES}`);
  }

  const syncId = fingerprint(bytes);
  return chunks.map((chunk, index) =>
    [
      FRAME_PREFIX,
      String(FRAME_VERSION),
      syncId,
      String(index),
      String(chunks.length),
      crc32(chunk).toString(16).padStart(8, '0'),
      chunk,
    ].join('|'),
  );
}

export function parseFrame(text: string): Frame | null {
  const parts = text.split('|');
  if (parts.length !== 7) return null;
  const [prefix, version, syncId, index, total, crc, chunk] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (prefix !== FRAME_PREFIX || Number(version) !== FRAME_VERSION) return null;
  if (!/^[0-9a-f]{16}$/.test(syncId)) return null;
  if (!/^\d+$/.test(index) || !/^\d+$/.test(total)) return null;
  if (!/^[0-9a-f]{8}$/.test(crc)) return null;
  if (!chunk) return null;

  const parsed: Frame = {
    syncId,
    index: Number(index),
    total: Number(total),
    crc: Number.parseInt(crc, 16),
    chunk,
  };
  if (parsed.index >= parsed.total || parsed.total > MAX_FRAMES) return null;
  if (crc32(parsed.chunk) !== parsed.crc) return null;
  return parsed;
}

export type CollectorStatus = 'progress' | 'complete' | 'error';

export interface CollectorResult {
  status: CollectorStatus;
  progress: number;
  total: number;
  bytes?: Uint8Array;
  error?: string;
}

export interface FrameCollector {
  add(text: string): CollectorResult;
  reset(): void;
}

export function createFrameCollector(): FrameCollector {
  let syncId: string | null = null;
  let total = 0;
  const chunks = new Map<number, string>();

  const reset = (): void => {
    syncId = null;
    total = 0;
    chunks.clear();
  };

  return {
    reset,
    add(text: string): CollectorResult {
      const frame = parseFrame(text);
      if (!frame) {
        return { status: 'error', progress: chunks.size, total, error: 'битый или чужой кадр' };
      }
      if (syncId === null || (frame.syncId !== syncId && chunks.size === 0)) {
        // A new package can replace an empty collector (e.g. the desktop
        // regenerated the QR before the phone caught anything).
        syncId = frame.syncId;
        total = frame.total;
        chunks.clear();
      } else if (frame.syncId !== syncId) {
        return { status: 'error', progress: chunks.size, total, error: 'сканируется другой пакет' };
      } else if (frame.total !== total) {
        return { status: 'error', progress: chunks.size, total, error: 'несовпадение числа кадров' };
      }

      if (!chunks.has(frame.index)) chunks.set(frame.index, frame.chunk);

      if (chunks.size < total) {
        return { status: 'progress', progress: chunks.size, total };
      }

      let base64 = '';
      for (let index = 0; index < total; index += 1) {
        const chunk = chunks.get(index);
        if (chunk === undefined) {
          return { status: 'progress', progress: chunks.size, total };
        }
        base64 += chunk;
      }

      let bytes: Uint8Array;
      try {
        bytes = fromBase64(base64);
      } catch {
        return { status: 'error', progress: chunks.size, total, error: 'base64 повреждён' };
      }
      if (fingerprint(bytes) !== syncId) {
        return { status: 'error', progress: chunks.size, total, error: 'хэш пакета не совпал' };
      }
      return { status: 'complete', progress: total, total, bytes };
    },
  };
}
