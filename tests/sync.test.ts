import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/core/canonical';
import { addItem } from '../src/core/items';
import { formatHlc } from '../src/core/hlc';
import { createEmptyState } from '../src/core/state';
import { randomBytes } from '../src/crypto/random';
import { buildSyncPackage, openSyncPackage, SyncKeyMismatchError } from '../src/sync/package';
import { createFrameCollector, encodeFrames, parseFrame } from '../src/sync/frames';

function sampleState() {
  const state = createEmptyState();
  return addItem(state, 'dev-a', {
    type: 'login',
    title: 'Example',
    fields: { username: 'user@example.com', password: 'secret-password' },
    tags: ['work', 'mail'],
  }).state;
}

describe('sync package', () => {
  const dek = randomBytes(32);
  const hlc = formatHlc({ ms: 1_700_000_000_000, counter: 0, deviceId: 'dev-a' });

  it('round-trips an encrypted package', () => {
    const state = sampleState();
    const pkg = buildSyncPackage(state, dek, 'dev-a', hlc);
    const opened = openSyncPackage(dek, pkg.bytes);
    expect(canonicalize(opened.state)).toBe(canonicalize(state));
    expect(opened.envelope.keyId).toBe(state.keyId);
    expect(opened.fingerprint).toBe(pkg.fingerprint);

    const text = new TextDecoder().decode(pkg.bytes);
    expect(text).not.toContain('Example');
    expect(text).not.toContain('secret-password');
  });

  it('rejects a wrong key or a tampered package', () => {
    const pkg = buildSyncPackage(sampleState(), dek, 'dev-a', hlc);
    expect(() => openSyncPackage(randomBytes(32), pkg.bytes)).toThrow();
    const tampered = pkg.bytes.slice();
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;
    expect(() => openSyncPackage(dek, tampered)).toThrow();
  });

  it('detects a package from another vault before decryption', () => {
    const pkg = buildSyncPackage(sampleState(), dek, 'dev-a', hlc);
    expect(() => openSyncPackage(dek, pkg.bytes, 'another-key-id')).toThrow(
      SyncKeyMismatchError,
    );
  });

  it('sends only changes when the peer vector is known', () => {
    const state = sampleState();
    const base = state.items[0]!;
    state.items.push({
      ...base,
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      title: 'Changed later',
      vvec: { 'dev-a': 2 },
    });
    state.devices = [
      {
        deviceId: 'dev-a',
        name: 'A',
        lastSeen: '2026-01-01T00:00:00.000Z',
        lastVvec: { 'dev-a': 2 },
      },
      {
        deviceId: 'dev-b',
        name: 'B',
        lastSeen: '2026-01-01T00:00:00.000Z',
        lastVvec: { 'dev-a': 1 },
      },
    ];

    const pkg = buildSyncPackage(state, dek, 'dev-a', hlc, { peerDeviceId: 'dev-b' });
    const opened = openSyncPackage(dek, pkg.bytes);
    expect(opened.state.items).toHaveLength(1);
    expect(opened.state.items[0]!.title).toBe('Changed later');
  });
});

describe('QR frames', () => {
  const payload = randomBytes(4_000);

  it('encodes and decodes with duplicates and out-of-order frames', () => {
    const frames = encodeFrames(payload);
    expect(frames.length).toBeGreaterThan(1);
    expect(parseFrame(frames[0]!)).not.toBeNull();

    const collector = createFrameCollector();
    let result = collector.add(frames[1]!);
    expect(result.status).toBe('progress');
    collector.add(frames[1]!);
    for (let index = frames.length - 1; index >= 0; index -= 1) {
      result = collector.add(frames[index]!);
    }
    expect(result.status).toBe('complete');
    expect(result.bytes).toEqual(payload);
  });

  it('rejects a corrupted chunk and a foreign package', () => {
    const frames = encodeFrames(payload);
    const collector = createFrameCollector();
    const broken = frames[0]!.slice(0, -1) + (frames[0]!.endsWith('A') ? 'B' : 'A');
    expect(collector.add(broken).status).toBe('error');

    const other = encodeFrames(randomBytes(1_000));
    const mixed = createFrameCollector();
    mixed.add(frames[0]!);
    expect(mixed.add(other[0]!).status).toBe('error');
  });

  it('rejects unknown frame versions', () => {
    const frames = encodeFrames(randomBytes(200));
    expect(parseFrame(frames[0]!.replace('QRV1|1|', 'QRV1|9|'))).toBeNull();
  });
});
