import { describe, expect, it } from 'vitest';
import { compareHlc, formatHlc, nextHlc, parseHlc } from '../src/core/hlc';
import { vvecConcurrent, vvecDominates, vvecEqual, vvecMerge } from '../src/core/vvec';

describe('HLC', () => {
  it('formats and parses', () => {
    const hlc = { ms: 1700000000000, counter: 3, deviceId: 'dev-a' };
    expect(parseHlc(formatHlc(hlc))).toEqual(hlc);
  });

  it('is monotonic when physical time does not advance', () => {
    const first = nextHlc(null, 'dev-a', 1000);
    const second = nextHlc(first, 'dev-a', 1000);
    expect(second.ms).toBe(1000);
    expect(second.counter).toBe(1);
    expect(compareHlc(second, first)).toBe(1);
  });

  it('advances physical time when the clock moves forward', () => {
    const first = nextHlc(null, 'dev-a', 1000);
    const second = nextHlc(first, 'dev-a', 5000);
    expect(second.ms).toBe(5000);
    expect(second.counter).toBe(0);
  });

  it('uses deviceId as a deterministic tie-break', () => {
    const a = { ms: 10, counter: 0, deviceId: 'a' };
    const b = { ms: 10, counter: 0, deviceId: 'b' };
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, a)).toBe(1);
  });
});

describe('version vectors', () => {
  it('detects strict dominance', () => {
    expect(vvecDominates({ a: 1, b: 1 }, { a: 1, b: 0 })).toBe(true);
    expect(vvecDominates({ a: 1 }, { a: 1 })).toBe(false);
    expect(vvecDominates({ a: 1 }, { a: 2 })).toBe(false);
  });

  it('detects concurrency', () => {
    expect(vvecConcurrent({ a: 1 }, { b: 1 })).toBe(true);
    expect(vvecConcurrent({ a: 1, b: 1 }, { a: 1 })).toBe(false);
  });

  it('merges by max per device', () => {
    expect(vvecMerge({ a: 2, b: 1 }, { a: 1, c: 3 })).toEqual({ a: 2, b: 1, c: 3 });
  });

  it('compares equality ignoring zero-valued devices', () => {
    expect(vvecEqual({ a: 1 }, { a: 1, b: 0 })).toBe(true);
  });
});
