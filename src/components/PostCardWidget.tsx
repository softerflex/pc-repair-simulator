import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  POST_CODE_REFERENCE,
  getPostCardSnapshot,
  isFaultResolved,
} from '../engine';
import type { RigState } from '../types/rig';
import { getShortPostBeepLabelRu } from '../utils/postAudio';

interface PostCardWidgetProps {
  state: RigState;
  powerControl?: ReactNode;
}

const RAIL_LABELS: { key: keyof ReturnType<typeof getPostCardSnapshot>['rails']; label: string; tone: 'green' | 'amber' | 'red' }[] = [
  { key: 'sb3v3', label: '3V3SB', tone: 'amber' },
  { key: 'v12', label: '+12V', tone: 'green' },
  { key: 'v5', label: '+5V', tone: 'green' },
  { key: 'v33', label: '+3.3V', tone: 'green' },
  { key: 'clk', label: 'CLK', tone: 'green' },
  { key: 'rst', label: 'RST', tone: 'red' },
];

export function PostCardWidget({ state, powerControl }: PostCardWidgetProps) {
  const [refOpen, setRefOpen] = useState(false);
  const snapshot = getPostCardSnapshot(state);
  const sequenceKey = snapshot.sequence.join(',');
  const [displayedCode, setDisplayedCode] = useState(snapshot.code);
  const lastAnimatedCycleRef = useRef(state.bootCycleId);

  // Animate brief realistic POST hex sequence on fresh power-on/restart
  useEffect(() => {
    if (
      state.bootCycleId !== lastAnimatedCycleRef.current &&
      snapshot.sequence.length > 1
    ) {
      lastAnimatedCycleRef.current = state.bootCycleId;
      let idx = 0;
      setDisplayedCode(snapshot.sequence[0]);
      const timer = window.setInterval(() => {
        idx += 1;
        if (idx >= snapshot.sequence.length - 1) {
          setDisplayedCode(snapshot.code);
          window.clearInterval(timer);
        } else {
          setDisplayedCode(snapshot.sequence[idx]);
        }
      }, 45);
      return () => window.clearInterval(timer);
    }

    setDisplayedCode(snapshot.code);
  }, [state.bootCycleId, snapshot.code, sequenceKey]);

  useEffect(() => {
    if (!refOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setRefOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [refOpen]);

  const { postResult, powerState } = state;
  const hideSpoilers = state.mode === 'training' && !isFaultResolved(state);
  const speakerActive = powerState === 'on' && postResult.fansSpinning;
  const speakerLabel = !speakerActive
    ? 'Тишина'
    : hideSpoilers
      ? getShortPostBeepLabelRu(
          postResult.errorCode,
          postResult.ok,
          postResult.beepCodeRu,
        )
      : (postResult.beepCodeRu ?? 'Тишина');

  const displayLit = displayedCode !== '--';
  const postPowered = powerState === 'on' && postResult.fansSpinning;
  const { ledStatus } = postResult;
  const cpuLedClass = ledStatus.cpu
    ? 'led-error'
    : postPowered
      ? 'led-ok'
      : 'led-off';
  const dramLedClass = ledStatus.dram
    ? 'led-error'
    : postPowered && !ledStatus.cpu
      ? 'led-ok'
      : 'led-off';
  const vgaLedClass = ledStatus.vga
    ? 'led-error'
    : postPowered && !ledStatus.cpu && !ledStatus.dram
      ? 'led-ok'
      : 'led-off';
  const bootLedClass = ledStatus.boot
    ? 'led-error'
    : postPowered && !ledStatus.cpu && !ledStatus.dram && !ledStatus.vga
      ? 'led-ok'
      : 'led-off';

  return (
    <>
      <div
        className="post-card-bar"
        data-testid="post-card"
        aria-label="Диагностическая POST-карта"
      >
        <div className="post-card-left">
          <div className="post-card-board">
            <div className="post-card-display-wrap">
              <span className="post-card-label">POST</span>
              <div
                className={`post-hex-display ${displayLit ? 'lit' : 'off'}`}
                data-testid="post-card-code"
                data-final-code={snapshot.code}
                aria-label={`Код POST-карты: ${displayedCode}`}
              >
                {displayedCode}
              </div>
            </div>

            <div
              className="post-card-rails"
              aria-label="Светодиоды линий питания POST-карты"
            >
              {RAIL_LABELS.map((rail) => {
                const active = snapshot.rails[rail.key];
                return (
                  <div key={rail.key} className="post-rail-item">
                    <span
                      data-testid={`post-rail-${rail.key}`}
                      className={`post-rail-dot ${active ? `on-${rail.tone}` : 'off'}`}
                    />
                    <span className="post-rail-name">{rail.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="ez-debug-strip" aria-label="Индикаторы EZ Debug LED">
            <span className="ez-label">EZ Debug</span>
            <span data-testid="ez-led-cpu" className={`ez-led ${cpuLedClass}`}>
              CPU
            </span>
            <span
              data-testid="ez-led-dram"
              className={`ez-led ${dramLedClass}`}
            >
              DRAM
            </span>
            <span data-testid="ez-led-vga" className={`ez-led ${vgaLedClass}`}>
              VGA
            </span>
            <span
              data-testid="ez-led-boot"
              className={`ez-led ${bootLedClass}`}
            >
              BOOT
            </span>
          </div>
        </div>

        {powerControl && (
          <div
            className="post-card-power-slot"
            role="group"
            aria-label="Управление питанием системного блока"
          >
            {powerControl}
          </div>
        )}

        <div className="post-card-right">
          <button
            type="button"
            data-testid="post-codes-ref-btn"
            className="btn btn-xs btn-secondary post-codes-ref-btn"
            aria-label="Таблица POST-кодов"
            onClick={() => setRefOpen(true)}
          >
            Коды POST
          </button>

          <div
            className="post-speaker-badge"
            data-testid="post-speaker-badge"
            aria-label="Сигнал системного спикера POST"
            title={`Спикер: ${speakerLabel}`}
          >
            <span className="speaker-prefix">Спикер:</span>
            <strong className="post-speaker-value">{speakerLabel}</strong>
          </div>
        </div>
      </div>

      {refOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="post-ref-title"
          data-testid="post-codes-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setRefOpen(false);
            }
          }}
        >
          <div className="modal-card modal-card-wide">
            <div className="modal-header">
              <div>
                <span className="modal-eyebrow">Справочник диагностической POST-карты</span>
                <h2 id="post-ref-title" className="modal-title">
                  Коды AMI UEFI, сигналы спикера и напряжения
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label="Закрыть справочник POST-кодов"
                onClick={() => setRefOpen(false)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              <div className="post-ref-rails-note">
                <strong>Светодиоды на POST-карте:</strong>{' '}
                <code>3V3SB</code> — дежурное питание материнской платы (горит даже при выключенном ПК, если исправны 220В, тумблер БП и ATX 24-pin);{' '}
                <code>+12V / +5V / +3.3V</code> — основные линии БП после включения;{' '}
                <code>CLK</code> — тактовый сигнал шины;{' '}
                <code>RST</code> — удержание сброса (активен при отсутствии старта CPU).
              </div>

              <div className="post-ref-table-wrap">
                <table className="post-ref-table">
                  <thead>
                    <tr>
                      <th>Код</th>
                      <th>Сигнал спикера</th>
                      <th>Этап POST</th>
                      <th>Что проверять при остановке на коде</th>
                    </tr>
                  </thead>
                  <tbody>
                    {POST_CODE_REFERENCE.map((entry) => (
                      <tr key={entry.code}>
                        <td>
                          <code className="post-ref-code">{entry.code}</code>
                        </td>
                        <td className="post-ref-beep-cell">
                          <span className="post-ref-beep">{entry.beepRu}</span>
                        </td>
                        <td>
                          <strong>{entry.stageRu}</strong>
                        </td>
                        <td>{entry.meaningRu}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRefOpen(false)}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
