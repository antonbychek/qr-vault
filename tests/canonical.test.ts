import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/core/canonical';

describe('canonical JSON', () => {
  it('sorts object keys regardless of insertion order', () => {
    expect(canonicalize({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalize({ a: 2, b: 1 })).toBe(canonicalize({ b: 1, a: 2 }));
  });

  it('normalizes unicode strings to NFC', () => {
    expect(canonicalize('e\u0301')).toBe(canonicalize('\u00e9'));
  });

  it('keeps array order', () => {
    expect(canonicalize([2, 1])).not.toBe(canonicalize([1, 2]));
  });

  it('omits undefined properties', () => {
    expect(canonicalize({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('rejects floats, NaN and Infinity', () => {
    expect(() => canonicalize(1.5)).toThrow(TypeError);
    expect(() => canonicalize(Number.NaN)).toThrow(TypeError);
    expect(() => canonicalize(Number.POSITIVE_INFINITY)).toThrow(TypeError);
  });

  it('rejects functions and symbols', () => {
    expect(() => canonicalize(() => 1)).toThrow(TypeError);
    expect(() => canonicalize(Symbol('x'))).toThrow(TypeError);
  });
});
