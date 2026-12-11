/**
 * Canonical JSON (SPEC §4.5.4).
 *
 * - object keys are sorted by code units;
 * - strings are NFC-normalized;
 * - numbers must be finite integers;
 * - undefined object properties are omitted;
 * - arrays keep their order (callers sort unordered collections).
 */
export function canonicalize(value: unknown): string {
  return write(value);
}

function write(value: unknown): string {
  if (value === null) return 'null';

  switch (typeof value) {
    case 'string':
      return JSON.stringify(value.normalize('NFC'));
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number': {
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        throw new TypeError(`canonicalize: only finite integers are allowed, got ${value}`);
      }
      return String(value);
    }
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((entry) => (entry === undefined ? 'null' : write(entry))).join(',')}]`;
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort();
      const body = keys
        .map((key) => `${JSON.stringify(key.normalize('NFC'))}:${write(record[key])}`)
        .join(',');
      return `{${body}}`;
    }
    default:
      throw new TypeError(`canonicalize: unsupported type ${typeof value}`);
  }
}

const encoder = new TextEncoder();

export function canonicalBytes(value: unknown): Uint8Array {
  return encoder.encode(canonicalize(value));
}

export function sortById<T extends { id: string }>(values: T[]): T[] {
  return [...values].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
