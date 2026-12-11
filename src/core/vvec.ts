import type { VVec } from './types';

export function vvecInc(vvec: VVec, deviceId: string): VVec {
  return { ...vvec, [deviceId]: (vvec[deviceId] ?? 0) + 1 };
}

export function vvecMerge(a: VVec, b: VVec): VVec {
  const result: VVec = {};
  const devices = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const device of devices) {
    result[device] = Math.max(a[device] ?? 0, b[device] ?? 0);
  }
  return result;
}

/** True when every counter in `a` is >= the same counter in `b`. */
export function vvecCovers(a: VVec, b: VVec): boolean {
  for (const [device, counter] of Object.entries(b)) {
    if ((a[device] ?? 0) < counter) return false;
  }
  return true;
}

/** Strict dominance: covers and is not equal. */
export function vvecDominates(a: VVec, b: VVec): boolean {
  return vvecCovers(a, b) && !vvecEqual(a, b);
}

export function vvecEqual(a: VVec, b: VVec): boolean {
  const devices = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const device of devices) {
    if ((a[device] ?? 0) !== (b[device] ?? 0)) return false;
  }
  return true;
}

export function vvecConcurrent(a: VVec, b: VVec): boolean {
  return !vvecCovers(a, b) && !vvecCovers(b, a);
}

export function vvecIsEmpty(vvec: VVec): boolean {
  return Object.values(vvec).every((value) => value === 0);
}
