import { useEffect, type Dispatch } from 'react';
import {
  getCpuById,
  getGpuById,
  getMotherboardById,
  getRamById,
  getStorageById,
} from '../data';
import {
  evaluateBootTarget,
  getAllDetectedBootableIds,
  getBiosBootTargets,
  isFaultResolved,
  type RigAction,
} from '../engine';
import type { OsDiagnosticIssueCode, RigState } from '../types/rig';
import { BiosScreen } from './BiosScreen';
import { OsInstallerScreen } from './OsInstallerScreen';

interface MonitorScreenProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

function getOsIssueDisplay(
  code: OsDiagnosticIssueCode,
  cpuTempC: number,
  fallbackTitle: string,
  fallbackDetail: string,
): { title: string; detail: string } {
  switch (code) {
    case 'no_internet':
      return {
        title: 'Нет подключения к интернету',
        detail: 'Сетевой кабель Ethernet не подключён',
      };
    case 'no_keyboard':
      return {
        title: 'Клавиатура не обнаружена',
        detail: 'Устройство ввода USB HID отсутствует',
      };
    case 'no_mouse':
      return {
        title: 'Мышь не обнаружена',
        detail: 'USB-манипулятор не обнаружен',
      };
    case 'rtc_time_error':
      return {
        title: '01.01.2000 · 00:00 — Ошибка системного времени',
        detail: 'Сброс часов реального времени RTC',
      };
    case 'cpu_overheat':
      return {
        title: `Перегрев процессора (${cpuTempC} °C) · Включён троттлинг`,
        detail: 'Критическая температура CPU · Снижена тактовая частота',
      };
    default:
      return { title: fallbackTitle, detail: fallbackDetail };
  }
}

