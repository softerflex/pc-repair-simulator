import { useEffect, type Dispatch } from 'react';
import { ALL_FAULT_IDS, FAULT_CATALOG, type RigAction } from '../engine';
import type { FaultId } from '../types/rig';
import {
  getProgressCounts,
  type TrainingProgressMap,
} from '../utils/progressStorage';

interface ProgressModalProps {
  open: boolean;
  progress: TrainingProgressMap;
  activeFaultId: FaultId | null;
  onClose: () => void;
  onReset: () => void;
  dispatch: Dispatch<RigAction>;
}

export function ProgressModal({
  open,
  progress,
  activeFaultId,
  onClose,
  onReset,
  dispatch,
}: ProgressModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const counts = getProgressCounts(progress);

  const handleLaunch = (faultId: FaultId) => {
    dispatch({ type: 'START_FAULT_SCENARIO', faultId, isMystery: false });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="progress-modal-title"
      data-testid="progress-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-header">
          <div>
            <span className="modal-eyebrow">Подготовка к демоэкзамену</span>
            <h2 id="progress-modal-title" className="modal-title">
              Журнал подготовки ({counts.solved} / {counts.total})
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label="Закрыть журнал подготовки"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="progress-summary-bar">
          <div className="progress-stat">
            <span>Всего решено</span>
            <strong>
              {counts.solved} / {counts.total}
            </strong>
          </div>
          <div className="progress-stat progress-stat-ok">
            <span>Самостоятельно</span>
            <strong>{counts.independent}</strong>
          </div>
          <div className="progress-stat progress-stat-warn">
            <span>С подсказкой</span>
            <strong>{counts.withHint}</strong>
          </div>
          <div className="progress-stat">
            <span>Осталось</span>
            <strong>{counts.total - counts.solved}</strong>
          </div>
        </div>

        <div className="progress-bar-track" aria-hidden="true">
          <div
            className="progress-bar-fill"
            style={{
              width: `${Math.round((counts.solved / Math.max(1, counts.total)) * 100)}%`,
            }}
          />
        </div>

        <div className="progress-list">
          {ALL_FAULT_IDS.map((faultId, idx) => {
            const entry = FAULT_CATALOG[faultId];
            const status = progress[faultId];
            const isCurrent = activeFaultId === faultId;
            return (
              <div
                key={faultId}
                className={`progress-row ${isCurrent ? 'current' : ''}`}
                data-testid={`progress-row-${faultId}`}
              >
                <div className="progress-row-info">
                  <span className="progress-row-num">#{idx + 1}</span>
                  <div>
                    <strong>{entry.titleRu}</strong>
                    <span className="progress-row-desc">{entry.descriptionRu}</span>
                  </div>
                </div>
                <div className="progress-row-actions">
                  <span
                    className={`badge ${
                      status === 'solved_independent'
                        ? 'badge-ok'
                        : status === 'solved_with_hint'
                          ? 'badge-warn'
                          : 'badge-neutral'
                    }`}
                  >
                    {status === 'solved_independent'
                      ? 'Самостоятельно ✓'
                      : status === 'solved_with_hint'
                        ? 'С подсказкой ✓'
                        : 'Не решено'}
                  </span>
                  <button
                    type="button"
                    data-testid={`progress-launch-${faultId}`}
                    className="btn btn-xs btn-secondary"
                    onClick={() => handleLaunch(faultId)}
                  >
                    Запустить
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-footer modal-footer-between">
          <button
            type="button"
            data-testid="progress-reset-btn"
            className="btn btn-sm btn-ghost-danger"
            onClick={onReset}
          >
            Сбросить прогресс
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
