import { useEffect, type Dispatch, type ReactNode } from 'react';
import type { RigAction } from '../engine';
import type { RigState } from '../types/rig';
import { WorkbenchPanel } from './WorkbenchPanel';

export interface WorkbenchDrawerProps {
  open: boolean;
  onClose: () => void;
  state: RigState;
  dispatch: Dispatch<RigAction>;
  noticeBanner?: ReactNode;
}

export function WorkbenchDrawer({
  open,
  onClose,
  state,
  dispatch,
  noticeBanner,
}: WorkbenchDrawerProps) {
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

  return (
    <div
      className="workbench-drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className="workbench-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workbench-drawer-title"
        data-testid="workbench-drawer"
      >
        <div className="workbench-drawer-header">
          <div className="workbench-drawer-header-text">
            <h2 id="workbench-drawer-title" className="workbench-drawer-title">
              Верстак и каталог комплектующих
            </h2>
            <p className="workbench-drawer-subtitle">
              Пресеты сборки, текущая конфигурация стенда и каталог компонентов
            </p>
          </div>
          <button
            type="button"
            data-testid="workbench-close-btn"
            className="btn btn-sm btn-secondary workbench-drawer-close-btn"
            aria-label="Закрыть верстак и каталог"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="workbench-drawer-body">
          {noticeBanner ? (
            <div className="workbench-drawer-notices">{noticeBanner}</div>
          ) : null}
          <WorkbenchPanel state={state} dispatch={dispatch} />
        </div>
      </aside>
    </div>
  );
}
