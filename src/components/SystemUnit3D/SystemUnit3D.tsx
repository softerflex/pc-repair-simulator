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
import { CloseUpActionStrip } from './CloseUpActionStrip';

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
  const isTraining = state.mode === 'training' && !faultResolved;

  const m2Count = summary.drives.filter(
    (d) => d.interfaceLabel === 'M.2 NVMe',
  ).length;
  const sataCount = summary.drives.length - m2Count;

  const zoneStatusText: Record<InspectableCaseZoneId, string> = {
    cpu_ram: `CPU и ОЗУ: ${summary.cpuName ?? 'сокет пуст'} · Кулер: ${summary.coolerName ?? 'нет'} · ОЗУ: ${summary.ramTotalGb} ГБ (${summary.ramCount} шт.)`,
    power_panel:
      'Питание и F_PANEL: разъёмы ATX 24-pin, CPU_PWR (4+4 EPS), CMOS и колодка передней панели.',
    gpu_pcie: summary.gpuName
      ? `Видеокарта: ${summary.gpuName} (${summary.gpuVramGb} ГБ) — нажмите для осмотра PCIe x16 и питания.`
      : 'Слот PCIe x16 свободен (используется встроенная графика CPU при наличии).',
    storage: `Накопители: ${summary.drives.length} шт. (M.2: ${m2Count}, SATA: ${sataCount}) — нажмите для проверки кабелей.`,
    psu_io: `БП: ${summary.psuName ? `${summary.psuName} (${summary.psuWattage} Вт)` : 'нет'} · Задняя панель Rear I/O и периферия.`,
  };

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
              <div className="breadcrumb-inline">
                <button
                  type="button"
                  data-testid="system-unit-back-btn"
                  className="breadcrumb-back"
                  onClick={() =>
                    dispatch({ type: 'SET_ZOOM_ZONE', zone: 'overview' })
                  }
                >
                  ← Обзор 3D
                </button>
                <span className="breadcrumb-sep">/</span>
                <span className="breadcrumb-current">
                  {CASE_NODE_DESCRIPTORS[activeZoomZone].titleRu}
                </span>
              </div>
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
        <CaseScene3D
          state={state}
          dispatch={dispatch}
          hoveredZone={hoveredZone}
          onHoverZone={setHoveredZone}
        />

        {activeZoomZone === 'overview' ? (
          <div
            className="overview-status-bar"
            data-testid="case-overview-status"
          >
            <span className="overview-status-label">
              {hoveredZone
                ? 'Узел:'
                : isTraining
                  ? 'Диагностика:'
                  : 'Обзор:'}
            </span>
            <span className="overview-status-text">
              {hoveredZone
                ? zoneStatusText[hoveredZone]
                : 'Нажмите на компонент внутри 3D-корпуса, чтобы приблизить его и увидеть кабели и разъёмы.'}
            </span>
          </div>
        ) : (
          <CloseUpActionStrip state={state} dispatch={dispatch} />
        )}
      </div>
    </section>
  );
}
