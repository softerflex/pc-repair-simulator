import { useEffect, type Dispatch } from 'react';
import { getHint, type RigAction } from '../engine';
import type { ZoomZoneId } from '../types/hardware';
import type { RigState } from '../types/rig';

interface HintModalProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

const ZONE_LABELS: Record<ZoomZoneId, string> = {
  overview: 'Обзор 3D-корпуса',
  cpu_ram: 'CPU и ОЗУ',
  power_panel: 'Питание, F_PANEL и CMOS',
  gpu_pcie: 'Видеокарта (PCIe)',
  storage: 'Накопители (M.2 / SATA)',
  psu_io: 'БП, Rear I/O и монитор',
};

export function HintModal({ state, dispatch }: HintModalProps) {
  useEffect(() => {
    if (!state.hintOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dispatch({ type: 'TOGGLE_HINT', open: false });
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [state.hintOpen, dispatch]);

  if (!state.hintOpen) {
    return null;
  }

  const hint = getHint(state);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hint-modal-title"
      data-testid="hint-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          dispatch({ type: 'TOGGLE_HINT', open: false });
        }
      }}
    >
      <div className="modal-card modal-card-hint">
        <div className="modal-header">
          <div>
            <span className="modal-eyebrow">Диагностическая подсказка</span>
            <h2 id="hint-modal-title" className="modal-title">
              {hint.titleRu}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label="Закрыть подсказку"
            onClick={() => dispatch({ type: 'TOGGLE_HINT', open: false })}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="hint-block">
            <span className="hint-label">Симптом</span>
            <p>{hint.symptomRu}</p>
          </div>
          <div className="hint-block">
            <span className="hint-label">Вероятная причина</span>
            <p>{hint.causeRu}</p>
          </div>
          <div className="hint-block hint-block-action">
            <span className="hint-label">Что нужно сделать</span>
            {hint.stepsRu.length > 0 ? (
              <ol className="hint-steps-list">
                {hint.stepsRu.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            ) : (
              <p>{hint.actionRu}</p>
            )}
          </div>
          <div className="hint-block hint-block-theory">
            <span className="hint-label">Теория для демоэкзамена</span>
            <p>{hint.theoryRu}</p>
          </div>
        </div>

        <div className="modal-footer modal-footer-between">
          <div className="hint-target-zone" data-testid="hint-target-zone">
            Рекомендуемый узел в 3D-корпусе:{' '}
            <strong>{ZONE_LABELS[hint.targetZone]}</strong>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => dispatch({ type: 'TOGGLE_HINT', open: false })}
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