export function MonitorScreen({ state, dispatch }: MonitorScreenProps) {
  const { screenPhase, postResult, monitor, cables, powerState, installedOsConfig } = state;
  const hideMonitorSpoilers =
    state.mode === 'training' && !isFaultResolved(state);

  const mb = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;

  const totalSeatedRamGb = state.ramSticks.reduce((acc, s) => {
    if (!s.seated) return acc;
    const spec = getRamById(s.ramId);
    return acc + (spec ? spec.capacityGb : 0);
  }, 0);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (state.hintOpen || document.querySelector('[role="dialog"]')) {
        return;
      }
      if (powerState !== 'on' || !monitor.powerOn || !postResult.videoSignal.hasSignal) {
        return;
      }
      if (!cables.usbKeyboardConnected) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (screenPhase === 'post_logo') {
        if (event.key === 'Delete' || event.key === 'F2') {
          event.preventDefault();
          dispatch({ type: 'ENTER_BIOS' });
        } else if (event.key === 'F12') {
          event.preventDefault();
          dispatch({ type: 'ENTER_BOOT_MENU' });
        } else if (event.key === 'Enter') {
          event.preventDefault();
          dispatch({ type: 'CONTINUE_BOOT' });
        }
      } else if (
        screenPhase === 'post_error' &&
        (postResult.errorCode === 'cpu_fan_disconnected' ||
          postResult.errorCode === 'cooler_unmounted') &&
        event.key === 'F1'
      ) {
        event.preventDefault();
        dispatch({ type: 'ENTER_BIOS', activeTab: 'monitor' });
      } else if (
        screenPhase === 'boot_error' &&
        (event.key === 'Delete' || event.key === 'F2')
      ) {
        event.preventDefault();
        dispatch({ type: 'ENTER_BIOS', activeTab: 'boot' });
      } else if (screenPhase === 'bios') {
        if (event.key === 'F10') {
          event.preventDefault();
          dispatch({ type: 'BIOS_SAVE_AND_EXIT' });
        } else if (event.key === 'Escape') {
          event.preventDefault();
          dispatch({ type: 'BIOS_DISCARD_AND_EXIT' });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    powerState,
    monitor.powerOn,
    postResult.videoSignal.hasSignal,
    postResult.errorCode,
    cables.usbKeyboardConnected,
    screenPhase,
    state.hintOpen,
    dispatch,
  ]);

  const bootMenuTargets =
    screenPhase === 'boot_menu'
      ? getBiosBootTargets(state, getAllDetectedBootableIds(state))
      : [];

  const bootErrorEval =
    screenPhase === 'boot_error' ? evaluateBootTarget(state) : null;

  const detectedOsDrives = state.drives.filter(
    (d) => postResult.detectedDriveIds.includes(d.instanceId) && d.hasOs,
  );
  const evaluatedTargetId =
    screenPhase === 'os_desktop' ? evaluateBootTarget(state).targetId : null;
  const activeOsDrive =
    (state.bootedDriveId
      ? detectedOsDrives.find((d) => d.instanceId === state.bootedDriveId)
      : undefined) ??
    (evaluatedTargetId
      ? detectedOsDrives.find((d) => d.instanceId === evaluatedTargetId)
      : undefined) ??
    detectedOsDrives[0];

  const activeOsDriveSpec = activeOsDrive
    ? getStorageById(activeOsDrive.storageId)
    : undefined;

  const powerLedState = !monitor.powerOn
    ? 'is-off'
    : powerState === 'on' && postResult.videoSignal.hasSignal
      ? 'is-active'
      : 'is-standby';

  const osIssues = postResult.osIssues ?? [];
  const osIssueCodes = new Set<OsDiagnosticIssueCode>(
    osIssues.map((issue) => issue.code),
  );
  const hasInternetIssue = osIssueCodes.has('no_internet');
  const hasKeyboardIssue = osIssueCodes.has('no_keyboard');
  const hasMouseIssue = osIssueCodes.has('no_mouse');
  const hasRtcIssue =
    osIssueCodes.has('rtc_time_error') || Boolean(postResult.rtcReset);
  const hasOverheatIssue = osIssueCodes.has('cpu_overheat');
  const cpuTempC = postResult.cpuTempC ?? 38;

  return (
    <div className="monitor-front-shell" aria-label="Экран монитора и ОС">
      <div className="monitor-bezel">
        <div className="monitor-screen" data-testid="monitor-screen">
          <div
            className={`monitor-phase monitor-phase-${screenPhase}`}
            data-testid={`monitor-phase-${screenPhase}`}
          >
            {screenPhase === 'off' && (
              <div className="monitor-center-box">
                {!monitor.powerOn ? (
                  hideMonitorSpoilers ? null : (
                    <>
                      <div className="monitor-standby-dot dot-power-off" />
                      <p className="monitor-muted-title">Питание монитора выключено</p>
                    </>
                  )
                ) : (
                  <>
                    <div className="monitor-standby-dot" />
                    <p className="monitor-muted-title">
                      ПК выключен — нажмите «Включить ПК» под системным блоком
                    </p>
                  </>
                )}
              </div>
            )}

            {screenPhase === 'no_signal' && (
              <div className="monitor-center-box">
                <div className="osd-box">
                  <div className="osd-title">НЕТ СИГНАЛА (NO SIGNAL)</div>
                  <p className="osd-source">
                    Источник входа монитора: <strong>{monitor.inputSource}</strong>
                  </p>
                  {!hideMonitorSpoilers && (
                    <>
                      <p className="osd-reason">
                        {postResult.videoSignal.reasonRu ??
                          postResult.errorMessageRu ??
                          'Видеосигнал не обнаружен'}
                      </p>
                      {postResult.errorMessageRu && !postResult.ok && (
                        <p className="osd-diag">
                          Диагностика POST: {postResult.errorMessageRu}
                          {postResult.beepCodeRu ? ` (${postResult.beepCodeRu})` : ''}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {screenPhase === 'post_error' && (
              <div className="monitor-post-screen">
                <div className="post-header-row">
                  {postResult.errorCode === 'missing_gpu_power' ? (
                    <>
                      <span>{gpu?.name ?? 'VIDEO BIOS'}</span>
                      <span>Video BIOS · PCIe Power Check</span>
                    </>
                  ) : (
                    <>
                      <span>{mb?.biosVendorLabel ?? 'UEFI POST'}</span>
                      <span>American Megatrends / UEFI</span>
                    </>
                  )}
                </div>
                <div className="post-error-box">
                  <div className="post-error-title">
                    {postResult.errorCode === 'missing_gpu_power'
                      ? 'VIDEO BIOS'
                      : postResult.errorCode === 'cooler_unmounted' ||
                          postResult.errorCode === 'no_cooler'
                        ? 'POST ERROR · CPU TEMPERATURE'
                        : 'POST ERROR'}
                  </div>
                  <p className="post-error-msg">
                    {postResult.errorMessageRu ?? 'Hardware POST Error'}
                  </p>
                </div>
                {(postResult.errorCode === 'cpu_fan_disconnected' ||
                  postResult.errorCode === 'cooler_unmounted') && (
                  <div className="post-actions">
                    <button
                      type="button"
                      data-testid="post-f1-bios-btn"
                      className="btn btn-amber"
                      onClick={() => dispatch({ type: 'ENTER_BIOS', activeTab: 'monitor' })}
                    >
                      [F1] Войти в UEFI BIOS
                    </button>
                  </div>
                )}
                {postResult.errorCode === 'no_cooler' && (
                  <p className="post-hint-note">System Halted.</p>
                )}
              </div>
            )}

            {screenPhase === 'post_logo' && (
              <div className="monitor-post-screen">
                <div className="post-header-row">
                  <span className="post-vendor-badge">
                    {mb?.biosVendorLabel ?? 'UEFI BIOS'}
                  </span>
                  <span>{mb ? `${mb.name} (${mb.chipset})` : ''}</span>
                </div>

                <div className="post-splash-hero">
                  <div className="post-brand-mark">{mb?.brand ?? 'PC'}</div>
                  <div className="post-summary-grid">
                    <div>
                      <span>Процессор:</span>
                      <strong>{cpu?.name ?? '—'}</strong>
                    </div>
                    <div>
                      <span>ОЗУ:</span>
                      <strong>
                        {totalSeatedRamGb} ГБ{' '}
                        {postResult.effectiveRamSpeedMt
                          ? `@ ${postResult.effectiveRamSpeedMt} MT/s`
                          : ''}
                      </strong>
                    </div>
                    <div>
                      <span>Накопители:</span>
                      <strong>{postResult.detectedDriveIds.length} обнаружено</strong>
                    </div>
                    <div>
                      <span>Загрузочная USB:</span>
                      <strong>
                        {cables.bootableUsbConnected ? 'Подключена' : 'Не подключена'}
                      </strong>
                    </div>
                  </div>
                </div>

                {!cables.usbKeyboardConnected && (
                  <div className="monitor-warn-banner">
                    <span>USB-клавиатура не обнаружена.</span>
                  </div>
                )}

                <div className="post-actions">
                  <button
                    type="button"
                    data-testid="post-bios-btn"
                    className="btn btn-secondary"
                    onClick={() => dispatch({ type: 'ENTER_BIOS' })}
                  >
                    [DEL / F2] UEFI BIOS
                  </button>
                  <button
                    type="button"
                    data-testid="post-bootmenu-btn"
                    className="btn btn-secondary"
                    onClick={() => dispatch({ type: 'ENTER_BOOT_MENU' })}
                  >
                    [F12] Boot Menu
                  </button>
                  <button
                    type="button"
                    data-testid="post-continue-btn"
                    className="btn btn-emerald"
                    onClick={() => dispatch({ type: 'CONTINUE_BOOT' })}
                  >
                    Продолжить загрузку →
                  </button>
                </div>
              </div>
            )}

            {screenPhase === 'boot_menu' && (
              <div className="monitor-bootmenu-screen">
                <div className="bootmenu-card">
                  <h3>BBS Boot Menu — Выберите загрузочное устройство</h3>
                  <p className="bootmenu-sub">
                    Однократный выбор устройства без изменения сохранённого порядка загрузки в BIOS
                  </p>

                  {bootMenuTargets.length === 0 ? (
                    <div className="bootmenu-empty">
                      Загрузочные устройства не обнаружены.
                    </div>
                  ) : (
                    <div className="bootmenu-list">
                      {bootMenuTargets.map((target) => (
                        <button
                          key={target.id}
                          type="button"
                          data-testid={`boot-menu-item-${target.id}`}
                          className="bootmenu-item-btn"
                          onClick={() =>
                            dispatch({
                              type: 'SELECT_BOOT_MENU_DEVICE',
                              deviceId: target.id,
                            })
                          }
                        >
                          <span>{target.label}</span>
                          <span className="bootmenu-arrow">↵</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="bootmenu-footer">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => dispatch({ type: 'ENTER_BIOS', activeTab: 'boot' })}
                    >
                      Перейти в UEFI BIOS
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => dispatch({ type: 'CONTINUE_BOOT' })}
                    >
                      Загрузить по умолчанию
                    </button>
                  </div>
                </div>
              </div>
            )}

            {screenPhase === 'bios' && <BiosScreen state={state} dispatch={dispatch} />}

            {screenPhase === 'boot_error' && (
              <div className="monitor-post-screen">
                <div className="boot-error-terminal">
                  <div className="boot-error-title">BOOT FAILURE</div>
                  <p className="boot-error-msg">
                    {bootErrorEval?.errorMessageRu ??
                      'Reboot and Select proper Boot device or Insert Boot Media in selected Boot device'}
                  </p>
                  <div className="post-actions">
                    <button
                      type="button"
                      data-testid="boot-error-bios-btn"
                      className="btn btn-sm btn-secondary"
                      onClick={() => dispatch({ type: 'ENTER_BIOS', activeTab: 'boot' })}
                    >
                      [DEL / F2] UEFI BIOS
                    </button>
                    <button
                      type="button"
                      data-testid="boot-error-restart-btn"
                      className="btn btn-sm btn-secondary"
                      onClick={() => dispatch({ type: 'RESTART' })}
                    >
                      Перезагрузить ПК (POST)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {screenPhase === 'os_installer' && (
              <OsInstallerScreen state={state} dispatch={dispatch} />
            )}

            {screenPhase === 'os_desktop' && (
              <div className="os-desktop-screen">
                <div className="os-desktop-window">
                  <div className="os-window-bar">
                    <span>{installedOsConfig.osEditionLabelRu} — Рабочий стол</span>
                    <span
                      data-testid="os-status-badge"
                      className={`badge ${osIssues.length > 0 ? 'badge-error' : 'badge-ok'}`}
                    >
                      {osIssues.length > 0
                        ? `Ошибки системы (${osIssues.length})`
                        : 'Система работает'}
                    </span>
                  </div>

                  <div className="os-window-body">
                    {osIssues.length > 0 && (
                      <div
                        className="os-alerts-stack"
                        aria-label="Уведомления об ошибках системы"
                      >
                        {osIssues.map((issue) => {
                          const display = getOsIssueDisplay(
                            issue.code,
                            cpuTempC,
                            issue.titleRu,
                            issue.detailRu,
                          );
                          return (
                            <div
                              key={issue.code}
                              role="alert"
                              data-testid={`os-error-${issue.code}`}
                              className={`os-alert-card os-alert-${issue.severity}`}
                            >
                              <span className="os-alert-marker" aria-hidden="true">
                                !
                              </span>
                              <div className="os-alert-text">
                                <strong>{display.title}</strong>
                                <span>{display.detail}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="os-diag-section">
                      <h4 className="os-diag-heading">Состояние системы</h4>
                      <div className="os-diag-grid">
                        <div className="os-diag-item">
                          <span
                            className={`os-diag-dot ${hasInternetIssue ? 'is-err' : 'is-ok'}`}
                            aria-hidden="true"
                          />
                          <div className="os-diag-item-body">
                            <span className="os-diag-label">Сеть (Ethernet)</span>
                            <strong
                              className={hasInternetIssue ? 'os-diag-err' : 'os-diag-ok'}
                            >
                              {hasInternetIssue
                                ? 'Нет подключения'
                                : 'Подключено (1 Гбит/с)'}
                            </strong>
                          </div>
                        </div>

                        <div className="os-diag-item">
                          <span
                            className={`os-diag-dot ${hasKeyboardIssue ? 'is-err' : 'is-ok'}`}
                            aria-hidden="true"
                          />
                          <div className="os-diag-item-body">
                            <span className="os-diag-label">Клавиатура</span>
                            <strong
                              className={hasKeyboardIssue ? 'os-diag-err' : 'os-diag-ok'}
                            >
                              {hasKeyboardIssue
                                ? 'Не обнаружена'
                                : 'USB HID подключена'}
                            </strong>
                          </div>
                        </div>

                        <div className="os-diag-item">
                          <span
                            className={`os-diag-dot ${hasMouseIssue ? 'is-err' : 'is-ok'}`}
                            aria-hidden="true"
                          />
                          <div className="os-diag-item-body">
                            <span className="os-diag-label">Мышь</span>
                            <strong
                              className={hasMouseIssue ? 'os-diag-err' : 'os-diag-ok'}
                            >
                              {hasMouseIssue
                                ? 'Не обнаружена'
                                : 'USB HID подключена'}
                            </strong>
                          </div>
                        </div>

                        <div className="os-diag-item">
                          <span
                            className={`os-diag-dot ${hasRtcIssue ? 'is-err' : 'is-ok'}`}
                            aria-hidden="true"
                          />
                          <div className="os-diag-item-body">
                            <span className="os-diag-label">Системное время (RTC)</span>
                            <strong
                              className={hasRtcIssue ? 'os-diag-err' : 'os-diag-ok'}
                            >
                              {hasRtcIssue ? '01.01.2000 · 00:00' : '14.12.2026'}
                            </strong>
                          </div>
                        </div>

                        <div className="os-diag-item">
                          <span
                            className={`os-diag-dot ${hasOverheatIssue ? 'is-err' : 'is-ok'}`}
                            aria-hidden="true"
                          />
                          <div className="os-diag-item-body">
                            <span className="os-diag-label">Охлаждение CPU</span>
                            <strong
                              className={hasOverheatIssue ? 'os-diag-err' : 'os-diag-ok'}
                            >
                              {hasOverheatIssue
                                ? `${cpuTempC} °C · Перегрев`
                                : `${cpuTempC} °C · Норма`}
                            </strong>
                          </div>
                        </div>

                        <div className="os-diag-item">
                          <span className="os-diag-dot is-ok" aria-hidden="true" />
                          <div className="os-diag-item-body">
                            <span className="os-diag-label">Накопители</span>
                            <strong>{postResult.detectedDriveIds.length} обнаружено</strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    <h4 className="os-sys-heading">Сведения о системе</h4>
                    <div className="os-sys-grid">
                      <div>
                        <span>Узел / Пользователь:</span>
                        <strong>
                          {installedOsConfig.hostname} · {installedOsConfig.username}
                        </strong>
                      </div>
                      <div>
                        <span>Конфигурация IP:</span>
                        <strong>
                          {hasInternetIssue
                            ? 'Интерфейс отключён (Link Down)'
                            : installedOsConfig.networkMode === 'dhcp'
                              ? 'DHCP (автоматически)'
                              : `${installedOsConfig.ipAddress} / ${installedOsConfig.subnetMask} (GW ${installedOsConfig.gateway})`}
                        </strong>
                      </div>
                      <div>
                        <span>Материнская плата:</span>
                        <strong>{mb?.name ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Процессор:</span>
                        <strong>{cpu?.name ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Оперативная память:</span>
                        <strong>
                          {totalSeatedRamGb} ГБ{' '}
                          {postResult.effectiveRamSpeedMt
                            ? `(${postResult.effectiveRamSpeedMt} MT/s)`
                            : ''}
                        </strong>
                      </div>
                      <div>
                        <span>Видеоадаптер:</span>
                        <strong>
                          {gpu
                            ? gpu.name
                            : cpu?.integratedGraphics ?? 'Встроенная графика'}
                        </strong>
                      </div>
                      <div>
                        <span>Загрузочный диск:</span>
                        <strong>
                          {activeOsDrive
                            ? `[${activeOsDrive.slotLabel}] ${activeOsDriveSpec?.name ?? activeOsDrive.storageId}`
                            : 'Системный том'}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="os-taskbar">
                  <span className="os-start-pill">
                    Пуск · {installedOsConfig.osEditionLabelRu}
                  </span>
                  <div className="os-taskbar-right">
                    <div className="os-tray">
                      <span
                        data-testid="os-taskbar-net"
                        className={`os-tray-net ${hasInternetIssue ? 'is-err' : 'is-ok'}`}
                        title={
                          hasInternetIssue
                            ? 'Нет подключения к интернету'
                            : 'Ethernet 1 Гбит/с подключён'
                        }
                      >
                        <svg
                          viewBox="0 0 16 16"
                          width="12"
                          height="12"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="2"
                            y="2.5"
                            width="12"
                            height="8.5"
                            rx="1.5"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                          <path
                            d="M5.5 13.5h5M8 11v2.5"
                            stroke="currentColor"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span>{hasInternetIssue ? 'Нет сети' : '1 Гбит/с'}</span>
                      </span>
                      <span
                        data-testid="os-taskbar-clock"
                        className={`os-tray-clock ${hasRtcIssue ? 'is-err' : ''}`}
                      >
                        {hasRtcIssue ? '01.01.2000 00:00' : '14.12.2026'}
                      </span>
                    </div>
                    <div className="os-taskbar-actions">
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() => dispatch({ type: 'RESTART' })}
                      >
                        Перезагрузка
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        onClick={() => dispatch({ type: 'POWER_OFF' })}
                      >
                        Завершение работы
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Physical monitor lower chin with etched mark, active OSD tag & subtle status LED */}
        <div className="monitor-bezel-chin">
          <div className="monitor-chin-left">
            <span className="monitor-chin-brand">24&quot; IPS FHD</span>
            {monitor.powerOn && (
              <span className="monitor-chin-input">OSD: {monitor.inputSource}</span>
            )}
          </div>
          <div className="monitor-chin-right">
            <span
              className={`monitor-chin-led ${powerLedState}`}
              aria-hidden="true"
              title={
                hideMonitorSpoilers
                  ? 'Индикатор питания монитора'
                  : !monitor.powerOn
                    ? 'Питание монитора отключено'
                    : powerLedState === 'is-active'
                      ? 'Сигнал активен'
                      : 'Режим ожидания'
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
