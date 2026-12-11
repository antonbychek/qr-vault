import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

interface QrViewProps {
  frames: string[];
  fps?: number;
}

const SPEEDS = [1, 2, 3, 5];

export function QrView({ frames, fps = 2 }: QrViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [manual, setManual] = useState(false);
  const [speed, setSpeed] = useState(fps);

  useEffect(() => {
    setIndex(0);
  }, [frames]);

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
    if (manual || !playing || frames.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((value) => (value + 1) % frames.length);
    }, Math.max(200, Math.round(1000 / speed)));
    return () => window.clearInterval(timer);
  }, [manual, playing, frames.length, speed]);

  if (frames.length === 0) {
    return <div className="qr-placeholder">Нет данных для QR</div>;
  }

  const total = frames.length;
  const multi = total > 1;

  return (
    <div className="qr-view">
      <div className="qr-canvas-wrap">
        <canvas ref={canvasRef} aria-label="QR-код для синхронизации" />
      </div>

      <div className="qr-meta">
        <span>
          Кадр {Math.min(index + 1, total)} / {total}
        </span>
      </div>

      {multi && (
        <div className="qr-controls">
          <button
            type="button"
            className={manual ? 'seg active' : 'seg'}
            onClick={() => {
              setManual((value) => !value);
              setPlaying(true);
            }}
          >
            {manual ? 'Ручной режим' : 'Авто'}
          </button>

          {manual ? (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => setIndex((value) => (value - 1 + total) % total)}
              >
                ◀ Назад
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => setIndex((value) => (value + 1) % total)}
              >
                Следующий ▶
              </button>
            </>
          ) : (
            <>
              <button type="button" className="secondary" onClick={() => setPlaying((value) => !value)}>
                {playing ? 'Пауза' : 'Продолжить'}
              </button>
              <label className="speed">
                Скорость
                <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                  {SPEEDS.map((value) => (
                    <option key={value} value={value}>
                      {value} кадр/с
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
      )}

      {multi && (
        <p className="hint">
          {manual
            ? 'Нажимайте «Следующий», когда телефон сообщит о новом кадре. Самый надёжный режим для большого количества кадров.'
            : 'Если телефон не успевает — уменьшите скорость или включите ручной режим.'}
        </p>
      )}
    </div>
  );
}
