/** Hybrid logical clock (SPEC §4.5.1). */
export interface Hlc {
  ms: number;
  counter: number;
  deviceId: string;
}

export const HLC_ZERO: Hlc = { ms: 0, counter: 0, deviceId: '' };

export function formatHlc(hlc: Hlc): string {
  return `${hlc.ms}:${hlc.counter}:${hlc.deviceId}`;
}

export function parseHlc(value: string): Hlc {
  const first = value.indexOf(':');
  const second = value.indexOf(':', first + 1);
  if (first < 0 || second < 0) {
    throw new TypeError(`invalid HLC: ${value}`);
  }
  const ms = Number(value.slice(0, first));
  const counter = Number(value.slice(first + 1, second));
  const deviceId = value.slice(second + 1);
  if (!Number.isSafeInteger(ms) || !Number.isSafeInteger(counter) || !deviceId) {
    throw new TypeError(`invalid HLC: ${value}`);
  }
  return { ms, counter, deviceId };
}

export function compareHlc(a: string | Hlc, b: string | Hlc): number {
  const left = typeof a === 'string' ? parseHlc(a) : a;
  const right = typeof b === 'string' ? parseHlc(b) : b;
  if (left.ms !== right.ms) return left.ms < right.ms ? -1 : 1;
  if (left.counter !== right.counter) return left.counter < right.counter ? -1 : 1;
  if (left.deviceId === right.deviceId) return 0;
  return left.deviceId < right.deviceId ? -1 : 1;
}

export function nextHlc(previous: string | Hlc | null, deviceId: string, now = Date.now()): Hlc {
  const prev = previous === null ? null : typeof previous === 'string' ? parseHlc(previous) : previous;
  const ms = prev ? Math.max(now, prev.ms) : now;
  const counter = prev && ms === prev.ms ? prev.counter + 1 : 0;
  return { ms, counter, deviceId };
}

/** Merge two HLCs, keeping the maximum. Used for device lastSeen. */
export function maxHlc(a: string, b: string): string {
  return compareHlc(a, b) >= 0 ? a : b;
}
