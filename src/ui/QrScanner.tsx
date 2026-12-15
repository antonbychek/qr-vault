import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { translate, useI18n } from '../i18n';

interface QrScannerProps {
  active: boolean;
  onFrame(text: string): void;
  onStop(): void;
}

export function QrScanner({ active, onFrame, onStop }: QrScannerProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameCallback = useRef(onFrame);
  const [error, setError] = useState<string | null>(null);

  frameCallback.current = onFrame;

  useEffect(() => {
    if (!active) return;

    let stream: MediaStream | null = null;
    let running = true;
    let raf = 0;
    let lastText = '';
    let lastAt = 0;
    let lastDecode = 0;
    let wakeLock: { release(): Promise<void> } | null = null;

    const tick = (): void => {
      if (!running) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA) {
        const now = performance.now();
        // Decoding every animation frame is too heavy on phones. 12 decodes/s
        // is enough and leaves CPU for the camera and the UI.
        if (now - lastDecode < 80) {
          raf = requestAnimationFrame(tick);
          return;
        }
        lastDecode = now;

        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width && height) {
          // Downscale: jsQR is much faster on ~800px than on a 1080p frame,
          // while still giving dense QR codes enough pixels per module.
          const scale = Math.min(1, 800 / Math.max(width, height));
          const targetWidth = Math.max(1, Math.round(width * scale));
          const targetHeight = Math.max(1, Math.round(height * scale));
          if (canvas.width !== targetWidth) canvas.width = targetWidth;
          if (canvas.height !== targetHeight) canvas.height = targetHeight;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (context) {
            context.drawImage(video, 0, 0, targetWidth, targetHeight);
            const image = context.getImageData(0, 0, targetWidth, targetHeight);
            const code = jsQR(image.data, targetWidth, targetHeight, {
              inversionAttempts: 'dontInvert',
            });
            if (code?.data && (code.data !== lastText || now - lastAt > 400)) {
              lastText = code.data;
              lastAt = now;
              frameCallback.current(code.data);
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(translate('Камера недоступна в этом браузере.'));
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
        if (!running) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        const track = stream.getVideoTracks()[0];
        if (track) {
          try {
            await track.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet],
            });
          } catch {
            // Not every camera supports explicit focus control.
          }
        }

        try {
          const wakeLockApi = (
            navigator as unknown as {
              wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> };
            }
          ).wakeLock;
          if (wakeLockApi) wakeLock = await wakeLockApi.request('screen');
        } catch {
          // Wake lock is best effort; scanning still works without it.
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        raf = requestAnimationFrame(tick);
      } catch (cause) {
        const message =
          cause instanceof DOMException && cause.name === 'NotAllowedError'
            ? translate('Доступ к камере запрещён. Разрешите камеру в настройках браузера.')
            : cause instanceof Error
              ? cause.message
              : translate('Не удалось открыть камеру.');
        setError(message);
      }
    })();

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      void wakeLock?.release();
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [active]);

  if (!active) return null;

  return (
    <div className="scanner">
      <video ref={videoRef} playsInline muted autoPlay className="scanner-video" />
      <canvas ref={canvasRef} hidden />
      <div className="scanner-overlay" aria-hidden />
      {error && (
        <div className="notice error">
          {error}
          <button type="button" className="link" onClick={onStop}>
            {t('Закрыть')}
          </button>
        </div>
      )}
      {!error && (
        <div className="scanner-actions">
          <span className="hint">{t('Наведите камеру на QR-код')}</span>
          <button type="button" className="secondary" onClick={onStop}>
            {t('Остановить')}
          </button>
        </div>
      )}
    </div>
  );
}
