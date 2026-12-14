import {
  createDefaultOsInstallerState,
  getStorageById,
} from '../data';
import type {
  OsEditionId,
  OsInstalledConfig,
  OsInstallerState,
  RigState,
  ScreenPhase,
} from '../types/rig';
import {
  computeInitialScreenPhaseAfterPost,
  evaluatePost,
  getDetectedDriveIds,
} from './postEngine';

export const OS_EDITION_LABELS: Record<OsEditionId, string> = {
  win11_edu: 'Учебная ОС Pro (Windows 11)',
  alt_linux_workstation: 'Альт Линукс Рабочая станция',
};

export interface BootEvaluationResult {
  screenPhase: ScreenPhase;
  targetId: string | null;
  errorMessageRu: string | null;
}

export interface OsInstallerDriveOption {
  instanceId: string;
  slotLabel: string;
  name: string;
  capacityGb: number;
  interfaceLabel: string;
  hasOs: boolean;
}

export type OsInstallerConfigPatch = Partial<
  Pick<
    OsInstallerState,
    | 'osEdition'
    | 'languageRu'
    | 'keyboardLayoutRu'
    | 'hostname'
    | 'username'
    | 'networkMode'
    | 'ipAddress'
    | 'subnetMask'
    | 'gateway'
  >
>;

export function createInitialOsInstallerState(): OsInstallerState {
  return createDefaultOsInstallerState();
}

function isValidIpv4(value: string): boolean {
  const parts = value.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const num = Number(part);
    return num >= 0 && num <= 255;
  });
}

export function evaluateBootTarget(
  state: RigState,
  overrideDeviceId?: string,
): BootEvaluationResult {
  const detectedDriveIds = getDetectedDriveIds(state);
  const validTargets = new Set<string>(detectedDriveIds);
  if (state.cables.bootableUsbConnected) {
    validTargets.add('bootable_usb');
  }

  let targetId: string | null = null;

  if (overrideDeviceId !== undefined) {
    targetId = validTargets.has(overrideDeviceId) ? overrideDeviceId : null;
  } else if (state.bootOrder.length > 0) {
    targetId = state.bootOrder.find((id) => validTargets.has(id)) ?? null;
  } else {
    targetId =
      detectedDriveIds[0] ??
      (state.cables.bootableUsbConnected ? 'bootable_usb' : null);
  }

  if (!targetId) {
    return {
      screenPhase: 'boot_error',
      targetId: null,
      errorMessageRu:
        'Reboot and Select proper Boot device or Insert Boot Media in selected Boot device',
    };
  }

  if (targetId === 'bootable_usb') {
    return {
      screenPhase: 'os_installer',
      targetId: 'bootable_usb',
      errorMessageRu: null,
    };
  }

  const drive = state.drives.find((d) => d.instanceId === targetId);
  if (!drive) {
    return {
      screenPhase: 'boot_error',
      targetId: null,
      errorMessageRu:
        'Reboot and Select proper Boot device or Insert Boot Media in selected Boot device',
    };
  }

  if (drive.hasOs) {
    return {
      screenPhase: 'os_desktop',
      targetId: drive.instanceId,
      errorMessageRu: null,
    };
  }

  return {
    screenPhase: 'boot_error',
    targetId: drive.instanceId,
    errorMessageRu:
      'Operating System not found. Reboot and Select proper Boot device or Insert Boot Media in selected Boot device.',
  };
}

export function resolveBootScreenPhase(
  state: RigState,
  overrideDeviceId?: string,
): ScreenPhase {
  if (
    state.powerState === 'off' ||
    !state.monitor.powerOn ||
    !state.postResult.ok ||
    !state.postResult.videoSignal.hasSignal
  ) {
    return computeInitialScreenPhaseAfterPost(state, state.postResult);
  }

  return evaluateBootTarget(state, overrideDeviceId).screenPhase;
}

