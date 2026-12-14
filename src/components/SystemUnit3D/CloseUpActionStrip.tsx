import type { Dispatch } from 'react';
import {
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getRamById,
  getStorageById,
} from '../../data';
import {
  getRequiredGpuPcieConnectors,
  isFaultResolved,
  type RigAction,
} from '../../engine';
import type { MonitorInput } from '../../types/hardware';
import type { RigState } from '../../types/rig';
import { resolveMonitorCableSelection } from '../../utils/monitor3d';
import {
  formatVideoPortLabel,
  getDimmSlotNames,
  getGpuVideoOutputsSummary,
} from '../../utils/portLabels';

interface CloseUpActionStripProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

const MONITOR_INPUTS: MonitorInput[] = ['VGA', 'HDMI', 'DisplayPort'];

export function CloseUpActionStrip({
  state,
  dispatch,
}: CloseUpActionStripProps) {
  const zone = state.activeZoomZone;
  if (zone === 'overview') return null;

  const isTraining = state.mode === 'training' && !isFaultResolved(state);
  const mb = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;

  if (zone === 'cpu_ram') {
    const slotCount = mb?.memorySlots ?? 4;
    const slotNames = getDimmSlotNames(slotCount);

    return (
      <div className="closeup-strip zone-view" data-testid="closeup-strip-cpu_ram">
        <div className="closeup-strip-meta">
          <span>
            <strong>{cpu ? cpu.name : 'CPU не установлен'}</strong>
            {' · '}
            {cooler ? cooler.name : 'без кулера'}
            {mb ? ` · ${mb.memoryType}` : ''}
          </span>
        </div>
        <div className="closeup-strip-actions">
          <button
            type="button"
            data-testid="toggle-cpu-fan"
            className="btn btn-xs btn-secondary"
            onClick={() => dispatch({ type: 'TOGGLE_CPU_FAN' })}
          >
            {isTraining
              ? 'Разъём CPU_FAN (4-pin)'
              : state.cables.cpuFanConnected
                ? 'Откл. CPU_FAN'
                : 'Подкл. CPU_FAN'}
          </button>

          {state.ramSticks
            .slice()
            .sort((a, b) => a.slotIndex - b.slotIndex)
            .map((stick) => {
              const spec = getRamById(stick.ramId);
              const slotLabel =
                slotNames[stick.slotIndex] ?? `DIMM_${stick.slotIndex + 1}`;
              return (
                <button
                  key={stick.slotIndex}
                  type="button"
                  data-testid={`toggle-ram-seat-${stick.slotIndex}`}
                  className="btn btn-xs btn-secondary"
                  title={
                    spec
                      ? `${slotLabel}: ${spec.name} — проверить посадку`
                      : `${slotLabel} — проверить посадку`
                  }
                  onClick={() =>
                    dispatch({
                      type: 'TOGGLE_RAM_SEATED',
                      slotIndex: stick.slotIndex,
                    })
                  }
                >
                  {isTraining
                    ? `${slotLabel} · нажать`
                    : `${slotLabel}: ${stick.seated ? 'ослабить' : 'защёлкнуть'}`}
                </button>
              );
            })}

          {!isTraining && cpu && (
            <button
              type="button"
              className="btn btn-xs btn-ghost-danger"
              onClick={() => dispatch({ type: 'INSTALL_CPU', cpuId: null })}
            >
              Снять CPU
            </button>
          )}
          {!isTraining && cooler && (
            <button
              type="button"
              className="btn btn-xs btn-ghost-danger"
              onClick={() => dispatch({ type: 'INSTALL_COOLER', coolerId: null })}
            >
              Снять кулер
            </button>
          )}
        </div>
      </div>
    );
  }

  if (zone === 'power_panel') {
    const { cables } = state;
    return (
      <div className="closeup-strip zone-view" data-testid="closeup-strip-power_panel">
        <div className="closeup-strip-meta">
          <span>
            Осмотрите контакты на 3D-плате и нажмите на штекер или кнопку ниже
          </span>
        </div>
        <div className="closeup-strip-actions">
          <button
            type="button"
            data-testid="toggle-atx-24pin"
            className="btn btn-xs btn-secondary"
            onClick={() => dispatch({ type: 'TOGGLE_ATX_24PIN' })}
          >
            {isTraining
              ? 'ATX_PWR1 24-pin'
              : cables.atx24Pin
                ? 'Откл. ATX 24-pin'
                : 'Подкл. ATX 24-pin'}
          </button>
          <button
            type="button"
            data-testid="toggle-eps-cpu"
            className="btn btn-xs btn-secondary"
            onClick={() => dispatch({ type: 'TOGGLE_EPS_CPU' })}
          >
            {isTraining
              ? 'CPU_PWR1 8-pin (4+4 EPS)'
              : cables.epsCpuPower
                ? 'Откл. CPU_PWR'
                : 'Подкл. CPU_PWR'}
          </button>
          <button
            type="button"
            data-testid="toggle-fpanel-pwr"
            className="btn btn-xs btn-secondary"
            onClick={() => dispatch({ type: 'TOGGLE_FPANEL_POWER_SW' })}
          >
            {isTraining
              ? 'JFP1 / F_PANEL PWR_SW (пины 6–8)'
              : cables.frontPanelPowerSw
                ? 'Откл. PWR_SW'
                : 'Подкл. PWR_SW'}
          </button>
        </div>
      </div>
    );
  }

  if (zone === 'gpu_pcie') {
    const needsExternalPower = gpu
      ? getRequiredGpuPcieConnectors(gpu) > 0
      : false;
    return (
      <div className="closeup-strip zone-view" data-testid="closeup-strip-gpu_pcie">
        <div className="closeup-strip-meta">
          {gpu ? (
            <span>
              <strong>{gpu.name}</strong> · {gpu.vramGb} ГБ {gpu.vramType} ·{' '}
              {getGpuVideoOutputsSummary(gpu)}
            </span>
          ) : (
            <span>
              Дискретная видеокарта не установлена
              {cpu?.integratedGraphics
                ? ` · iGPU: ${cpu.integratedGraphics}`
                : ' · установите в Верстаке'}
            </span>
          )}
        </div>
        {gpu && (
          <div className="closeup-strip-actions">
            <button
              type="button"
              data-testid="toggle-gpu-seated"
              className="btn btn-xs btn-secondary"
              onClick={() => dispatch({ type: 'TOGGLE_GPU_SEATED' })}
            >
              {isTraining
                ? 'Слот PCIe x16 · поправить'
                : state.gpuSeated
                  ? 'Ослабить в PCIe'
                  : 'Вставить в PCIe'}
            </button>
            {needsExternalPower ? (
              <button
                type="button"
                data-testid="toggle-gpu-power"
                className="btn btn-xs btn-secondary"
                onClick={() => dispatch({ type: 'TOGGLE_GPU_POWER' })}
              >
                {isTraining
                  ? 'Питание PCIe (6+2 pin)'
                  : state.cables.gpuPowerConnected
                    ? 'Откл. PCIe 6+2'
                    : 'Подкл. PCIe 6+2'}
              </button>
            ) : (
              <span className="closeup-strip-note">
                Питание по шине PCIe (≤ 75 Вт)
              </span>
            )}
            {!isTraining && (
              <button
                type="button"
                className="btn btn-xs btn-ghost-danger"
                onClick={() => dispatch({ type: 'INSTALL_GPU', gpuId: null })}
              >
                Извлечь GPU
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (zone === 'storage') {
    return (
      <div className="closeup-strip zone-view" data-testid="closeup-strip-storage">
        {state.drives.length === 0 ? (
          <div className="closeup-strip-meta">
            <span>
              Накопители не установлены. Добавьте SSD или HDD через кнопку «Верстак».
            </span>
          </div>
        ) : (
          <div className="closeup-storage-rows">
            {state.drives.map((drive) => {
              const spec = getStorageById(drive.storageId);
              const isM2 = spec?.interface === 'M2_NVME';
              return (
                <div
                  key={drive.instanceId}
                  className="closeup-drive-row storage-drive-card"
                >
                  <span className="closeup-drive-name">
                    <strong>[{drive.slotLabel}]</strong>{' '}
                    {spec?.name ?? drive.storageId}
                  </span>
                  <div className="closeup-strip-actions">
                    {!isM2 ? (
                      <>
                        <button
                          type="button"
                          data-testid={`toggle-sata-data-${drive.instanceId}`}
                          className="btn btn-xs btn-secondary"
                          onClick={() =>
                            dispatch({
                              type: 'TOGGLE_SATA_DATA',
                              instanceId: drive.instanceId,
                            })
                          }
                        >
                          {isTraining
                            ? 'SATA Data'
                            : drive.sataDataConnected
                              ? 'Откл. Data'
                              : 'Подкл. Data'}
                        </button>
                        <button
                          type="button"
                          data-testid={`toggle-sata-power-${drive.instanceId}`}
                          className="btn btn-xs btn-secondary"
                          onClick={() =>
                            dispatch({
                              type: 'TOGGLE_SATA_POWER',
                              instanceId: drive.instanceId,
                            })
                          }
                        >
                          {isTraining
                            ? 'SATA Power'
                            : drive.sataPowerConnected
                              ? 'Откл. Power'
                              : 'Подкл. Power'}
                        </button>
                      </>
                    ) : (
                      <span className="closeup-strip-note">M.2 (без кабелей)</span>
                    )}
                    {!isTraining && (
                      <button
                        type="button"
                        aria-label="Удалить накопитель"
                        className="btn btn-xs btn-ghost-danger"
                        onClick={() =>
                          dispatch({
                            type: 'REMOVE_STORAGE',
                            instanceId: drive.instanceId,
                          })
                        }
                      >
                        Удалить
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // zone === 'psu_io'
  const { cables, monitor } = state;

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
      cables.monitorCable.target === 'none'
        ? gpu
          ? 'gpu'
          : 'mobo'
        : cables.monitorCable.target;
    dispatch({ type: 'SET_MONITOR_CABLE', target, port: nextPort });
  };

  return (
    <div className="closeup-strip zone-view" data-testid="closeup-strip-psu_io">
      <div className="closeup-strip-actions">
        <button
          type="button"
          data-testid="toggle-ac-cord"
          className="btn btn-xs btn-secondary"
          onClick={() => dispatch({ type: 'TOGGLE_AC_CORD' })}
        >
          {isTraining
            ? 'Шнур 220В (IEC)'
            : cables.acCordConnected
              ? 'Откл. 220В'
              : 'Подкл. 220В'}
        </button>
        <button
          type="button"
          data-testid="toggle-psu-switch"
          className="btn btn-xs btn-secondary"
          onClick={() => dispatch({ type: 'TOGGLE_PSU_SWITCH' })}
        >
          {isTraining
            ? 'Тумблер БП (I / O)'
            : cables.psuSwitchOn
              ? 'Тумблер: I → O'
              : 'Тумблер: O → I'}
        </button>
        <button
          type="button"
          data-testid="toggle-usb-keyboard"
          className="btn btn-xs btn-secondary"
          onClick={() => dispatch({ type: 'TOGGLE_USB_KEYBOARD' })}
        >
          {isTraining
            ? 'USB Клав.'
            : cables.usbKeyboardConnected
              ? 'Клав.: вкл'
              : 'Клав.: нет'}
        </button>
        <button
          type="button"
          data-testid="toggle-usb-mouse"
          className="btn btn-xs btn-secondary"
          onClick={() => dispatch({ type: 'TOGGLE_USB_MOUSE' })}
        >
          {isTraining
            ? 'USB Мышь'
            : cables.usbMouseConnected
              ? 'Мышь: вкл'
              : 'Мышь: нет'}
        </button>
        <button
          type="button"
          data-testid="toggle-bootable-usb"
          className={`btn btn-xs ${cables.bootableUsbConnected ? 'btn-active-blue' : 'btn-secondary'}`}
          onClick={() => dispatch({ type: 'TOGGLE_BOOTABLE_USB' })}
        >
          {cables.bootableUsbConnected ? 'Извлечь USB-флешку' : 'Вставить USB-флешку'}
        </button>
        <button
          type="button"
          data-testid="monitor-power-btn"
          className="btn btn-xs btn-secondary"
          onClick={() => dispatch({ type: 'TOGGLE_MONITOR_POWER' })}
        >
          {isTraining
            ? 'Питание монитора'
            : monitor.powerOn
              ? 'Монитор: ВКЛ'
              : 'Монитор: ВЫКЛ'}
        </button>
      </div>

      <div className="closeup-strip-selects">
        <label className="closeup-inline-select">
          <span>Видеокабель:</span>
          <select
            data-testid="monitor-cable-target-select"
            className="select-control select-xs"
            value={cables.monitorCable.target}
            onChange={(e) =>
              handleTargetChange(e.target.value as 'none' | 'mobo' | 'gpu')
            }
          >
            <option value="none">Не подключён</option>
            <option value="mobo">
              Плата (
              {mb && mb.onboardVideoOutputs.length > 0
                ? mb.onboardVideoOutputs
                    .map((port) => formatVideoPortLabel(port, true))
                    .join('/')
                : 'нет'}
              )
            </option>
            <option value="gpu" disabled={!gpu}>
              Видеокарта (
              {gpu
                ? gpu.videoOutputs
                    .map((port) => formatVideoPortLabel(port, true))
                    .join('/')
                : 'нет'}
              )
            </option>
          </select>
        </label>

        <label className="closeup-inline-select">
          <span>Порт:</span>
          <select
            data-testid="monitor-cable-port-select"
            className="select-control select-xs"
            value={cables.monitorCable.port ?? monitor.inputSource}
            disabled={cables.monitorCable.target === 'none'}
            onChange={(e) => handlePortChange(e.target.value as MonitorInput)}
          >
            {MONITOR_INPUTS.map((port) => (
              <option key={port} value={port}>
                {port}
              </option>
            ))}
          </select>
        </label>

        <label className="closeup-inline-select">
          <span>Вход OSD:</span>
          <select
            data-testid="monitor-input-select"
            className="select-control select-xs"
            value={monitor.inputSource}
            onChange={(e) =>
              dispatch({
                type: 'SET_MONITOR_INPUT',
                inputSource: e.target.value as MonitorInput,
              })
            }
          >
            {MONITOR_INPUTS.map((port) => (
              <option key={port} value={port}>
                {port}
              </option>
            ))}
          </select>
        </label>

        {psu && (
          <span className="closeup-strip-note">
            БП: {psu.wattage} Вт · 220V IEC C14
          </span>
        )}
      </div>
    </div>
  );
}
