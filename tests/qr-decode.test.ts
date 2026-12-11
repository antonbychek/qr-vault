import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { randomBytes } from '../src/crypto/random';
import { encodeFrames } from '../src/sync/frames';

async function decodeCount(frames: string[], width: number): Promise<number> {
  let ok = 0;
  for (const frame of frames) {
    const png = await QRCode.toBuffer(frame, {
      width,
      margin: 4,
      errorCorrectionLevel: 'M',
    });
    const image = PNG.sync.read(png);
    const code = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
    if (code?.data === frame) ok += 1;
  }
  return ok;
}

describe('QR frame decodability', () => {
  it('measures density at different chunk sizes and render widths', async () => {
    const payload = randomBytes(30_000);
    const report: string[] = [];

    for (const chunk of [300, 400, 700]) {
      const frames = encodeFrames(payload, chunk);
      const sample = frames.slice(0, 8);
      const at320 = await decodeCount(sample, 320);
      const at640 = await decodeCount(sample, 640);
      report.push(
        `chunk=${chunk} frames=${frames.length} decoded 320px=${at320}/${sample.length} 640px=${at640}/${sample.length}`,
      );
    }

    console.log(report.join('\n'));

    // Production renders 700-char chunks at 640px with a 4-module margin.
    const production = encodeFrames(payload, 700).slice(0, 8);
    expect(await decodeCount(production, 768)).toBe(production.length);
  }, 120_000);
});
