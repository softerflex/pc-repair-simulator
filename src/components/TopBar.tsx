import { useState, type Dispatch } from 'react';
import {
  ALL_FAULT_IDS,
  FAULT_CATALOG,
  isFaultResolved,
  type RigAction,
} from '../engine';
import type { FaultId, RigState } from '../types/rig';

interface TopBarProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
  workbenchOpen: boolean;
  onToggleWorkbench: () => void;
}

export function TopBar({
  state,
  dispatch,
  workbenchOpen,
  onToggleWorkbench,
}: TopBarProps) {
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  const faultResolved = state.mode === 'training' && isFaultResolved(state);
  const hideMysterySelection =
    state.mode === 'training' &&
    state.isMysteryFault &&
    !faultResolved &&
    !state.hintUsedForCurrentFault;

  return (
    <header className="topbar" data-testid="topbar">
      <div className="topbar-bar">
        {/* Primary workshop controls: Brand, Mode */}
        <div className="topbar-primary">
          <div className="topbar-brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
                <rect
                  x="4"
                  y="4"
                  width="16"
                  height="16"
                  rx="1"
                  stroke="currentColor"
                  strokeWidth="1.75"
                />
                <rect x="8.5" y="8.5" width="7" height="7" fill="#d95f18" />
                <path
                  d="M8 1.5v2.5M12 1.5v2.5M16 1.5v2.5M8 20v2.5M12 20v2.5M16 20v2.5M1.5 8H4M1.5 12H4M1.5 16H4M20 8h2.5M20 12h2.5M20 16h2.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="square"
                />
              </svg>
            </span>
            <h1 className="brand-title">ПК-Стенд</h1>
          </div>

          <div
            className="segmented-track mode-switcher"
            role="group"
            aria-label="Режим работы"
          >
            <button
              type="button"
              data-testid="mode-free-btn"
              className={`btn btn-xs btn-seg ${state.mode === 'free' ? 'btn-active-cyan' : 'btn-seg-idle'}`}
              onClick={() => dispatch({ type: 'SET_MODE', mode: 'free' })}
            >
              Сборка
            </button>
            <button
              type="button"
              data-testid="mode-training-btn"
              className={`btn btn-xs btn-seg ${state.mode === 'training' ? 'btn-active-amber' : 'btn-seg-idle'}`}
              onClick={() => dispatch({ type: 'SET_MODE', mode: 'training' })}
            >
              Тренировка
            </button>
          </div>
        </div>

        {/* Secondary workshop tools: inline on desktop, collapsible on mobile */}
        <div
          className={`topbar-secondary ${mobileToolsOpen ? 'mobile-expanded' : ''}`}
        >
          <span className="topbar-divider" aria-hidden="true" />

          <div
            className="topbar-group fault-controls"
            role="group"
            aria-label="Сценарии неисправностей"
          >
            <button
              type="button"
              data-testid="random-fault-btn"
              className="btn btn-xs btn-amber random-fault-btn"
              title="Запустить случайную неисправность для диагностики"
              onClick={() => dispatch({ type: 'START_FAULT_SCENARIO' })}
            >
              <span className="signal-dot" aria-hidden="true" />
              <span>Случайный сбой</span>
            </button>

            <label className="sr-only" htmlFor="fault-select-input">
              Выбор сценария неисправности
            </label>
            <select
              id="fault-select-input"
              data-testid="fault-select"
              className="select-control select-xs topbar-fault-select"
              aria-label="Выбор сценария неисправности"
              value={hideMysterySelection ? '' : (state.activeFaultId ?? '')}
              onChange={(e) => {
                const val = e.target.value as FaultId | '';
                if (val) {
                  dispatch({
                    type: 'START_FAULT_SCENARIO',
                    faultId: val,
                    isMystery: false,
                  });
                }
              }}
            >
              <option value="">
                {hideMysterySelection ? 'Скрытый сбой...' : 'Сценарий...'}
              </option>
              {ALL_FAULT_IDS.map((faultId) => (
                <option key={faultId} value={faultId}>
                  {FAULT_CATALOG[faultId].titleRu}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="hint-btn"
              className="btn btn-xs btn-indigo"
              onClick={() => dispatch({ type: 'TOGGLE_HINT' })}
            >
              Подсказка
            </button>
          </div>
        </div>

        {/* Always-accessible Workbench & Mobile Tools row */}
        <div className="topbar-end">
          <button
            type="button"
            data-testid="topbar-tools-toggle"
            className="btn btn-xs btn-secondary mobile-tools-toggle-btn"
            aria-expanded={mobileToolsOpen}
            onClick={() => setMobileToolsOpen((prev) => !prev)}
          >
            {mobileToolsOpen ? 'Скрыть ▴' : 'Сценарии ▾'}
          </button>

          <button
            type="button"
            data-testid="workbench-toggle-btn"
            className={`btn btn-xs workbench-toggle-btn ${workbenchOpen ? 'active' : ''}`}
            aria-expanded={workbenchOpen}
            onClick={onToggleWorkbench}
          >
            Верстак
          </button>
        </div>
      </div>
    </header>
  );
}
