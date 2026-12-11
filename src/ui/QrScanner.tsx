import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface QrScannerProps {
  active: boolean;
  onFrame(text: string): void;
  onStop(): void;
}

export function QrScanner({ active, onFrame, onStop }: QrScannerProps) {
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

    const tick = (): void => {
      if (!running) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA) {
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width && height) {
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (context) {
            context.drawImage(video, 0, 0, width, height);
            const image = context.getImageData(0, 0, width, height);
            const code = jsQR(image.data, width, height, { inversionAttempts: 'dontInvert' });
            const now = performance.now();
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
          throw new Error('Камера недоступна в этом браузере.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!running) {
          stream.getTracks().forEach((track) => track.stop());
          return;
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
            ? 'Доступ к камере запрещён. Разрешите камеру в настройках браузера.'
            : cause instanceof Error
              ? cause.message
              : 'Не удалось открыть камеру.';
        setError(message);
      }
    })();

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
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
            Закрыть
          </button>
        </div>
      )}
      {!error && (
        <div className="scanner-actions">
          <span className="hint">Наведите камеру на QR-код</span>
          <button type="button" className="secondary" onClick={onStop}>
            Остановить
          </button>
        </div>
      )}
    </div>
  );
}
