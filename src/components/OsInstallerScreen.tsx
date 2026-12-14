import type { Dispatch } from 'react';
import {
  OS_EDITION_LABELS,
  getOsInstallerDetectedDrives,
  type RigAction,
} from '../engine';
import type { NetworkMode, OsEditionId, RigState } from '../types/rig';

interface OsInstallerScreenProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

const STEP_LABELS: Record<RigState['osInstaller']['step'], string> = {
  language: 'Шаг 1 из 5 · Образ ОС и язык',
  edition: 'Шаг 2 из 5 · Выпуск ОС и лицензия',
  partition: 'Шаг 3 из 5 · Выбор и разметка диска',
  installing: 'Шаг 4 из 5 · Установка компонентов ОС',
  oobe_complete: 'Шаг 5 из 5 · Первичная настройка (OOBE)',
};

export function OsInstallerScreen({ state, dispatch }: OsInstallerScreenProps) {
  const { osInstaller } = state;
  const detectedDrives = getOsInstallerDetectedDrives(state);
  const selectedDrive = detectedDrives.find(
    (d) => d.instanceId === osInstaller.selectedDriveInstanceId,
  );
  const isLinux = osInstaller.osEdition === 'alt_linux_workstation';
  const editionLabel = OS_EDITION_LABELS[osInstaller.osEdition];
  const fsLabel = isLinux ? 'ext4' : 'NTFS';

  return (
    <div className="installer-root">
      <div className="installer-header">
        <div>
          <span className="installer-eyebrow">
            Загрузочная USB-флешка · Мастер установки (UEFI / GPT)
          </span>
          <h3>Установка «{editionLabel}»</h3>
        </div>
        <span className="installer-step-badge">
          {STEP_LABELS[osInstaller.step]}
        </span>
      </div>

      {!state.cables.usbMouseConnected && (
        <div className="monitor-warn-banner">
          <span>
            USB-мышь не подключена. Подключите через заднюю панель ПК (нажмите на БП и Rear I/O в 3D-корпусе).
          </span>
        </div>
      )}

      <div className="installer-body">
        {osInstaller.step === 'language' && (
          <div className="installer-step-card">
            <h4>Выбор образа ОС и региональных параметров</h4>
            <div className="installer-fields">
              <label className="installer-field-control">
                <span>Устанавливаемая ОС:</span>
                <select
                  data-testid="os-edition-select"
                  className="select-control"
                  value={osInstaller.osEdition}
                  onChange={(e) =>
                    dispatch({
                      type: 'OS_INSTALL_UPDATE_CONFIG',
                      patch: { osEdition: e.target.value as OsEditionId },
                    })
                  }
                >
                  <option value="win11_edu">
                    Учебная ОС Pro (Windows 11)
                  </option>
                  <option value="alt_linux_workstation">
                    Альт Линукс Рабочая станция
                  </option>
                </select>
              </label>

              <label className="installer-field-control">
                <span>Язык интерфейса:</span>
                <select
                  data-testid="os-language-select"
                  className="select-control"
                  value={osInstaller.languageRu}
                  onChange={(e) =>
                    dispatch({
                      type: 'OS_INSTALL_UPDATE_CONFIG',
                      patch: { languageRu: e.target.value },
                    })
                  }
                >
                  <option value="Русский (Россия)">Русский (Россия)</option>
                  <option value="English (US)">English (US)</option>
                </select>
              </label>

              <label className="installer-field-control">
                <span>Раскладка клавиатуры:</span>
                <select
                  data-testid="os-keyboard-select"
                  className="select-control"
                  value={osInstaller.keyboardLayoutRu}
                  onChange={(e) =>
                    dispatch({
                      type: 'OS_INSTALL_UPDATE_CONFIG',
                      patch: { keyboardLayoutRu: e.target.value },
                    })
                  }
                >
                  <option value="Русская / США (QWERTY)">
                    Русская / США (QWERTY)
                  </option>
                  <option value="США (QWERTY)">США (QWERTY)</option>
                </select>
              </label>
            </div>

            <div className="installer-actions">
              <button
                type="button"
                data-testid="os-next-btn"
                className="btn btn-cyan"
                onClick={() => dispatch({ type: 'OS_INSTALL_NEXT' })}
              >
                Далее →
              </button>
            </div>
          </div>
        )}

        {osInstaller.step === 'edition' && (
          <div className="installer-step-card">
            <h4>Выбор выпуска и лицензионное соглашение</h4>
            <div className="installer-edition-box">
              <strong>{editionLabel} — Сборка для демоэкзамена (x64)</strong>
              <p>
                {isLinux
                  ? 'Отечественный дистрибутив Linux (ядро 6.x, ФС ext4, загрузчик GRUB2 UEFI) с пакетом сетевых и диагностических утилит.'
                  : 'Полная поддержка драйверов NVMe/SATA, файловой системы NTFS, сетевых служб и диагностических утилит.'}
              </p>
              <div className="installer-edition-meta">
                <span>Язык: {osInstaller.languageRu}</span>
                <span>Раскладка: {osInstaller.keyboardLayoutRu}</span>
                <span>Таблица разделов: GPT (UEFI)</span>
              </div>
            </div>

            <label className="installer-license-label">
              <input
                type="checkbox"
                data-testid="os-license-checkbox"
                checked={osInstaller.licenseAccepted}
                onChange={(e) =>
                  dispatch({
                    type: 'OS_INSTALL_SET_LICENSE',
                    accepted: e.target.checked,
                  })
                }
              />
              <span>Я принимаю условия лицензионного соглашения</span>
            </label>

            <div className="installer-actions">
              <button
                type="button"
                data-testid="os-next-btn"
                className="btn btn-cyan"
                onClick={() => dispatch({ type: 'OS_INSTALL_NEXT' })}
              >
                Далее →
              </button>
            </div>
          </div>
        )}

        {osInstaller.step === 'partition' && (
          <div className="installer-step-card">
            <h4>Куда вы хотите установить операционную систему?</h4>

            {detectedDrives.length === 0 ? (
              <div className="installer-error-box">Диски не обнаружены.</div>
            ) : (
              <div className="installer-drives-list">
                {detectedDrives.map((drive) => {
                  const selected =
                    osInstaller.selectedDriveInstanceId === drive.instanceId;
                  return (
                    <button
                      key={drive.instanceId}
                      type="button"
                      data-testid={`os-drive-${drive.instanceId}`}
                      className={`installer-drive-btn ${selected ? 'selected' : ''}`}
                      onClick={() =>
                        dispatch({
                          type: 'OS_INSTALL_SELECT_DRIVE',
                          instanceId: drive.instanceId,
                        })
                      }
                    >
                      <div>
                        <strong>
                          [{drive.slotLabel}] {drive.name}
                        </strong>
                        <span>
                          {drive.interfaceLabel} · {drive.capacityGb} ГБ
                        </span>
                      </div>
                      <span className="badge badge-info">
                        {selected
                          ? osInstaller.formatted
                            ? `GPT (${fsLabel})`
                            : 'Выбран'
                          : drive.hasOs
                            ? 'Есть раздел ОС'
                            : 'Неразмеченный'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedDrive && osInstaller.formatted && (
              <div
                className="installer-gpt-table"
                data-testid="os-gpt-partition-table"
              >
                <div className="installer-gpt-title">
                  Таблица разделов GPT — [{selectedDrive.slotLabel}]{' '}
                  {selectedDrive.name}
                </div>
                <div className="installer-gpt-row">
                  <span>Раздел 1: EFI системный раздел</span>
                  <strong>100 МБ · FAT32 · Загрузчик UEFI</strong>
                </div>
                <div className="installer-gpt-row">
                  <span>Раздел 2: Системный раздел ({isLinux ? '/' : 'C:'})</span>
                  <strong>
                    {Math.max(1, selectedDrive.capacityGb - 1)} ГБ · {fsLabel} ·
                    Основной
                  </strong>
                </div>
              </div>
            )}

            <div className="installer-actions">
              <button
                type="button"
                data-testid="os-format-btn"
                className="btn btn-secondary"
                disabled={!osInstaller.selectedDriveInstanceId}
                onClick={() => dispatch({ type: 'OS_INSTALL_FORMAT_DRIVE' })}
              >
                Форматировать / Создать раздел
              </button>
              <button
                type="button"
                data-testid="os-install-btn"
                className="btn btn-emerald"
                disabled={detectedDrives.length === 0}
                onClick={() => dispatch({ type: 'OS_INSTALL_START' })}
              >
                Установить
              </button>
            </div>
          </div>
        )}

        {osInstaller.step === 'installing' && (
          <div className="installer-step-card">
            <h4>Установка компонентов ОС выполнена</h4>
            <ul className="installer-progress-list">
              <li className="done">
                ✓ Копирование системных файлов ({editionLabel}) — 100%
              </li>
              <li className="done">
                ✓ Создание разделов GPT (EFI 100 МБ FAT32 + {fsLabel}) — 100%
              </li>
              <li className="done">
                ✓ Установка драйверов чипсета, видеоадаптера и контроллеров —
                100%
              </li>
            </ul>
            <p className="installer-note">
              Файлы развёрнуты на диск. Перейдите к Шагу 5 для первичной
              настройки имени узла, учётной записи и сети (OOBE).
            </p>
            <div className="installer-actions">
              <button
                type="button"
                data-testid="os-to-oobe-btn"
                className="btn btn-cyan"
                onClick={() => dispatch({ type: 'OS_INSTALL_NEXT' })}
              >
                Далее к настройке ОС →
              </button>
            </div>
          </div>
        )}

        {osInstaller.step === 'oobe_complete' && (
          <div className="installer-step-card" data-testid="os-oobe-form">
            <h4>Первичная настройка ОС (OOBE · Демоэкзамен)</h4>
            <div className="installer-oobe-grid">
              <label className="form-field">
                <span>Имя компьютера (Hostname):</span>
                <input
                  type="text"
                  data-testid="os-oobe-hostname"
                  className="text-input"
                  maxLength={32}
                  value={osInstaller.hostname}
                  placeholder="DEMO-PC-01"
                  onChange={(e) =>
                    dispatch({
                      type: 'OS_INSTALL_UPDATE_CONFIG',
                      patch: { hostname: e.target.value },
                    })
                  }
                />
              </label>

              <label className="form-field">
                <span>Имя пользователя:</span>
                <input
                  type="text"
                  data-testid="os-oobe-username"
                  className="text-input"
                  maxLength={32}
                  value={osInstaller.username}
                  placeholder="student"
                  onChange={(e) =>
                    dispatch({
                      type: 'OS_INSTALL_UPDATE_CONFIG',
                      patch: { username: e.target.value },
                    })
                  }
                />
              </label>

              <label className="form-field installer-oobe-full">
                <span>Сетевой интерфейс Ethernet:</span>
                <select
                  data-testid="os-oobe-network-mode"
                  className="select-control"
                  value={osInstaller.networkMode}
                  onChange={(e) =>
                    dispatch({
                      type: 'OS_INSTALL_UPDATE_CONFIG',
                      patch: { networkMode: e.target.value as NetworkMode },
                    })
                  }
                >
                  <option value="dhcp">DHCP (получить IP автоматически)</option>
                  <option value="static">Статический IP (IPv4 вручную)</option>
                </select>
              </label>

              {osInstaller.networkMode === 'static' && (
                <>
                  <label className="form-field">
                    <span>IP-адрес:</span>
                    <input
                      type="text"
                      data-testid="os-oobe-ip"
                      className="text-input"
                      value={osInstaller.ipAddress}
                      placeholder="192.168.10.25"
                      onChange={(e) =>
                        dispatch({
                          type: 'OS_INSTALL_UPDATE_CONFIG',
                          patch: { ipAddress: e.target.value },
                        })
                      }
                    />
                  </label>

                  <label className="form-field">
                    <span>Маска подсети:</span>
                    <input
                      type="text"
                      data-testid="os-oobe-mask"
                      className="text-input"
                      value={osInstaller.subnetMask}
                      placeholder="255.255.255.0"
                      onChange={(e) =>
                        dispatch({
                          type: 'OS_INSTALL_UPDATE_CONFIG',
                          patch: { subnetMask: e.target.value },
                        })
                      }
                    />
                  </label>

                  <label className="form-field installer-oobe-full">
                    <span>Основной шлюз (Gateway):</span>
                    <input
                      type="text"
                      data-testid="os-oobe-gateway"
                      className="text-input"
                      value={osInstaller.gateway}
                      placeholder="192.168.10.1"
                      onChange={(e) =>
                        dispatch({
                          type: 'OS_INSTALL_UPDATE_CONFIG',
                          patch: { gateway: e.target.value },
                        })
                      }
                    />
                  </label>
                </>
              )}
            </div>

            <div className="installer-actions">
              <button
                type="button"
                data-testid="os-finish-reboot-btn"
                className="btn btn-emerald"
                onClick={() => dispatch({ type: 'OS_INSTALL_FINISH_REBOOT' })}
              >
                Завершить и перезагрузить
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
