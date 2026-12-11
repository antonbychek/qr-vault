import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

interface QrViewProps {
  frames: string[];
  fps?: number;
}

export function QrView({ frames, fps = 8 }: QrViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!canvasRef.current || frames.length === 0) return;
    void QRCode.toCanvas(canvasRef.current, frames[index % frames.length]!, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b0d12', light: '#ffffff' },
    });
  }, [frames, index]);

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((value) => (value + 1) % frames.length);
    }, Math.max(80, 1000 / fps));
    return () => window.clearInterval(timer);
  }, [playing, frames.length, fps]);

  if (frames.length === 0) {
    return <div className="qr-placeholder">Нет данных для QR</div>;
  }

  return (
    <div className="qr-view">
      <div className="qr-canvas-wrap">
        <canvas ref={canvasRef} aria-label="QR-код для синхронизации" />
      </div>
      <div className="qr-meta">
        <span>
          Кадр {Math.min(index + 1, frames.length)} / {frames.length}
        </span>
        {frames.length > 1 && (
          <button type="button" className="link" onClick={() => setPlaying((value) => !value)}>
            {playing ? 'Пауза' : 'Продолжить'}
          </button>
        )}
      </div>
      {frames.length > 1 && (
        <p className="hint">
          Держите телефон напротив экрана. Кадры меняются автоматически — сканируйте,
          пока прогресс не дойдёт до 100%.
        </p>
      )}
    </div>
  );
}