export function getOsInstallerDetectedDrives(
  state: RigState,
): OsInstallerDriveOption[] {
  const detectedIds = new Set(getDetectedDriveIds(state));
  const options: OsInstallerDriveOption[] = [];

  for (const drive of state.drives) {
    if (!detectedIds.has(drive.instanceId)) continue;
    const spec = getStorageById(drive.storageId);
    if (!spec) continue;
    const interfaceLabel =
      spec.interface === 'M2_NVME'
        ? 'M.2 NVMe'
        : spec.interface === 'SATA_25_SSD'
          ? '2.5" SATA SSD'
          : '3.5" SATA HDD';
    options.push({
      instanceId: drive.instanceId,
      slotLabel: drive.slotLabel,
      name: spec.name,
      capacityGb: spec.capacityGb,
      interfaceLabel,
      hasOs: drive.hasOs,
    });
  }

  return options;
}

export function promoteDriveInBootOrder(
  bootOrder: string[],
  driveInstanceId: string,
): string[] {
  return [
    driveInstanceId,
    ...bootOrder.filter((id) => id !== driveInstanceId),
  ];
}

export function updateOsInstallerConfig(
  state: RigState,
  patch: OsInstallerConfigPatch,
): RigState {
  return {
    ...state,
    osInstaller: {
      ...state.osInstaller,
      ...patch,
    },
    lastNoticeRu: null,
  };
}

export function advanceOsInstallerNext(state: RigState): RigState {
  const { osInstaller } = state;

  switch (osInstaller.step) {
    case 'language':
      return {
        ...state,
        osInstaller: {
          ...osInstaller,
          step: 'edition',
        },
        lastNoticeRu: null,
      };

    case 'edition':
      if (!osInstaller.licenseAccepted) {
        return {
          ...state,
          lastNoticeRu:
            'Примите условия лицензионного соглашения для продолжения установки ОС.',
        };
      }
      return {
        ...state,
        osInstaller: {
          ...osInstaller,
          step: 'partition',
        },
        lastNoticeRu: null,
      };

    case 'partition':
      return startOsInstallation(state);

    case 'installing':
      return {
        ...state,
        osInstaller: {
          ...osInstaller,
          step: 'oobe_complete',
        },
        lastNoticeRu: null,
      };

    case 'oobe_complete':
      return finishOsInstallationAndReboot(state);
  }
}

export function setOsInstallerLicense(
  state: RigState,
  accepted: boolean,
): RigState {
  return {
    ...state,
    osInstaller: {
      ...state.osInstaller,
      licenseAccepted: accepted,
    },
    lastNoticeRu: null,
  };
}

export function selectOsInstallerDrive(
  state: RigState,
  driveInstanceId: string,
): RigState {
  const detectedIds = new Set(getDetectedDriveIds(state));
  if (!detectedIds.has(driveInstanceId)) {
    return {
      ...state,
      lastNoticeRu: 'Выбранный накопитель не обнаружен.',
    };
  }

  const changed = state.osInstaller.selectedDriveInstanceId !== driveInstanceId;
  return {
    ...state,
    osInstaller: {
      ...state.osInstaller,
      selectedDriveInstanceId: driveInstanceId,
      formatted: changed ? false : state.osInstaller.formatted,
    },
    lastNoticeRu: null,
  };
}

export function formatOsInstallerDrive(state: RigState): RigState {
  const detectedIds = new Set(getDetectedDriveIds(state));
  const selectedId = state.osInstaller.selectedDriveInstanceId;
  if (!selectedId || !detectedIds.has(selectedId)) {
    return {
      ...state,
      lastNoticeRu:
        'Выберите обнаруженный накопитель перед форматированием раздела.',
    };
  }

  return {
    ...state,
    osInstaller: {
      ...state.osInstaller,
      formatted: true,
    },
    lastNoticeRu: null,
  };
}

export function startOsInstallation(state: RigState): RigState {
  const detectedIds = new Set(getDetectedDriveIds(state));
  const selectedId = state.osInstaller.selectedDriveInstanceId;

  if (detectedIds.size === 0) {
    return {
      ...state,
      lastNoticeRu: 'Диски не обнаружены.',
    };
  }

  if (!selectedId || !detectedIds.has(selectedId)) {
    return {
      ...state,
      lastNoticeRu: 'Выберите целевой накопитель для установки ОС.',
    };
  }

  if (!state.osInstaller.formatted) {
    return {
      ...state,
      lastNoticeRu:
        'Сначала выполните «Форматировать / Создать раздел» на выбранном диске.',
    };
  }

  return {
    ...state,
    osInstaller: {
      ...state.osInstaller,
      step: 'installing',
    },
    lastNoticeRu: null,
  };
}

