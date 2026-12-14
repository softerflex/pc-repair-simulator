import type { Dispatch } from 'react';
import {
  getBiosBootTargets,
  getBiosHwMonitorData,
  getBiosMainData,
  type RigAction,
} from '../engine';
import type { CoolerStyle } from '../types/hardware';
import type { BiosTab, RigState } from '../types/rig';

interface BiosScreenProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

const BIOS_TABS: { id: BiosTab; label: string }[] = [
  { id: 'main', label: 'Главная (Main)' },
  { id: 'monitor', label: 'Мониторинг (H/W)' },
  { id: 'boot', label: 'Загрузка (Boot)' },
  { id: 'exit', label: 'Выход (Exit)' },
];

const COOLER_STYLE_LABELS: Record<CoolerStyle, string> = {
  box_low_profile: 'Боксовый',
  tower_single: 'Башня',
  tower_dual: 'Двойная башня',
  aio_liquid: 'СЖО 240мм',
};

export function BiosScreen({ state, dispatch }: BiosScreenProps) {
  const mainData = getBiosMainData(state);
  const hwData = getBiosHwMonitorData(state);
  const bootTargets = getBiosBootTargets(state);
  const { activeTab } = state.bios;

  return (
    <div className="bios-root">
      <div className="bios-topbar">
        <div className="bios-vendor">{mainData.biosVendorLabel}</div>
        <div className="bios-ver">{mainData.biosVersion}</div>
      </div>

      {!state.cables.usbKeyboardConnected && (
        <div className="bios-warning-strip">
          <span>Внимание: USB-клавиатура не обнаружена (Keyboard Not Detected).</span>
        </div>
      )}

      <nav className="bios-tabs" role="tablist" aria-label="Разделы UEFI BIOS">
        {BIOS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            data-testid={`bios-tab-${tab.id}`}
            className={`bios-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => dispatch({ type: 'SET_BIOS_TAB', tab: tab.id })}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="bios-content">
        {activeTab === 'main' && (
          <div className="bios-section">
            <div className="bios-grid">
              <div className="bios-box">
                <h4>Информация о системе</h4>
                <div className="bios-kv">
                  <span>Системная дата / время:</span>
                  <strong
                    data-testid="bios-system-datetime"
                    className={mainData.rtcReset ? 'bios-text-warn' : ''}
                  >
                    {mainData.systemDateTimeRu}
                  </strong>
                </div>
                <div className="bios-kv">
                  <span>Системная плата:</span>
                  <strong>{mainData.motherboardName}</strong>
                </div>
                <div className="bios-kv">
                  <span>Чипсет:</span>
                  <strong>{mainData.chipset}</strong>
                </div>
                <div className="bios-kv">
                  <span>Процессор:</span>
                  <strong>{mainData.cpuName}</strong>
                </div>
                <div className="bios-kv">
                  <span>Сокет / Конфигурация:</span>
                  <strong>
                    {mainData.cpuSocket} ({mainData.cpuCoresThreads})
                  </strong>
                </div>
                <div className="bios-kv">
                  <span>Оперативная память:</span>
                  <strong>
                    {mainData.totalSeatedMemoryGb} ГБ {mainData.memoryType}
                    {mainData.effectiveRamSpeedMt
                      ? ` @ ${mainData.effectiveRamSpeedMt} MT/s`
                      : ''}
                  </strong>
                </div>
              </div>

              <div className="bios-box">
                <h4>Слоты оперативной памяти</h4>
                <div className="bios-list">
                  {mainData.ramSlots.map((slot) => (
                    <div key={slot.slotIndex} className="bios-list-row">
                      <span>{slot.slotName}</span>
                      <strong className={slot.installed && !slot.seated ? 'bios-text-error' : ''}>
                        {slot.statusRu}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="bios-box">
              <h4>Конфигурация накопителей (Storage Configuration)</h4>
              <div className="bios-list">
                {mainData.storagePorts.length === 0 ? (
                  <div className="bios-list-row">
                    <span>Порты отсутствуют</span>
                    <strong>—</strong>
                  </div>
                ) : (
                  mainData.storagePorts.map((port) => (
                    <div key={port.slotLabel} className="bios-list-row">
                      <span>{port.slotLabel}</span>
                      <div className="bios-port-status">
                        {port.detected && port.storageInterfaceLabel && (
                          <span className="bios-storage-type">
                            {port.storageInterfaceLabel}
                          </span>
                        )}
                        <strong
                          className={
                            port.driveInstanceId && !port.detected
                              ? 'bios-text-error'
                              : port.detected
                                ? 'bios-text-ok'
                                : ''
                          }
                        >
                          {port.statusTextRu}
                        </strong>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'monitor' && (
          <div className="bios-section">
            <div className="bios-grid">
              <div className="bios-box">
                <h4>Температуры и охлаждение</h4>
                <div className="bios-kv">
                  <span>CPU Temperature:</span>
                  <strong
                    data-testid="bios-cpu-temp"
                    className={
                      hwData.cpuOverheating
                        ? 'bios-text-error'
                        : hwData.cpuTempWarning
                          ? 'bios-text-warn'
                          : 'bios-text-ok'
                    }
                  >
                    {hwData.cpuTempC} °C{' '}
                    {hwData.cpuOverheating
                      ? '[ПЕРЕГРЕВ]'
                      : hwData.cpuTempWarning
                        ? '[ПОВЫШЕНА]'
                        : '[НОРМА]'}
                  </strong>
                </div>
                <div className="bios-kv">
                  <span>Motherboard Temp:</span>
                  <strong>{hwData.moboTempC} °C</strong>
                </div>
                <div className="bios-kv">
                  <span>Кулер CPU:</span>
                  <strong>
                    {hwData.coolerName
                      ? `${hwData.coolerName}${hwData.coolerStyle ? ` · ${COOLER_STYLE_LABELS[hwData.coolerStyle]}` : ''}`
                      : 'Не установлен'}
                  </strong>
                </div>
                <div className="bios-kv">
                  <span>CPU_FAN Speed:</span>
                  <strong className={hwData.cpuFanConnected ? 'bios-text-ok' : 'bios-text-error'}>
                    {hwData.cpuFanStatusRu}
                  </strong>
                </div>
              </div>

              <div className="bios-box">
                <h4>Напряжения линий питания</h4>
                <div className="bios-kv">
                  <span>CPU Vcore:</span>
                  <strong>{hwData.voltages.vcore}</strong>
                </div>
                <div className="bios-kv">
                  <span>+12V Rail:</span>
                  <strong>{hwData.voltages.v12}</strong>
                </div>
                <div className="bios-kv">
                  <span>+5V Rail:</span>
                  <strong>{hwData.voltages.v5}</strong>
                </div>
                <div className="bios-kv">
                  <span>+3.3V Rail:</span>
                  <strong>{hwData.voltages.v33}</strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'boot' && (
          <div className="bios-section">
            <div className="bios-box">
              <h4>Приоритет загрузочных устройств (Boot Option Priorities)</h4>
              {bootTargets.length === 0 ? (
                <p className="bios-empty-msg">
                  Загрузочные устройства не обнаружены (No bootable devices found).
                </p>
              ) : (
                <div className="bios-boot-list">
                  {bootTargets.map((target, index) => (
                    <div key={target.id} className="bios-boot-row">
                      <span className="bios-boot-rank">Boot Option #{index + 1}</span>
                      <strong className="bios-boot-label">{target.label}</strong>
                      <div className="bios-boot-actions">
                        <button
                          type="button"
                          data-testid={`bios-boot-up-${index}`}
                          className="btn btn-xs btn-secondary"
                          disabled={index === 0}
                          onClick={() =>
                            dispatch({
                              type: 'MOVE_BIOS_BOOT_OPTION',
                              index,
                              direction: 'up',
                            })
                          }
                        >
                          ↑ Вверх
                        </button>
                        <button
                          type="button"
                          data-testid={`bios-boot-down-${index}`}
                          className="btn btn-xs btn-secondary"
                          disabled={index === bootTargets.length - 1}
                          onClick={() =>
                            dispatch({
                              type: 'MOVE_BIOS_BOOT_OPTION',
                              index,
                              direction: 'down',
                            })
                          }
                        >
                          ↓ Вниз
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'exit' && (
          <div className="bios-section">
            <div className="bios-box">
              <h4>Сохранение настроек и выход из UEFI BIOS</h4>
              <p className="bios-exit-desc">
                Выберите действие для завершения настройки UEFI BIOS и перезагрузки стенда.
              </p>
              <div className="bios-exit-actions">
                <button
                  type="button"
                  data-testid="bios-save-exit-btn"
                  className="btn btn-emerald"
                  onClick={() => dispatch({ type: 'BIOS_SAVE_AND_EXIT' })}
                >
                  Сохранить изменения и перезагрузить (F10)
                </button>
                <button
                  type="button"
                  data-testid="bios-discard-exit-btn"
                  className="btn btn-secondary"
                  onClick={() => dispatch({ type: 'BIOS_DISCARD_AND_EXIT' })}
                >
                  Отменить изменения и выйти (ESC)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="bios-footer">
        <span>F10: Сохранить и выйти · ESC: Отменить и выйти · Навигация: вкладки выше</span>
      </div>
    </div>
  );
}
