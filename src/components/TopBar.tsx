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
  solvedCount: number;
  totalFaults: number;
  audioEnabled: boolean;
  workbenchOpen: boolean;
  onToggleAudio: () => void;
  onOpenProgress: () => void;
  onToggleWorkbench: () => void;
}

export function TopBar({
  state,
  dispatch,
  solvedCount,
  totalFaults,
  audioEnabled,
  workbenchOpen,
  onToggleAudio,
  onOpenProgress,
  onToggleWorkbench,
}: TopBarProps) {
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  const isPoweredOn = state.powerState === 'on';
  const faultResolved = state.mode === 'training' && isFaultResolved(state);
  const hideMysterySelection =
    state.mode === 'training' &&
    state.isMysteryFault &&
    !faultResolved &&
    !state.hintUsedForCurrentFault;

  return (
    <header className="topbar" data-testid="topbar">
      <div className="topbar-bar">
        {/* Primary workshop controls: Brand, Mode, Power */}
        <div className="topbar-primary">
          <div className="topbar-brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="2.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <rect x="8" y="8" width="8" height="8" rx="1" fill="currentColor" />
                <path
                  d="M7 1v2M12 1v2M17 1v2M7 21v2M12 21v2M17 21v2M1 7h2M1 12h2M1 17h2M21 7h2M21 12h2M21 17h2"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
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

          <div
            className="topbar-group power-controls"
            role="group"
            aria-label="Управление питанием"
          >
            <button
              type="button"
              data-testid="power-btn"
              className={`btn btn-xs power-main-btn ${isPoweredOn ? 'btn-danger' : 'btn-emerald'}`}
              onClick={() => dispatch({ type: 'TOGGLE_POWER' })}
            >
              <span
                className={`power-dot ${isPoweredOn ? 'on' : 'off'}`}
                aria-hidden="true"
              />
              {isPoweredOn ? 'Выключить' : 'Включить'}
            </button>
            <button
              type="button"
              data-testid="restart-btn"
              className="btn btn-xs btn-secondary"
              title="Перезагрузить ПК"
              aria-label="Перезагрузить ПК"
              onClick={() => dispatch({ type: 'RESTART' })}
            >
              ↻
            </button>
          </div>
        </div>

        {/* Secondary workshop tools: inline on desktop, collapsible on mobile */}
        <div
          className={`topbar-secondary ${mobileToolsOpen ? 'mobile-expanded' : ''}`}
        >
          <span className="topbar-divider" aria-hidden="true" />

          <div
            className="segmented-track presets-group"
            role="group"
            aria-label="Пресеты стенда"
          >
            <button
              type="button"
              data-testid="preset-working-btn"
              className="btn btn-xs btn-seg btn-seg-idle"
              title="Загрузить исправную сборку"
              onClick={() =>
                dispatch({ type: 'LOAD_PRESET', preset: 'working' })
              }
            >
              Рабочий
            </button>
            <button
              type="button"
              data-testid="preset-random-btn"
              className="btn btn-xs btn-seg btn-seg-idle"
              title="Собрать случайную совместимую конфигурацию"
              onClick={() =>
                dispatch({ type: 'LOAD_PRESET', preset: 'random' })
              }
            >
              Случайный
            </button>
            <button
              type="button"
              data-testid="preset-empty-btn"
              className="btn btn-xs btn-seg btn-seg-idle"
              title="Очистить системный блок"
              onClick={() => dispatch({ type: 'LOAD_PRESET', preset: 'empty' })}
            >
              Пустой
            </button>
          </div>

          <span className="topbar-divider" aria-hidden="true" />

          <div
            className="topbar-group fault-controls"
            role="group"
            aria-label="Сценарии неисправностей"
          >
            <button
              type="button"
              data-testid="random-fault-btn"
              className="btn btn-xs btn-amber"
              title="Запустить случайную неисправность"
              onClick={() => dispatch({ type: 'START_FAULT_SCENARIO' })}
            >
              Сбой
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

            <button
              type="button"
              data-testid="progress-btn"
              className="btn btn-xs btn-secondary"
              onClick={onOpenProgress}
            >
              Прогресс: {solvedCount}/{totalFaults}
            </button>

            <button
              type="button"
              data-testid="audio-toggle-btn"
              className="btn btn-xs btn-ghost"
              aria-pressed={audioEnabled}
              title={
                audioEnabled
                  ? 'Отключить звук спикера POST'
                  : 'Включить звук спикера POST'
              }
              onClick={onToggleAudio}
            >
              {audioEnabled ? 'Звук: вкл' : 'Звук: тихо'}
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