export function finishOsInstallationAndReboot(state: RigState): RigState {
  const detectedIds = new Set(getDetectedDriveIds(state));
  const targetId = state.osInstaller.selectedDriveInstanceId;

  if (!targetId || !detectedIds.has(targetId)) {
    return {
      ...state,
      lastNoticeRu:
        'Невозможно завершить установку: целевой накопитель недоступен.',
    };
  }

  if (
    !state.osInstaller.formatted ||
    (state.osInstaller.step !== 'installing' &&
      state.osInstaller.step !== 'oobe_complete')
  ) {
    return {
      ...state,
      lastNoticeRu:
        'Сначала завершите разметку диска и копирование файлов ОС перед перезагрузкой.',
    };
  }

  const hostname = state.osInstaller.hostname.trim();
  const username = state.osInstaller.username.trim();
  if (!hostname || !username) {
    return {
      ...state,
      lastNoticeRu:
        'Укажите имя компьютера (Hostname) и имя учётной записи пользователя.',
    };
  }
  if (hostname.length > 32 || /\s/.test(hostname)) {
    return {
      ...state,
      lastNoticeRu:
        'Имя компьютера (Hostname) не должно содержать пробелов и не может превышать 32 символа.',
    };
  }
  if (username.length > 32 || /\s/.test(username)) {
    return {
      ...state,
      lastNoticeRu:
        'Имя пользователя не должно содержать пробелов и не может превышать 32 символа.',
    };
  }

  if (state.osInstaller.networkMode === 'static') {
    if (
      !isValidIpv4(state.osInstaller.ipAddress) ||
      !isValidIpv4(state.osInstaller.subnetMask) ||
      !isValidIpv4(state.osInstaller.gateway)
    ) {
      return {
        ...state,
        lastNoticeRu:
          'Проверьте корректность статических сетевых параметров IPv4 (IP-адрес, маска подсети, шлюз).',
      };
    }
  }

  const nextDrives = state.drives.map((drive) =>
    drive.instanceId === targetId ? { ...drive, hasOs: true } : drive,
  );
  const nextBootOrder = promoteDriveInBootOrder(state.bootOrder, targetId);
  const nextPendingOrder = promoteDriveInBootOrder(
    state.bios.pendingBootOrder,
    targetId,
  );

  const installedOsConfig: OsInstalledConfig = {
    osEdition: state.osInstaller.osEdition,
    osEditionLabelRu: OS_EDITION_LABELS[state.osInstaller.osEdition],
    languageRu: state.osInstaller.languageRu,
    keyboardLayoutRu: state.osInstaller.keyboardLayoutRu,
    hostname,
    username,
    networkMode: state.osInstaller.networkMode,
    ipAddress: state.osInstaller.ipAddress.trim(),
    subnetMask: state.osInstaller.subnetMask.trim(),
    gateway: state.osInstaller.gateway.trim(),
  };

  const intermediateState: RigState = {
    ...state,
    bootCycleId: state.bootCycleId + 1,
    drives: nextDrives,
    bootOrder: nextBootOrder,
    bios: {
      ...state.bios,
      pendingBootOrder: nextPendingOrder,
    },
    osInstaller: {
      ...state.osInstaller,
      step: 'oobe_complete',
      licenseAccepted: true,
      selectedDriveInstanceId: targetId,
      formatted: true,
      hostname,
      username,
    },
    installedOsConfig,
    lastNoticeRu: null,
  };

  const postResult = evaluatePost(intermediateState);
  const withPost: RigState = {
    ...intermediateState,
    postResult,
  };

  const nextScreenPhase = resolveBootScreenPhase(withPost);
  const bootedDriveId =
    nextScreenPhase === 'os_desktop'
      ? (evaluateBootTarget(withPost).targetId ?? targetId)
      : null;

  return {
    ...withPost,
    postResult: {
      ...postResult,
      ledStatus: {
        ...postResult.ledStatus,
        boot: nextScreenPhase === 'boot_error',
      },
    },
    screenPhase: nextScreenPhase,
    bootedDriveId,
  };
}
