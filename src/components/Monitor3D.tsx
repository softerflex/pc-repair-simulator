import {
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { getGpuById, getMotherboardById } from '../data';
import type { RigAction } from '../engine';
import type { MonitorInput } from '../types/hardware';
import type { RigState } from '../types/rig';
import {
  MONITOR_MAX_YAW,
  MONITOR_MIN_YAW,
  clampMonitorYaw,
  isMonitorRearVisible,
  resolveMonitorCableSelection,
  snapMonitorYaw,
} from '../utils/monitor3d';
import { MonitorScreen } from './MonitorScreen';

export interface Monitor3DProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

const MONITOR_INPUTS: MonitorInput[] = ['VGA', 'HDMI', 'DisplayPort'];

const PORT_META: Record<
  MonitorInput,
  { shortLabel: string; specLabel: string }
> = {
  VGA: { shortLabel: 'VGA', specLabel: 'D-Sub 15-pin' },
  HDMI: { shortLabel: 'HDMI', specLabel: 'HDMI Digital' },
  DisplayPort: { shortLabel: 'DP', specLabel: 'DisplayPort' },
};

function RearVideoPortGraphic({
  port,
  plugged,
}: {
  port: MonitorInput;
  plugged: boolean;
}) {
  return (
    <svg
      viewBox="0 0 64 34"
      className="monitor-rear-port-svg"
      aria-hidden="true"
    >
      {/* Recessed anodized port surround */}
      <rect
        x="1"
        y="2"
        width="50"
        height="30"
        rx="4"
        fill="#14181f"
        stroke="#4b5563"
        strokeWidth="1.2"
      />
      {port === 'VGA' && (
        <g>
          <path
            d="M 8 8 L 44 8 L 41 26 L 11 26 Z"
            fill="#1d4ed8"
            stroke="#60a5fa"
            strokeWidth="1.1"
          />
          {[15, 21, 27, 33, 39].map((cx) => (
            <circle key={`t-${cx}`} cx={cx} cy="13.5" r="1.2" fill="#e5e7eb" />
          ))}
          {[17, 23, 29, 35].map((cx) => (
            <circle key={`b-${cx}`} cx={cx} cy="20.5" r="1.2" fill="#e5e7eb" />
          ))}
        </g>
      )}
      {port === 'HDMI' && (
        <g>
          <path
            d="M 7 10 L 45 10 L 45 19 L 40 24 L 12 24 L 7 19 Z"
            fill="#0b0e13"
            stroke="#9ca3af"
            strokeWidth="1.2"
          />
          <rect x="13" y="15.5" width="26" height="3" rx="1" fill="#d99626" />
        </g>
      )}
      {port === 'DisplayPort' && (
        <g>
          <path
            d="M 7 10 L 45 10 L 45 24 L 14 24 L 7 18 Z"
            fill="#0b0e13"
            stroke="#9ca3af"
            strokeWidth="1.2"
          />
          <rect x="14" y="15.5" width="25" height="3" rx="1" fill="#cbd5e1" />
        </g>
      )}

      {/* Molded cable plug & cord emerging when cable is physically plugged into this port */}
      {plugged && (
        <g>
          <rect
            x="10"
            y="6"
            width="34"
            height="22"
            rx="3"
            fill="#272d36"
            stroke="#e0a426"
            strokeWidth="1.6"
          />
          <rect x="19" y="13" width="16" height="8" rx="1.5" fill="#e0a426" />
          <path
            d="M 44 17 L 62 17"
            stroke="#1f242c"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M 44 17 L 62 17"
            stroke="#525b68"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
        </g>
      )}
    </svg>
  );
}

function RearIecInletGraphic() {
  return (
    <svg
      viewBox="0 0 132 62"
      className="monitor-rear-iec-svg"
      aria-hidden="true"
    >
      {/* Recessed IEC C14 power bay */}
      <rect
        x="2"
        y="5"
        width="74"
        height="50"
        rx="5"
        fill="#14181f"
        stroke="#4b5563"
        strokeWidth="1.3"
      />
      <path
        d="M 12 14 L 66 14 L 66 42 L 58 48 L 20 48 L 12 42 Z"
        fill="#0b0e13"
        stroke="#64748b"
        strokeWidth="1.1"
      />
      {/* Molded IEC C13 AC plug firmly seated inside C14 */}
      <rect
        x="17"
        y="17"
        width="44"
        height="26"
        rx="3"
        fill="#2c323b"
        stroke="#9ca3af"
        strokeWidth="1.2"
      />
      <rect
        x="28"
        y="23"
        width="22"
        height="14"
        rx="2"
        fill="#1b2028"
        stroke="#64748b"
        strokeWidth="1"
      />
      {/* Thick rubber 220V AC cord exiting downward toward workbench */}
      <rect x="61" y="25" width="12" height="10" rx="2" fill="#4b5563" />
      <path
        d="M 73 30 C 98 30, 108 38, 124 58"
        fill="none"
        stroke="#16191e"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M 73 30 C 98 30, 108 38, 124 58"
        fill="none"
        stroke="#525b68"
        strokeWidth="1.6"
        strokeDasharray="4 4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Monitor3D({ state, dispatch }: Monitor3DProps) {
  const [yawDeg, setYawDeg] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startYaw: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startYaw: 0,
  });

  const rearVisible = isMonitorRearVisible(yawDeg);
  const roundedYaw = Math.round(yawDeg);

  const mb = getMotherboardById(state.motherboardId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const { monitor, cables } = state;
  const cableTarget = cables.monitorCable.target;
  const cablePort = cables.monitorCable.port;

  const handleTargetChange = (nextTarget: 'none' | 'mobo' | 'gpu') => {
    const resolved = resolveMonitorCableSelection(
      nextTarget,
      cables.monitorCable.port,
      monitor.inputSource,
      mb,
      gpu,
    );
    dispatch({
      type: 'SET_MONITOR_CABLE',
      target: resolved.target,
      port: resolved.port,
    });
  };

  const handlePortChange = (nextPort: MonitorInput) => {
    const target =
      cableTarget === 'none' ? (gpu ? 'gpu' : 'mobo') : cableTarget;
    dispatch({
      type: 'SET_MONITOR_CABLE',
      target,
      port: nextPort,
    });
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest('button, input, select, label, a, .monitor-screen')) {
      return;
    }

    event.preventDefault();

    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startYaw: yawDeg,
    };
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures in headless tests
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (
      !dragRef.current.active ||
      dragRef.current.pointerId !== event.pointerId
    ) {
      return;
    }
    const deltaX = event.clientX - dragRef.current.startX;
    const nextYaw = clampMonitorYaw(dragRef.current.startYaw + deltaX * 0.75);
    setYawDeg(nextYaw);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (
      !dragRef.current.active ||
      dragRef.current.pointerId !== event.pointerId
    ) {
      return;
    }
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    setIsDragging(false);
    setYawDeg((prev) => snapMonitorYaw(prev));
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture release failures
    }
  };

  return (
    <section
      className="panel monitor-panel monitor-3d-stage"
      data-testid="monitor-3d-stage"
      aria-label="Интерактивный 3D-монитор"
    >
      <div className="monitor-3d-toolbar">
        <div className="monitor-3d-toolbar-info">
          <h2 className="panel-title">Монитор 24&quot;</h2>
          <span className="monitor-yaw-badge" data-testid="monitor-yaw-badge">
            {roundedYaw}° · {rearVisible ? 'Задняя панель' : 'Экран'}
          </span>
        </div>

        <div className="monitor-3d-toolbar-controls">
          <label className="monitor-rotate-slider-wrap">
            <span className="monitor-rotate-slider-label">Угол</span>
            <input
              type="range"
              min={MONITOR_MIN_YAW}
              max={MONITOR_MAX_YAW}
              step={1}
              value={roundedYaw}
              data-testid="monitor-rotate-slider"
              className="monitor-rotate-slider"
              aria-label="Угол поворота монитора в 3D"
              onChange={(e) => setYawDeg(clampMonitorYaw(Number(e.target.value)))}
            />
          </label>

          <button
            type="button"
            data-testid="monitor-rotate-toggle-btn"
            className="btn btn-xs btn-secondary monitor-rotate-toggle-btn"
            onClick={() => setYawDeg(rearVisible ? 0 : 180)}
          >
            {rearVisible ? 'Вернуть к экрану ↺' : 'Повернуть к портам ↻'}
          </button>
        </div>
      </div>

      <div
        className="monitor-3d-viewport"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        {/* Physical monitor assembly: extruded 3D display head firmly attached atop desk stand */}
        <div className="monitor-desk-assembly">
          <div
            className="monitor-3d-body"
            data-testid="monitor-3d-body"
            data-yaw={roundedYaw}
            data-face={rearVisible ? 'rear' : 'front'}
            data-dragging={isDragging ? 'true' : 'false'}
            style={{ transform: `rotateY(${yawDeg}deg)` }}
          >
            {/* Extruded 3D side/top/bottom casing thickness walls visible while rotating */}
            <div className="monitor-3d-edge monitor-3d-edge-left" aria-hidden="true" />
            <div className="monitor-3d-edge monitor-3d-edge-right" aria-hidden="true" />
            <div className="monitor-3d-edge monitor-3d-edge-top" aria-hidden="true" />
            <div className="monitor-3d-edge monitor-3d-edge-bottom" aria-hidden="true" />

            {/* Front Display Face (0°) */}
            <div
              className={`monitor-3d-face monitor-3d-face-front ${rearVisible ? 'is-inactive' : 'is-active'}`}
              data-testid="monitor-front-face"
              aria-hidden={rearVisible ? 'true' : undefined}
            >
              <MonitorScreen state={state} dispatch={dispatch} />
            </div>

            {/* Rear Physical I/O & Power Face (180°, unmirrored) */}
            <div
              className={`monitor-3d-face monitor-3d-face-rear ${rearVisible ? 'is-active' : 'is-inactive'}`}
              data-testid="monitor-rear-panel"
              aria-hidden={!rearVisible ? 'true' : undefined}
              style={{ transform: 'rotateY(180deg) translateZ(7px)' }}
            >
              <div className="monitor-rear-header">
                <div className="monitor-rear-title-group">
                  <span className="monitor-rear-heading">
                    Задняя панель · VESA 100×100
                  </span>
                  <span className="monitor-input-pill">
                    OSD вход: {monitor.inputSource} ·{' '}
                    {monitor.powerOn ? 'ВКЛ' : 'ВЫКЛ'}
                  </span>
                </div>
              </div>

              <div className="monitor-rear-chassis">
                <div className="monitor-rear-io-grid">
                  <div className="monitor-rear-ports-section">
                    <div className="monitor-rear-section-title">
                      Видеовходы (клик — переключить OSD)
                    </div>
                    <div className="monitor-rear-ports-list">
                      {MONITOR_INPUTS.map((port) => {
                        const isActiveInput = monitor.inputSource === port;
                        const isPluggedHere =
                          cableTarget !== 'none' && cablePort === port;

                        return (
                          <button
                            key={port}
                            type="button"
                            data-testid={`monitor-rear-input-${port}`}
                            aria-pressed={isActiveInput}
                            className={`monitor-rear-port-btn ${isActiveInput ? 'is-selected' : ''} ${isPluggedHere ? 'is-plugged' : ''}`}
                            onClick={() =>
                              dispatch({
                                type: 'SET_MONITOR_INPUT',
                                inputSource: port,
                              })
                            }
                          >
                            <RearVideoPortGraphic
                              port={port}
                              plugged={isPluggedHere}
                            />
                            <span className="monitor-rear-port-info">
                              <strong>{port}</strong>
                              <small>{PORT_META[port].specLabel}</small>
                            </span>
                            <span className="monitor-rear-port-badges">
                              {isActiveInput && (
                                <span className="monitor-port-tag monitor-port-tag-active">
                                  {PORT_META[port].shortLabel}
                                </span>
                              )}
                              {isPluggedHere && (
                                <span className="monitor-port-tag monitor-port-tag-plugged">
                                  {cableTarget === 'gpu' ? 'GPU' : 'Плата'}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="monitor-rear-power-section">
                    <div className="monitor-rear-section-title">
                      Питание 220В (IEC C14)
                    </div>
                    <button
                      type="button"
                      data-testid="monitor-rear-power-btn"
                      aria-pressed={monitor.powerOn}
                      className={`monitor-rear-power-btn ${monitor.powerOn ? 'is-on' : 'is-off'}`}
                      onClick={() => dispatch({ type: 'TOGGLE_MONITOR_POWER' })}
                    >
                      <span className="monitor-rear-power-visual">
                        <RearIecInletGraphic />
                        <span
                          className="monitor-rocker-switch"
                          aria-hidden="true"
                        >
                          <span
                            className={`monitor-rocker-half ${monitor.powerOn ? 'active-on' : ''}`}
                          >
                            I
                          </span>
                          <span
                            className={`monitor-rocker-half ${!monitor.powerOn ? 'active-off' : ''}`}
                          >
                            O
                          </span>
                        </span>
                      </span>
                      <span className="monitor-power-btn-text">
                        <strong>
                          Тумблер: {monitor.powerOn ? 'ВКЛ (I)' : 'ВЫКЛ (O)'}
                        </strong>
                        <small>Шнур IEC C13 подключён (220В)</small>
                      </span>
                    </button>
                  </div>
                </div>

                <div className="monitor-rear-cable-section">
                  <div className="monitor-rear-cable-grid">
                    <label className="form-field">
                      <span>Видеовыход на ПК:</span>
                      <select
                        data-testid="monitor-rear-cable-target"
                        className="select-control select-xs"
                        value={cableTarget}
                        onChange={(e) =>
                          handleTargetChange(
                            e.target.value as 'none' | 'mobo' | 'gpu',
                          )
                        }
                      >
                        <option value="none">Не подключён</option>
                        <option value="mobo">
                          Плата (
                          {mb && mb.onboardVideoOutputs.length > 0
                            ? mb.onboardVideoOutputs.join('/')
                            : 'нет'}
                          )
                        </option>
                        <option value="gpu" disabled={!gpu}>
                          Видеокарта (
                          {gpu ? gpu.videoOutputs.join('/') : 'нет'})
                        </option>
                      </select>
                    </label>

                    <label className="form-field">
                      <span>Разъём кабеля:</span>
                      <select
                        data-testid="monitor-rear-cable-port"
                        className="select-control select-xs"
                        value={cablePort ?? monitor.inputSource}
                        disabled={cableTarget === 'none'}
                        onChange={(e) =>
                          handlePortChange(e.target.value as MonitorInput)
                        }
                      >
                        {MONITOR_INPUTS.map((port) => (
                          <option key={port} value={port}>
                            {port}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <p className="monitor-rear-cable-summary">
                    {cableTarget === 'none'
                      ? 'Видеокабель отключён от системного блока.'
                      : `Кабель: ${cableTarget === 'gpu' ? 'видеокарта' : 'мат. плата'} (${cablePort ?? monitor.inputSource}) → монитор (${cablePort ?? monitor.inputSource}).`}
                    {(mb?.onboardVideoOutputs.includes('DVI-D') ||
                      gpu?.videoOutputs.includes('DVI-D')) &&
                      ' · DVI-D монитором не поддерживается.'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Firmly attached brushed aluminum monitor stand & weighted desk base */}
          <div className="monitor-3d-stand" aria-hidden="true">
            <div className="monitor-3d-collar" />
            <div className="monitor-3d-neck" />
            <div className="monitor-3d-base" />
            <div className="monitor-3d-shadow" />
          </div>
        </div>

        <p className="monitor-3d-drag-hint">
          {rearVisible
            ? 'Потяните рамку монитора в сторону или нажмите «Вернуть к экрану»'
            : 'Потяните рамку монитора в сторону или нажмите «Повернуть к портам»'}
        </p>
      </div>
    </section>
  );
}
