import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useI18n } from '../i18n';

interface QrViewProps {
  frames: string[];
  fps?: number;
}

const SPEEDS = [1, 2, 3, 5];

export function QrView({ frames, fps = 2 }: QrViewProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [manual, setManual] = useState(false);
  const [speed, setSpeed] = useState(fps);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [frames]);

  useEffect(() => {
    if (!canvasRef.current || frames.length === 0) return;
    void QRCode.toCanvas(canvasRef.current, frames[index % frames.length]!, {
      // Render larger than the CSS size: dense QR codes are much easier for
      // a phone camera when every module has more pixels.
      width: 768,
      // A camera needs the standard 4-module quiet zone around the code.
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b0d12', light: '#ffffff' },
    }).then(() => {
      // qrcode writes inline width/height styles that override our responsive
      // CSS. Drop them so the canvas scales to the available space.
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.style.removeProperty('width');
        canvas.style.removeProperty('height');
      }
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
    return <div className="qr-placeholder">{t('Нет данных для QR')}</div>;
  }

  const total = frames.length;
  const multi = total > 1;

  return (
    <div className="qr-view">
      <div className="qr-canvas-wrap">
        <canvas ref={canvasRef} aria-label={t('QR-код для синхронизации')} />
      </div>

      <div className="qr-meta">
        <span>
          {t('Кадр {current} / {total}', { current: Math.min(index + 1, total), total })}
        </span>
        {!playing && !manual && multi && <span className="badge">{t('на паузе')}</span>}
      </div>

      {multi && (
        <div className="qr-controls">
          <button
            type="button"
            className={manual ? 'seg active' : 'seg'}
            onClick={() => {
              setManual((value) => !value);
              setPlaying(false);
            }}
          >
            {manual ? t('Ручной режим') : t('Авто')}
          </button>

          {manual ? (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => setIndex((value) => (value - 1 + total) % total)}
              >
                {t('◀ Назад')}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => setIndex((value) => (value + 1) % total)}
              >
                {t('Следующий ▶')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setIndex(0);
                  setPlaying(true);
                }}
              >
                {t('▶ Начать показ')}
              </button>
              <button type="button" className="secondary" onClick={() => setPlaying((value) => !value)}>
                {playing ? t('Пауза') : t('Продолжить')}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setIndex(0);
                  setPlaying(false);
                }}
              >
                {t('Сначала')}
              </button>
              <label className="speed">
                {t('Скорость')}
                <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                  {SPEEDS.map((value) => (
                    <option key={value} value={value}>
                      {t('{count} кадр/с', { count: value })}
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
            ? t(
                'Нажимайте «Следующий», когда телефон сообщит о новом кадре. Самый надёжный режим для большого количества кадров.',
              )
            : t(
                'Наведите телефон, затем нажмите «Начать показ». Если телефон не успевает — 1 кадр/с или ручной режим.',
              )}
        </p>
      )}
    </div>
  );
}
