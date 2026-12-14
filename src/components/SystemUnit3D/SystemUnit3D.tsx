import { useMemo, useState, type Dispatch } from 'react';
import { isFaultResolved, type RigAction } from '../../engine';
import type { RigState } from '../../types/rig';
import {
  CASE_NODE_DESCRIPTORS,
  getCaseOverviewSummary,
  type InspectableCaseZoneId,
} from '../../utils/case3d';
import { PostCardWidget } from '../PostCardWidget';
import { CaseScene3D } from './CaseScene3D';

interface SystemUnit3DProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

export function SystemUnit3D({ state, dispatch }: SystemUnit3DProps) {
  const [hoveredZone, setHoveredZone] = useState<InspectableCaseZoneId | null>(
    null,
  );
  const { activeZoomZone } = state;
  const summary = useMemo(() => getCaseOverviewSummary(state), [state]);
  const faultResolved = state.mode === 'training' && isFaultResolved(state);

  const trainingStatusText = faultResolved
    ? 'Задача решена ✓'
    : state.isMysteryFault
      ? 'Тренировка: найдите неисправность'
      : 'Тренировка: сценарий активен';

  return (
    <section
      className="panel schematic-panel system-unit-panel"
      aria-label="Интерактивный 3D-стенд системного блока"
    >
      <div className="panel-header system-unit-header">
        <div className="system-unit-title-bar">
          <div className="system-unit-title-left">
            <h2 className="panel-title">Системный блок</h2>
            {activeZoomZone !== 'overview' ? (
              <span className="breadcrumb-current">
                {CASE_NODE_DESCRIPTORS[activeZoomZone].titleRu}
              </span>
            ) : (
              <span className="system-unit-mobo-chip">
                {summary.motherboardName
                  ? `${summary.motherboardName} (${summary.motherboardSocket})`
                  : 'Корпус без платы'}
              </span>
            )}
          </div>

          {state.mode === 'training' && state.activeFaultId && (
            <span
              data-testid="training-status-pill"
              className={`status-pill ${faultResolved ? 'pill-ok' : 'pill-training'}`}
            >
              {trainingStatusText}
            </span>
          )}
        </div>

        <PostCardWidget state={state} />
      </div>

      <div className="schematic-body system-unit-body">
        <div className="system-unit-stage-wrap">
          {activeZoomZone !== 'overview' && (
            <button
              type="button"
              data-testid="system-unit-back-btn"
              className="scene3d-back-btn"
              onClick={() =>
                dispatch({ type: 'SET_ZOOM_ZONE', zone: 'overview' })
              }
            >
              <span className="scene3d-back-arrow" aria-hidden="true">
                ←
              </span>
              <span>Обзор 3D</span>
            </button>
          )}
          <CaseScene3D
            state={state}
            dispatch={dispatch}
            hoveredZone={hoveredZone}
            onHoverZone={setHoveredZone}
          />
        </div>
      </div>
    </section>
  );
}
