import {
  createEmptyRigState,
  createRandomWorkingRigState,
  createWorkingRigState,
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getRamById,
  getStorageById,
} from '../data';
import type { MonitorInput, ZoomZoneId } from '../types/hardware';
import type {
  AppMode,
  BiosTab,
  FaultId,
  InstalledRamStick,
  InstalledStorageDrive,
  RigState,
  ScreenPhase,
} from '../types/rig';
import {
  commitBiosBootOrder,
  discardBiosPendingState,
  enterBiosState,
  moveBootOption,
  normalizeBootOrder,
} from './biosEngine';
import {
  canAttachGpuPower,
  canAttachMonitorCable,
  checkCoolerCompatibility,
  checkCpuMotherboardCompatibility,
  checkGpuCompatibility,
  checkPsuMotherboardCompatibility,
  checkRamMotherboardCompatibility,
  checkStorageCompatibility,
  getRequiredGpuPcieConnectors,
} from './compatibility';
import { generateFaultRig, isFaultResolved } from './faultGenerator';
import {
  advanceOsInstallerNext,
  createInitialOsInstallerState,
  evaluateBootTarget,
  finishOsInstallationAndReboot,
  formatOsInstallerDrive,
  resolveBootScreenPhase,
  selectOsInstallerDrive,
  setOsInstallerLicense,
  startOsInstallation,
  updateOsInstallerConfig,
  type OsInstallerConfigPatch,
} from './osEngine';
import {
  computeInitialScreenPhaseAfterPost,
  computeOsDiagnosticIssues,
  evaluatePost,
  evaluateVideoSignal,
  isRenderablePostErrorCode,
} from './postEngine';

export type RigAction =
  | { type: 'SET_MODE'; mode: AppMode }
  | { type: 'SET_ZOOM_ZONE'; zone: ZoomZoneId }
  | { type: 'LOAD_PRESET'; preset: 'working' | 'empty' | 'random'; rng?: () => number }
  | {
      type: 'START_FAULT_SCENARIO';
      faultId?: FaultId;
      excludeFaultId?: FaultId | null;
      isMystery?: boolean;
      rng?: () => number;
    }
  | {
      type: 'START_RANDOM_FAULT';
      excludeFaultId?: FaultId | null;
      rng?: () => number;
    }
  | { type: 'TOGGLE_HINT'; open?: boolean }
  | { type: 'CLEAR_NOTICE' }
  | { type: 'INSTALL_MOTHERBOARD'; motherboardId: string | null }
  | { type: 'INSTALL_CPU'; cpuId: string | null }
  | { type: 'INSTALL_COOLER'; coolerId: string | null }
  | { type: 'INSTALL_RAM'; ramId: string; slotIndex?: number; seated?: boolean }
  | { type: 'REMOVE_RAM'; slotIndex: number }
  | { type: 'TOGGLE_RAM_SEATED'; slotIndex: number; seated?: boolean }
  | { type: 'INSTALL_GPU'; gpuId: string | null }
  | { type: 'TOGGLE_GPU_SEATED'; seated?: boolean }
  | {
      type: 'INSTALL_STORAGE';
      storageId: string;
      hasOs?: boolean;
      sataDataConnected?: boolean;
      sataPowerConnected?: boolean;
    }
  | { type: 'REMOVE_STORAGE'; instanceId: string }
  | { type: 'INSTALL_PSU'; psuId: string | null }
  | { type: 'TOGGLE_AC_CORD'; connected?: boolean }
  | { type: 'TOGGLE_PSU_SWITCH'; on?: boolean }
  | { type: 'TOGGLE_ATX_24PIN'; connected?: boolean }
  | { type: 'TOGGLE_EPS_CPU'; connected?: boolean }
  | { type: 'TOGGLE_FPANEL_POWER_SW'; connected?: boolean }
  | { type: 'TOGGLE_CPU_FAN'; connected?: boolean }
  | { type: 'TOGGLE_GPU_POWER'; connected?: boolean }
  | { type: 'TOGGLE_SATA_DATA'; instanceId: string; connected?: boolean }
  | { type: 'TOGGLE_SATA_POWER'; instanceId: string; connected?: boolean }
  | {
      type: 'SET_MONITOR_CABLE';
      target: 'none' | 'mobo' | 'gpu';
      port: MonitorInput | null;
    }
  | { type: 'TOGGLE_MONITOR_POWER'; powerOn?: boolean }
  | { type: 'SET_MONITOR_INPUT'; inputSource: MonitorInput }
  | { type: 'TOGGLE_ETHERNET'; connected?: boolean }
  | { type: 'TOGGLE_CMOS_BATTERY'; installed?: boolean }
  | { type: 'TOGGLE_CPU_SEATED'; seated?: boolean }
  | { type: 'TOGGLE_THERMAL_PASTE'; applied?: boolean }
  | { type: 'TOGGLE_COOLER_MOUNTED'; mounted?: boolean }
  | { type: 'TOGGLE_USB_KEYBOARD'; connected?: boolean }
  | { type: 'TOGGLE_USB_MOUSE'; connected?: boolean }
  | { type: 'TOGGLE_BOOTABLE_USB'; connected?: boolean }
  | { type: 'POWER_ON' }
  | { type: 'POWER_OFF' }
  | { type: 'TOGGLE_POWER' }
  | { type: 'RESTART' }
  | { type: 'ENTER_BIOS'; activeTab?: BiosTab }
  | { type: 'ENTER_BOOT_MENU' }
  | { type: 'CONTINUE_BOOT' }
  | { type: 'SELECT_BOOT_MENU_DEVICE'; deviceId: string }
  | { type: 'SET_BIOS_TAB'; tab: BiosTab }
  | { type: 'MOVE_BIOS_BOOT_OPTION'; index: number; direction: 'up' | 'down' }
  | { type: 'BIOS_SAVE_AND_EXIT' }
  | { type: 'BIOS_DISCARD_AND_EXIT' }
  | { type: 'OS_INSTALL_NEXT' }
  | { type: 'OS_INSTALL_SET_LICENSE'; accepted: boolean }
  | { type: 'OS_INSTALL_SELECT_DRIVE'; instanceId: string }
  | { type: 'OS_INSTALL_FORMAT_DRIVE' }
  | { type: 'OS_INSTALL_START' }
  | { type: 'OS_INSTALL_UPDATE_CONFIG'; patch: OsInstallerConfigPatch }
  | { type: 'OS_INSTALL_FINISH_REBOOT' };

const POWER_SAFETY_NOTICE =
  'Сначала выключите ПК перед заменой внутренних компонентов или кабелей!';

const INTERNAL_MUTATION_ACTIONS = new Set<RigAction['type']>([
  'INSTALL_MOTHERBOARD',
  'INSTALL_CPU',
  'INSTALL_COOLER',
  'INSTALL_RAM',
  'REMOVE_RAM',
  'TOGGLE_RAM_SEATED',
  'INSTALL_GPU',
  'TOGGLE_GPU_SEATED',
  'INSTALL_STORAGE',
  'REMOVE_STORAGE',
  'INSTALL_PSU',
  'TOGGLE_ATX_24PIN',
  'TOGGLE_EPS_CPU',
  'TOGGLE_FPANEL_POWER_SW',
  'TOGGLE_CPU_FAN',
  'TOGGLE_GPU_POWER',
  'TOGGLE_SATA_DATA',
  'TOGGLE_SATA_POWER',
  'TOGGLE_CMOS_BATTERY',
  'TOGGLE_CPU_SEATED',
  'TOGGLE_THERMAL_PASTE',
  'TOGGLE_COOLER_MOUNTED',
]);

function computeStandbyFlag(state: RigState): boolean {
  return Boolean(
    getPsuById(state.psuId) &&
      getMotherboardById(state.motherboardId) &&
      state.cables.acCordConnected &&
      state.cables.psuSwitchOn &&
      state.cables.atx24Pin,
  );
}

function withStandbyUpdated(state: RigState): RigState {
  if (state.powerState === 'on') {
    return state;
  }
  const hasStandbyPower = computeStandbyFlag(state);
  if (state.postResult.hasStandbyPower === hasStandbyPower) {
    return state;
  }
  return {
    ...state,
    postResult: {
      ...state.postResult,
      hasStandbyPower,
    },
  };
}

function powerOffRig(state: RigState, noticeRu: string | null = null): RigState {
  const next: RigState = {
    ...state,
    powerState: 'off',
    screenPhase: 'off',
    resumeScreenPhase: undefined,
    bootedDriveId: null,
    postResult: {
      ...state.postResult,
      fansSpinning: false,
      hasStandbyPower: computeStandbyFlag(state),
      ledStatus: { cpu: false, dram: false, vga: false, boot: false },
    },
    lastNoticeRu: noticeRu,
  };
  return next;
}

function runPowerOnOrRestart(state: RigState): RigState {
  const postResult = evaluatePost(state);

  if (!postResult.fansSpinning) {
    const hidePowerSpoiler =
      state.mode === 'training' && !isFaultResolved(state);
    return {
      ...state,
      powerState: 'off',
      screenPhase: 'off',
      resumeScreenPhase: undefined,
      bootedDriveId: null,
      postResult,
      lastNoticeRu: hidePowerSpoiler
        ? 'ПК не реагирует на кнопку включения — вентиляторы не запускаются, звуковые сигналы и видеосигнал отсутствуют.'
        : postResult.errorMessageRu,
    };
  }

  const poweredState: RigState = {
    ...state,
    powerState: 'on',
    resumeScreenPhase: undefined,
    bootedDriveId: null,
    bootCycleId: state.bootCycleId + 1,
    postResult,
    osInstaller: createInitialOsInstallerState(),
    lastNoticeRu: null,
  };

  const screenPhase = computeInitialScreenPhaseAfterPost(
    poweredState,
    postResult,
  );

  return {
    ...poweredState,
    screenPhase,
  };
}

function refreshLiveVideoState(state: RigState): RigState {
  if (state.powerState !== 'on') {
    return state;
  }

  const reachedVideo =
    state.postResult.ok ||
    isRenderablePostErrorCode(state.postResult.errorCode);

  const videoSignal = evaluateVideoSignal(state, reachedVideo);
  const nextPost = {
    ...state.postResult,
    videoSignal,
  };

  let nextScreenPhase: ScreenPhase = state.screenPhase;
  let nextResumePhase: ScreenPhase | undefined = state.resumeScreenPhase;

  if (!state.monitor.powerOn) {
    if (state.screenPhase !== 'off' && state.screenPhase !== 'no_signal') {
      nextResumePhase = state.screenPhase;
    }
    nextScreenPhase = 'off';
  } else if (!videoSignal.hasSignal) {
    if (state.screenPhase !== 'off' && state.screenPhase !== 'no_signal') {
      nextResumePhase = state.screenPhase;
    }
    nextScreenPhase = 'no_signal';
  } else if (
    state.screenPhase === 'no_signal' ||
    state.screenPhase === 'off'
  ) {
    if (
      state.resumeScreenPhase &&
      state.resumeScreenPhase !== 'off' &&
      state.resumeScreenPhase !== 'no_signal'
    ) {
      nextScreenPhase = state.resumeScreenPhase;
    } else if (isRenderablePostErrorCode(state.postResult.errorCode)) {
      nextScreenPhase = 'post_error';
    } else if (state.postResult.ok) {
      nextScreenPhase = 'post_logo';
    } else {
      nextScreenPhase = 'no_signal';
    }
    nextResumePhase = undefined;
  } else {
    nextResumePhase = undefined;
  }

  return {
    ...state,
    postResult: nextPost,
    screenPhase: nextScreenPhase,
    resumeScreenPhase: nextResumePhase,
  };
}

function refreshLiveOsIssues(state: RigState): RigState {
  if (state.powerState !== 'on' || !state.postResult.ok) {
    return state;
  }
  const osIssues = computeOsDiagnosticIssues(state, state.postResult.cpuTempC);
  return {
    ...state,
    postResult: {
      ...state.postResult,
      osIssues,
    },
  };
}

function nextDriveInstanceId(drives: InstalledStorageDrive[]): string {
  const used = new Set(drives.map((d) => d.instanceId));
  let idx = 1;
  while (used.has(`drive-${idx}`)) {
    idx += 1;
  }
  return `drive-${idx}`;
}

function nextStorageSlotLabel(
  drives: InstalledStorageDrive[],
  isM2: boolean,
): string {
  const used = new Set(drives.map((d) => d.slotLabel));
  const prefix = isM2 ? 'M2_' : 'SATA';
  let idx = 1;
  while (used.has(`${prefix}${idx}`)) {
    idx += 1;
  }
  return `${prefix}${idx}`;
}

export function rigReducer(state: RigState, action: RigAction): RigState {
  if (state.powerState === 'on' && INTERNAL_MUTATION_ACTIONS.has(action.type)) {
    return {
      ...state,
      lastNoticeRu: POWER_SAFETY_NOTICE,
      noticePulseId: (state.noticePulseId ?? 0) + 1,
    };
  }

  switch (action.type) {
    case 'SET_MODE': {
      if (action.mode === state.mode) return state;
      if (action.mode === 'training') {
        return {
          ...generateFaultRig({
            excludeFaultId: state.activeFaultId,
            excludeMotherboardId: state.motherboardId,
          }),
          bootCycleId: state.bootCycleId,
          bootedDriveId: null,
        };
      }
      const working = createWorkingRigState();
      return {
        ...working,
        bootCycleId: state.bootCycleId,
        bootedDriveId: null,
        mode: 'free',
        activeFaultId: null,
        isMysteryFault: false,
        hintUsedForCurrentFault: false,
      };
    }

    case 'SET_ZOOM_ZONE':
      return {
        ...state,
        activeZoomZone: action.zone,
      };

    case 'LOAD_PRESET': {
      const next =
        action.preset === 'working'
          ? createWorkingRigState()
          : action.preset === 'random'
            ? createRandomWorkingRigState({
                excludeMotherboardId: state.motherboardId,
                rng: action.rng,
              })
            : createEmptyRigState();
      return {
        ...next,
        bootCycleId: state.bootCycleId,
        bootedDriveId: null,
        mode: 'free',
        activeFaultId: null,
        isMysteryFault: false,
        hintUsedForCurrentFault: false,
      };
    }

    case 'START_FAULT_SCENARIO':
      return {
        ...generateFaultRig({
          faultId: action.faultId,
          excludeFaultId:
            action.excludeFaultId !== undefined
              ? action.excludeFaultId
              : state.activeFaultId,
          excludeMotherboardId: state.motherboardId,
          isMystery: action.isMystery,
          rng: action.rng,
        }),
        bootCycleId: state.bootCycleId,
        bootedDriveId: null,
      };

    case 'START_RANDOM_FAULT':
      return {
        ...generateFaultRig({
          excludeFaultId:
            action.excludeFaultId !== undefined
              ? action.excludeFaultId
              : state.activeFaultId,
          excludeMotherboardId: state.motherboardId,
          isMystery: true,
          rng: action.rng,
        }),
        bootCycleId: state.bootCycleId,
        bootedDriveId: null,
      };

    case 'TOGGLE_HINT': {
      const nextOpen =
        action.open !== undefined ? action.open : !state.hintOpen;
      const markHintUsed =
        nextOpen &&
        state.mode === 'training' &&
        state.activeFaultId !== null &&
        !isFaultResolved(state);
      return {
        ...state,
        hintOpen: nextOpen,
        hintUsedForCurrentFault:
          state.hintUsedForCurrentFault || markHintUsed,
      };
    }

    case 'CLEAR_NOTICE':
      return {
        ...state,
        lastNoticeRu: null,
      };

    case 'INSTALL_MOTHERBOARD': {
      if (action.motherboardId === null) {
        return withStandbyUpdated({
          ...state,
          motherboardId: null,
          cpuId: null,
          cpuSeated: false,
          thermalPasteApplied: false,
          coolerId: null,
          coolerMounted: false,
          cmosBatteryInstalled: false,
          gpuId: null,
          gpuSeated: false,
          ramSticks: [],
          drives: [],
          bootOrder: [],
          bios: { activeTab: 'main', pendingBootOrder: [] },
          cables: {
            ...state.cables,
            atx24Pin: false,
            epsCpuPower: false,
            frontPanelPowerSw: false,
            cpuFanConnected: false,
            gpuPowerConnected: false,
            monitorCable: { target: 'none', port: null },
          },
          lastNoticeRu:
            'Материнская плата снята — зависимые комплектующие и внутренние кабели извлечены.',
        });
      }

      const newMb = getMotherboardById(action.motherboardId);
      if (!newMb) {
        return {
          ...state,
          lastNoticeRu: 'Выбранная материнская плата не найдена в каталоге.',
        };
      }

      const ejected: string[] = [];
      let nextCpuId = state.cpuId;
      let nextCpuSeated = state.cpuSeated;
      let nextThermalPaste = state.thermalPasteApplied;
      const currentCpu = getCpuById(state.cpuId) ?? null;
      if (currentCpu && !checkCpuMotherboardCompatibility(currentCpu, newMb).compatible) {
        ejected.push(currentCpu.name);
        nextCpuId = null;
        nextCpuSeated = false;
        nextThermalPaste = false;
      }

      const survivingCpu = getCpuById(nextCpuId) ?? null;
      let nextCoolerId = state.coolerId;
      let nextCoolerMounted = state.coolerMounted;
      let nextCpuFanConnected = state.cables.cpuFanConnected;
      const currentCooler = getCoolerById(state.coolerId) ?? null;
      if (
        currentCooler &&
        !checkCoolerCompatibility(currentCooler, newMb, survivingCpu).compatible
      ) {
        ejected.push(currentCooler.name);
        nextCoolerId = null;
        nextCoolerMounted = false;
        nextCpuFanConnected = false;
      }

      const nextRamSticks: InstalledRamStick[] = [];
      let ramCapacitySoFar = 0;
      for (const stick of state.ramSticks) {
        const ram = getRamById(stick.ramId);
        if (!ram) continue;
        const fitsType = ram.memoryType === newMb.memoryType;
        const fitsSlot = stick.slotIndex >= 0 && stick.slotIndex < newMb.memorySlots;
        const fitsCount = nextRamSticks.length < newMb.memorySlots;
        const fitsCap = ramCapacitySoFar + ram.capacityGb <= newMb.maxMemoryGb;
        if (fitsType && fitsSlot && fitsCount && fitsCap) {
          nextRamSticks.push(stick);
          ramCapacitySoFar += ram.capacityGb;
        } else {
          ejected.push(`${ram.name} (слот #${stick.slotIndex + 1})`);
        }
      }

      const psu = getPsuById(state.psuId) ?? null;
      const nextDrives: InstalledStorageDrive[] = [];
      const removedDriveIds = new Set<string>();
      let m2Count = 0;
      let sataCount = 0;
      for (const drive of state.drives) {
        const spec = getStorageById(drive.storageId);
        if (!spec) continue;
        if (spec.interface === 'M2_NVME') {
          if (m2Count < newMb.m2Slots) {
            m2Count += 1;
            nextDrives.push({ ...drive, slotLabel: `M2_${m2Count}` });
          } else {
            ejected.push(spec.name);
            removedDriveIds.add(drive.instanceId);
          }
        } else {
          const maxSata = psu ? Math.min(newMb.sataPorts, psu.sataPowerCount) : newMb.sataPorts;
          if (sataCount < maxSata) {
            sataCount += 1;
            nextDrives.push({ ...drive, slotLabel: `SATA${sataCount}` });
          } else {
            ejected.push(spec.name);
            removedDriveIds.add(drive.instanceId);
          }
        }
      }

      let nextGpuId = state.gpuId;
      let nextGpuSeated = state.gpuSeated;
      let nextGpuPower = state.cables.gpuPowerConnected;
      if (state.gpuId && newMb.pcieX16Slots < 1) {
        const gpu = getGpuById(state.gpuId);
        if (gpu) ejected.push(gpu.name);
        nextGpuId = null;
        nextGpuSeated = false;
        nextGpuPower = false;
      }

      let nextMonitorCable = state.cables.monitorCable;
      if (
        nextMonitorCable.target === 'mobo' &&
        (!nextMonitorCable.port ||
          !newMb.onboardVideoOutputs.includes(nextMonitorCable.port))
      ) {
        ejected.push(`Видеокабель платы (${nextMonitorCable.port ?? 'нет'})`);
        nextMonitorCable = { target: 'none', port: null };
      }

      if (nextGpuId === null && nextMonitorCable.target === 'gpu') {
        nextMonitorCable = { target: 'none', port: null };
      }

      const nextBootOrder = state.bootOrder.filter(
        (id) => !removedDriveIds.has(id),
      );
      const nextPendingOrder = state.bios.pendingBootOrder.filter(
        (id) => !removedDriveIds.has(id),
      );

      let notice: string | null = null;
      if (ejected.length > 0) {
        notice = `Плата заменена на ${newMb.name}. Несовместимые узлы сняты: ${ejected.join(', ')}.`;
      } else if (psu) {
        const psuCheck = checkPsuMotherboardCompatibility(psu, newMb);
        if (psuCheck.severity === 'warning' && psuCheck.reasonRu) {
          notice = psuCheck.reasonRu;
        }
      }

      return withStandbyUpdated({
        ...state,
        motherboardId: newMb.id,
        cpuId: nextCpuId,
        cpuSeated: nextCpuSeated,
        thermalPasteApplied: nextThermalPaste,
        coolerId: nextCoolerId,
        coolerMounted: nextCoolerMounted,
        cmosBatteryInstalled:
          state.motherboardId === null ? true : state.cmosBatteryInstalled,
        gpuId: nextGpuId,
        gpuSeated: nextGpuSeated,
        ramSticks: nextRamSticks,
        drives: nextDrives,
        bootOrder: nextBootOrder,
        bios: {
          ...state.bios,
          pendingBootOrder: nextPendingOrder,
        },
        cables: {
          ...state.cables,
          cpuFanConnected: nextCpuFanConnected,
          gpuPowerConnected: nextGpuPower,
          monitorCable: nextMonitorCable,
        },
        lastNoticeRu: notice,
      });
    }

    case 'INSTALL_CPU': {
      if (action.cpuId === null) {
        return {
          ...state,
          cpuId: null,
          cpuSeated: false,
          thermalPasteApplied: false,
          coolerMounted: false,
          lastNoticeRu: null,
        };
      }
      const mb = getMotherboardById(state.motherboardId);
      if (!mb) {
        return {
          ...state,
          lastNoticeRu: 'Сначала установите материнскую плату.',
        };
      }
      const cpu = getCpuById(action.cpuId);
      if (!cpu) {
        return { ...state, lastNoticeRu: 'Процессор не найден в каталоге.' };
      }
      const check = checkCpuMotherboardCompatibility(cpu, mb);
      if (!check.compatible) {
        return {
          ...state,
          lastNoticeRu: check.reasonRu ?? 'Процессор несовместим с платой.',
        };
      }

      const cooler = getCoolerById(state.coolerId);
      let notice: string | null = null;
      if (cooler) {
        const coolerCheck = checkCoolerCompatibility(cooler, mb, cpu);
        if (coolerCheck.severity === 'warning' && coolerCheck.reasonRu) {
          notice = coolerCheck.reasonRu;
        }
      }

      return {
        ...state,
        cpuId: cpu.id,
        cpuSeated: true,
        thermalPasteApplied:
          state.coolerId === null ? false : state.thermalPasteApplied,
        coolerMounted: state.coolerId !== null ? state.coolerMounted : false,
        lastNoticeRu: notice,
      };
    }

    case 'INSTALL_COOLER': {
      if (action.coolerId === null) {
        return {
          ...state,
          coolerId: null,
          coolerMounted: false,
          cables: {
            ...state.cables,
            cpuFanConnected: false,
          },
          lastNoticeRu: null,
        };
      }
      const mb = getMotherboardById(state.motherboardId);
      if (!mb) {
        return {
          ...state,
          lastNoticeRu: 'Сначала установите материнскую плату.',
        };
      }
      const cooler = getCoolerById(action.coolerId);
      if (!cooler) {
        return { ...state, lastNoticeRu: 'Кулер не найден в каталоге.' };
      }
      const cpu = getCpuById(state.cpuId) ?? null;
      const check = checkCoolerCompatibility(cooler, mb, cpu);
      if (!check.compatible) {
        return {
          ...state,
          lastNoticeRu: check.reasonRu ?? 'Кулер несовместим с сокетом платы.',
        };
      }

      return {
        ...state,
        coolerId: cooler.id,
        coolerMounted: true,
        lastNoticeRu: check.severity === 'warning' ? (check.reasonRu ?? null) : null,
      };
    }

    case 'INSTALL_RAM': {
      const mb = getMotherboardById(state.motherboardId);
      if (!mb) {
        return {
          ...state,
          lastNoticeRu: 'Сначала установите материнскую плату.',
        };
      }
      const ram = getRamById(action.ramId);
      if (!ram) {
        return { ...state, lastNoticeRu: 'Модуль ОЗУ не найден в каталоге.' };
      }

      let targetSlot = action.slotIndex;
      if (targetSlot === undefined) {
        const occupied = new Set(state.ramSticks.map((s) => s.slotIndex));
        for (let i = 0; i < mb.memorySlots; i += 1) {
          if (!occupied.has(i)) {
            targetSlot = i;
            break;
          }
        }
        if (targetSlot === undefined) {
          return {
            ...state,
            lastNoticeRu: `Все слоты ОЗУ (${mb.memorySlots}) уже заняты. Удалите модуль в зоне «CPU и ОЗУ» перед установкой нового.`,
          };
        }
      }

      const check = checkRamMotherboardCompatibility(
        ram,
        mb,
        state.ramSticks,
        targetSlot,
      );
      if (!check.compatible) {
        return {
          ...state,
          lastNoticeRu: check.reasonRu ?? 'Модуль ОЗУ несовместим.',
        };
      }

      const filtered = state.ramSticks.filter((s) => s.slotIndex !== targetSlot);
      const nextSticks: InstalledRamStick[] = [
        ...filtered,
        {
          slotIndex: targetSlot,
          ramId: ram.id,
          seated: action.seated ?? true,
        },
      ].sort((a, b) => a.slotIndex - b.slotIndex);

      return {
        ...state,
        ramSticks: nextSticks,
        lastNoticeRu: null,
      };
    }

    case 'REMOVE_RAM': {
      return {
        ...state,
        ramSticks: state.ramSticks.filter((s) => s.slotIndex !== action.slotIndex),
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_RAM_SEATED': {
      const exists = state.ramSticks.some(
        (s) => s.slotIndex === action.slotIndex,
      );
      if (!exists) return state;
      return {
        ...state,
        ramSticks: state.ramSticks.map((s) =>
          s.slotIndex === action.slotIndex
            ? { ...s, seated: action.seated !== undefined ? action.seated : !s.seated }
            : s,
        ),
        lastNoticeRu: null,
      };
    }

    case 'INSTALL_GPU': {
      if (action.gpuId === null) {
        const clearedCable =
          state.cables.monitorCable.target === 'gpu'
            ? { target: 'none' as const, port: null }
            : state.cables.monitorCable;
        return {
          ...state,
          gpuId: null,
          gpuSeated: false,
          cables: {
            ...state.cables,
            gpuPowerConnected: false,
            monitorCable: clearedCable,
          },
          lastNoticeRu: null,
        };
      }

      const mb = getMotherboardById(state.motherboardId);
      if (!mb) {
        return {
          ...state,
          lastNoticeRu: 'Сначала установите материнскую плату.',
        };
      }
      const gpu = getGpuById(action.gpuId);
      if (!gpu) {
        return { ...state, lastNoticeRu: 'Видеокарта не найдена в каталоге.' };
      }

      const psu = getPsuById(state.psuId) ?? null;
      const check = checkGpuCompatibility(gpu, mb, psu);
      if (!check.compatible) {
        return {
          ...state,
          lastNoticeRu: check.reasonRu ?? 'Видеокарта несовместима.',
        };
      }

      const requiredConnectors = getRequiredGpuPcieConnectors(gpu);
      const nextGpuPower =
        requiredConnectors === 0 ? false : state.cables.gpuPowerConnected;

      let nextMonitorCable = state.cables.monitorCable;
      let cableNotice: string | null = null;
      if (
        nextMonitorCable.target === 'gpu' &&
        nextMonitorCable.port &&
        !gpu.videoOutputs.includes(nextMonitorCable.port)
      ) {
        nextMonitorCable = { target: 'none', port: null };
        cableNotice = `Видеокабель отсоединён: на новой видеокарте ${gpu.name} отсутствует разъём ${state.cables.monitorCable.port}.`;
      }

      return {
        ...state,
        gpuId: gpu.id,
        gpuSeated: true,
        cables: {
          ...state.cables,
          gpuPowerConnected: nextGpuPower,
          monitorCable: nextMonitorCable,
        },
        lastNoticeRu:
          cableNotice ??
          (check.severity === 'warning' ? (check.reasonRu ?? null) : null),
      };
    }

    case 'TOGGLE_GPU_SEATED': {
      if (!state.gpuId) return state;
      return {
        ...state,
        gpuSeated:
          action.seated !== undefined ? action.seated : !state.gpuSeated,
        lastNoticeRu: null,
      };
    }

    case 'INSTALL_STORAGE': {
      const mb = getMotherboardById(state.motherboardId);
      if (!mb) {
        return {
          ...state,
          lastNoticeRu: 'Сначала установите материнскую плату.',
        };
      }
      const storage = getStorageById(action.storageId);
      if (!storage) {
        return { ...state, lastNoticeRu: 'Накопитель не найден в каталоге.' };
      }
      const psu = getPsuById(state.psuId) ?? null;
      const check = checkStorageCompatibility(storage, mb, psu, state.drives);
      if (!check.compatible) {
        return {
          ...state,
          lastNoticeRu: check.reasonRu ?? 'Невозможно установить накопитель.',
        };
      }

      const isM2 = storage.interface === 'M2_NVME';
      const instanceId = nextDriveInstanceId(state.drives);
      const slotLabel = nextStorageSlotLabel(state.drives, isM2);

      const newDrive: InstalledStorageDrive = {
        instanceId,
        storageId: storage.id,
        slotLabel,
        hasOs: action.hasOs ?? false,
        sataDataConnected: isM2 ? false : (action.sataDataConnected ?? true),
        sataPowerConnected: isM2 ? false : (action.sataPowerConnected ?? true),
      };

      return {
        ...state,
        drives: [...state.drives, newDrive],
        bootOrder: [...state.bootOrder, instanceId],
        bios: {
          ...state.bios,
          pendingBootOrder: [...state.bios.pendingBootOrder, instanceId],
        },
        lastNoticeRu: null,
      };
    }

    case 'REMOVE_STORAGE': {
      const exists = state.drives.some(
        (d) => d.instanceId === action.instanceId,
      );
      if (!exists) return state;

      return {
        ...state,
        drives: state.drives.filter((d) => d.instanceId !== action.instanceId),
        bootOrder: state.bootOrder.filter((id) => id !== action.instanceId),
        bios: {
          ...state.bios,
          pendingBootOrder: state.bios.pendingBootOrder.filter(
            (id) => id !== action.instanceId,
          ),
        },
        lastNoticeRu: null,
      };
    }

    case 'INSTALL_PSU': {
      if (action.psuId === null) {
        return withStandbyUpdated({
          ...state,
          psuId: null,
          drives: state.drives.map((d) => ({
            ...d,
            sataPowerConnected: false,
          })),
          cables: {
            ...state.cables,
            atx24Pin: false,
            epsCpuPower: false,
            gpuPowerConnected: false,
          },
          lastNoticeRu: null,
        });
      }

      const psu = getPsuById(action.psuId);
      if (!psu) {
        return { ...state, lastNoticeRu: 'Блок питания не найден в каталоге.' };
      }

      const notices: string[] = [];
      const mb = getMotherboardById(state.motherboardId) ?? null;
      if (mb) {
        const mbCheck = checkPsuMotherboardCompatibility(psu, mb);
        if (!mbCheck.compatible) {
          return {
            ...state,
            lastNoticeRu: mbCheck.reasonRu ?? 'Блок питания несовместим.',
          };
        }
        if (mbCheck.severity === 'warning' && mbCheck.reasonRu) {
          notices.push(mbCheck.reasonRu);
        }
      }

      const gpu = getGpuById(state.gpuId) ?? null;
      let nextGpuPower = state.cables.gpuPowerConnected;
      if (gpu) {
        const needed = getRequiredGpuPcieConnectors(gpu);
        if (needed > psu.pcie6Plus2Count) {
          nextGpuPower = false;
          notices.push(
            `У БП ${psu.name} недостаточно разъёмов PCIe (${psu.pcie6Plus2Count}) для видеокарты ${gpu.name} (нужно ${needed})`,
          );
        } else if (psu.wattage < gpu.recommendedPsuWatts) {
          notices.push(
            `Мощность БП (${psu.wattage} Вт) ниже рекомендуемой для ${gpu.name} (${gpu.recommendedPsuWatts} Вт)`,
          );
        }
      }

      let sataPowerRemaining = psu.sataPowerCount;
      let disconnectedSataPower = 0;
      const nextDrives = state.drives.map((drive) => {
        const spec = getStorageById(drive.storageId);
        if (!spec || spec.interface === 'M2_NVME') {
          return drive;
        }
        if (drive.sataPowerConnected) {
          if (sataPowerRemaining > 0) {
            sataPowerRemaining -= 1;
            return drive;
          }
          disconnectedSataPower += 1;
          return { ...drive, sataPowerConnected: false };
        }
        return drive;
      });
      if (disconnectedSataPower > 0) {
        notices.push(
          `Отключено питание SATA Power у ${disconnectedSataPower} накопителя(ей) из-за лимита разъёмов БП (${psu.sataPowerCount}).`,
        );
      }

      return withStandbyUpdated({
        ...state,
        psuId: psu.id,
        drives: nextDrives,
        cables: {
          ...state.cables,
          gpuPowerConnected: nextGpuPower,
        },
        lastNoticeRu: notices.length > 0 ? notices.join(' ') : null,
      });
    }

    case 'TOGGLE_AC_CORD': {
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !state.cables.acCordConnected;
      const updated: RigState = {
        ...state,
        cables: {
          ...state.cables,
          acCordConnected: nextVal,
        },
        lastNoticeRu: null,
      };
      if (!nextVal && state.powerState === 'on') {
        return powerOffRig(
          updated,
          'Сетевой кабель 220В отключён — питание ПК немедленно прервано.',
        );
      }
      return withStandbyUpdated(updated);
    }

    case 'TOGGLE_PSU_SWITCH': {
      const nextVal =
        action.on !== undefined ? action.on : !state.cables.psuSwitchOn;
      const updated: RigState = {
        ...state,
        cables: {
          ...state.cables,
          psuSwitchOn: nextVal,
        },
        lastNoticeRu: null,
      };
      if (!nextVal && state.powerState === 'on') {
        return powerOffRig(
          updated,
          'Тумблер БП переведён в «O» — питание ПК отключено.',
        );
      }
      return withStandbyUpdated(updated);
    }

    case 'TOGGLE_ATX_24PIN': {
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !state.cables.atx24Pin;
      if (nextVal && (!state.psuId || !state.motherboardId)) {
        return {
          ...state,
          lastNoticeRu:
            'Для подключения ATX 24-pin должны быть установлены материнская плата и БП.',
        };
      }
      return withStandbyUpdated({
        ...state,
        cables: { ...state.cables, atx24Pin: nextVal },
        lastNoticeRu: null,
      });
    }

    case 'TOGGLE_EPS_CPU': {
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !state.cables.epsCpuPower;
      if (nextVal && (!state.psuId || !state.motherboardId)) {
        return {
          ...state,
          lastNoticeRu:
            'Для подключения CPU_PWR (4+4 pin EPS) установите плату и БП.',
        };
      }
      return {
        ...state,
        cables: { ...state.cables, epsCpuPower: nextVal },
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_FPANEL_POWER_SW': {
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !state.cables.frontPanelPowerSw;
      if (nextVal && !state.motherboardId) {
        return {
          ...state,
          lastNoticeRu:
            'Для подключения колодки F_PANEL установите материнскую плату.',
        };
      }
      return {
        ...state,
        cables: { ...state.cables, frontPanelPowerSw: nextVal },
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_CPU_FAN': {
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !state.cables.cpuFanConnected;
      if (nextVal && (!state.coolerId || !state.motherboardId)) {
        return {
          ...state,
          lastNoticeRu:
            'Для подключения разъёма CPU_FAN установите плату и кулер процессора.',
        };
      }
      return {
        ...state,
        cables: { ...state.cables, cpuFanConnected: nextVal },
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_GPU_POWER': {
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !state.cables.gpuPowerConnected;
      if (nextVal) {
        const gpu = getGpuById(state.gpuId);
        const psu = getPsuById(state.psuId);
        const check = canAttachGpuPower(gpu, psu);
        if (!check.compatible) {
          return {
            ...state,
            lastNoticeRu:
              check.reasonRu ?? 'Невозможно подключить питание видеокарты.',
          };
        }
        if (check.code === 'GPU_BUS_POWERED') {
          return {
            ...state,
            cables: { ...state.cables, gpuPowerConnected: false },
            lastNoticeRu: check.reasonRu ?? null,
          };
        }
      }
      return {
        ...state,
        cables: { ...state.cables, gpuPowerConnected: nextVal },
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_SATA_DATA': {
      const drive = state.drives.find((d) => d.instanceId === action.instanceId);
      if (!drive) return state;
      const spec = getStorageById(drive.storageId);
      if (!spec || spec.interface === 'M2_NVME') return state;
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !drive.sataDataConnected;

      return {
        ...state,
        drives: state.drives.map((d) =>
          d.instanceId === action.instanceId
            ? { ...d, sataDataConnected: nextVal }
            : d,
        ),
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_SATA_POWER': {
      const drive = state.drives.find((d) => d.instanceId === action.instanceId);
      if (!drive) return state;
      const spec = getStorageById(drive.storageId);
      if (!spec || spec.interface === 'M2_NVME') return state;
      const nextVal =
        action.connected !== undefined
          ? action.connected
          : !drive.sataPowerConnected;

      if (nextVal) {
        const psu = getPsuById(state.psuId);
        if (!psu) {
          return {
            ...state,
            lastNoticeRu: 'Сначала установите блок питания.',
          };
        }
        const currentlyPowered = state.drives.filter((d) => {
          const s = getStorageById(d.storageId);
          return (
            s &&
            s.interface !== 'M2_NVME' &&
            d.instanceId !== drive.instanceId &&
            d.sataPowerConnected
          );
        }).length;
        if (currentlyPowered >= psu.sataPowerCount) {
          return {
            ...state,
            lastNoticeRu: `Все разъёмы SATA Power (${psu.sataPowerCount}) у БП ${psu.name} уже заняты.`,
          };
        }
      }

      return {
        ...state,
        drives: state.drives.map((d) =>
          d.instanceId === action.instanceId
            ? { ...d, sataPowerConnected: nextVal }
            : d,
        ),
        lastNoticeRu: null,
      };
    }

    case 'SET_MONITOR_CABLE': {
      const mb = getMotherboardById(state.motherboardId) ?? null;
      const gpu = getGpuById(state.gpuId) ?? null;
      const check = canAttachMonitorCable(action.target, action.port, mb, gpu);
      if (!check.compatible) {
        return {
          ...state,
          lastNoticeRu:
            check.reasonRu ?? 'Невозможно подключить видеокабель к выбранному порту.',
        };
      }

      const updated: RigState = {
        ...state,
        cables: {
          ...state.cables,
          monitorCable: {
            target: action.target,
            port: action.target === 'none' ? null : action.port,
          },
        },
        lastNoticeRu: null,
      };
      return refreshLiveVideoState(updated);
    }

    case 'TOGGLE_MONITOR_POWER': {
      const nextPower =
        action.powerOn !== undefined ? action.powerOn : !state.monitor.powerOn;
      const updated: RigState = {
        ...state,
        monitor: {
          ...state.monitor,
          powerOn: nextPower,
        },
        lastNoticeRu: null,
      };
      return refreshLiveVideoState(updated);
    }

    case 'SET_MONITOR_INPUT': {
      const updated: RigState = {
        ...state,
        monitor: {
          ...state.monitor,
          inputSource: action.inputSource,
        },
        lastNoticeRu: null,
      };
      return refreshLiveVideoState(updated);
    }

    case 'TOGGLE_ETHERNET': {
      const nextConnected =
        action.connected !== undefined
          ? action.connected
          : !state.cables.ethernetConnected;
      return refreshLiveOsIssues({
        ...state,
        cables: {
          ...state.cables,
          ethernetConnected: nextConnected,
        },
        lastNoticeRu: null,
      });
    }

    case 'TOGGLE_CMOS_BATTERY': {
      if (!state.motherboardId) {
        return {
          ...state,
          lastNoticeRu: 'Сначала установите материнскую плату.',
        };
      }
      const nextInstalled =
        action.installed !== undefined
          ? action.installed
          : !state.cmosBatteryInstalled;
      return {
        ...state,
        cmosBatteryInstalled: nextInstalled,
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_CPU_SEATED': {
      if (!state.cpuId) return state;
      if (state.coolerId && state.coolerMounted) {
        return {
          ...state,
          lastNoticeRu:
            'Сначала снимите кулер процессора, чтобы открыть сокет CPU.',
        };
      }
      const nextSeated =
        action.seated !== undefined ? action.seated : !state.cpuSeated;
      return {
        ...state,
        cpuSeated: nextSeated,
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_THERMAL_PASTE': {
      if (!state.cpuId || !state.cpuSeated) {
        return {
          ...state,
          lastNoticeRu:
            'Для нанесения термопасты процессор должен быть установлен и зафиксирован в сокете.',
        };
      }
      if (state.coolerId && state.coolerMounted) {
        return {
          ...state,
          lastNoticeRu:
            'Сначала снимите кулер процессора, чтобы получить доступ к крышке CPU.',
        };
      }
      const nextApplied =
        action.applied !== undefined
          ? action.applied
          : !state.thermalPasteApplied;
      return {
        ...state,
        thermalPasteApplied: nextApplied,
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_COOLER_MOUNTED': {
      if (!state.coolerId) return state;
      const nextMounted =
        action.mounted !== undefined ? action.mounted : !state.coolerMounted;
      return {
        ...state,
        coolerMounted: nextMounted,
        lastNoticeRu: null,
      };
    }

    case 'TOGGLE_USB_KEYBOARD': {
      const nextConnected =
        action.connected !== undefined
          ? action.connected
          : !state.cables.usbKeyboardConnected;
      return refreshLiveOsIssues({
        ...state,
        cables: {
          ...state.cables,
          usbKeyboardConnected: nextConnected,
        },
        lastNoticeRu: null,
      });
    }

    case 'TOGGLE_USB_MOUSE': {
      const nextConnected =
        action.connected !== undefined
          ? action.connected
          : !state.cables.usbMouseConnected;
      return refreshLiveOsIssues({
        ...state,
        cables: {
          ...state.cables,
          usbMouseConnected: nextConnected,
        },
        lastNoticeRu: null,
      });
    }

    case 'TOGGLE_BOOTABLE_USB': {
      const nextConnected =
        action.connected !== undefined
          ? action.connected
          : !state.cables.bootableUsbConnected;
      if (
        state.powerState === 'on' &&
        state.screenPhase === 'os_installer' &&
        !nextConnected &&
        state.osInstaller.step !== 'oobe_complete'
      ) {
        return {
          ...state,
          cables: {
            ...state.cables,
            bootableUsbConnected: true,
          },
          lastNoticeRu:
            'Нельзя извлечь загрузочную USB-флешку до завершения копирования файлов ОС (шага OOBE) или выключения ПК.',
        };
      }
      const nextBootOrder = nextConnected
        ? state.bootOrder.includes('bootable_usb')
          ? state.bootOrder
          : [...state.bootOrder, 'bootable_usb']
        : state.bootOrder;
      return {
        ...state,
        cables: {
          ...state.cables,
          bootableUsbConnected: nextConnected,
        },
        bootOrder: nextBootOrder,
        lastNoticeRu: null,
      };
    }

    case 'POWER_ON':
      return runPowerOnOrRestart(state);

    case 'POWER_OFF':
      return powerOffRig(state);

    case 'TOGGLE_POWER':
      if (state.powerState === 'on') {
        return powerOffRig(state);
      }
      return runPowerOnOrRestart(state);

    case 'RESTART':
      return runPowerOnOrRestart(state);

    case 'ENTER_BIOS': {
      if (state.powerState !== 'on') return state;
      if (!state.cables.usbKeyboardConnected) {
        const hideCoaching = state.mode === 'training' && !isFaultResolved(state);
        return {
          ...state,
          lastNoticeRu: hideCoaching
            ? 'USB-клавиатура не обнаружена.'
            : 'USB-клавиатура не обнаружена — подключите её в зоне «БП и периферия» для входа в UEFI BIOS.',
        };
      }
      const canEnterBios =
        state.postResult.ok ||
        state.postResult.errorCode === 'cpu_fan_disconnected' ||
        state.postResult.errorCode === 'cooler_unmounted';
      if (!canEnterBios || !state.postResult.videoSignal.hasSignal) {
        return state;
      }
      return {
        ...state,
        screenPhase: 'bios',
        resumeScreenPhase: undefined,
        bootedDriveId: null,
        bios: enterBiosState(state, action.activeTab ?? 'main'),
        lastNoticeRu: null,
      };
    }

    case 'ENTER_BOOT_MENU': {
      if (state.powerState !== 'on') return state;
      if (!state.cables.usbKeyboardConnected) {
        const hideCoaching = state.mode === 'training' && !isFaultResolved(state);
        return {
          ...state,
          lastNoticeRu: hideCoaching
            ? 'USB-клавиатура не обнаружена.'
            : 'USB-клавиатура не обнаружена — подключите её в зоне «БП и периферия» для вызова Boot Menu.',
        };
      }
      if (!state.postResult.ok || !state.postResult.videoSignal.hasSignal) {
        return state;
      }
      return {
        ...state,
        screenPhase: 'boot_menu',
        resumeScreenPhase: undefined,
        bootedDriveId: null,
        lastNoticeRu: null,
      };
    }

    case 'CONTINUE_BOOT': {
      if (state.powerState !== 'on' || !state.postResult.ok) {
        return state;
      }
      const bootEval = evaluateBootTarget(state);
      const nextPhase = resolveBootScreenPhase(state);
      return {
        ...state,
        screenPhase: nextPhase,
        resumeScreenPhase: undefined,
        bootedDriveId: nextPhase === 'os_desktop' ? bootEval.targetId : null,
        postResult: {
          ...state.postResult,
          ledStatus: {
            ...state.postResult.ledStatus,
            boot: nextPhase === 'boot_error',
          },
        },
        osInstaller:
          nextPhase === 'os_installer'
            ? createInitialOsInstallerState()
            : state.osInstaller,
        lastNoticeRu: null,
      };
    }

    case 'SELECT_BOOT_MENU_DEVICE': {
      if (state.powerState !== 'on' || !state.postResult.ok) {
        return state;
      }
      if (!state.cables.usbKeyboardConnected) {
        const hideCoaching = state.mode === 'training' && !isFaultResolved(state);
        return {
          ...state,
          lastNoticeRu: hideCoaching
            ? 'USB-клавиатура не обнаружена.'
            : 'USB-клавиатура не обнаружена — подключите её в зоне «БП и периферия».',
        };
      }
      const bootEval = evaluateBootTarget(state, action.deviceId);
      const nextPhase = resolveBootScreenPhase(state, action.deviceId);
      return {
        ...state,
        screenPhase: nextPhase,
        resumeScreenPhase: undefined,
        bootedDriveId: nextPhase === 'os_desktop' ? bootEval.targetId : null,
        postResult: {
          ...state.postResult,
          ledStatus: {
            ...state.postResult.ledStatus,
            boot: nextPhase === 'boot_error',
          },
        },
        osInstaller:
          nextPhase === 'os_installer'
            ? createInitialOsInstallerState()
            : state.osInstaller,
        lastNoticeRu: null,
      };
    }

    case 'SET_BIOS_TAB': {
      if (state.screenPhase !== 'bios') return state;
      return {
        ...state,
        bios: {
          ...state.bios,
          activeTab: action.tab,
        },
        lastNoticeRu: null,
      };
    }

    case 'MOVE_BIOS_BOOT_OPTION': {
      if (state.screenPhase !== 'bios') return state;
      const normalized = normalizeBootOrder(state, state.bios.pendingBootOrder);
      const moved = moveBootOption(normalized, action.index, action.direction);
      return {
        ...state,
        bios: {
          ...state.bios,
          pendingBootOrder: moved,
        },
        lastNoticeRu: null,
      };
    }

    case 'BIOS_SAVE_AND_EXIT': {
      if (state.screenPhase !== 'bios') return state;
      const committedOrder = commitBiosBootOrder(state);
      const updatedState: RigState = {
        ...state,
        bootOrder: committedOrder,
        bios: {
          activeTab: 'main',
          pendingBootOrder: committedOrder,
        },
      };
      return runPowerOnOrRestart(updatedState);
    }

    case 'BIOS_DISCARD_AND_EXIT': {
      if (state.screenPhase !== 'bios') return state;
      const updatedState: RigState = {
        ...state,
        bios: discardBiosPendingState(state),
      };
      return runPowerOnOrRestart(updatedState);
    }

    case 'OS_INSTALL_NEXT':
      if (state.screenPhase !== 'os_installer') return state;
      return advanceOsInstallerNext(state);

    case 'OS_INSTALL_SET_LICENSE':
      if (state.screenPhase !== 'os_installer') return state;
      return setOsInstallerLicense(state, action.accepted);

    case 'OS_INSTALL_SELECT_DRIVE':
      if (state.screenPhase !== 'os_installer') return state;
      return selectOsInstallerDrive(state, action.instanceId);

    case 'OS_INSTALL_FORMAT_DRIVE':
      if (state.screenPhase !== 'os_installer') return state;
      return formatOsInstallerDrive(state);

    case 'OS_INSTALL_START':
      if (state.screenPhase !== 'os_installer') return state;
      return startOsInstallation(state);

    case 'OS_INSTALL_UPDATE_CONFIG':
      if (state.screenPhase !== 'os_installer') return state;
      return updateOsInstallerConfig(state, action.patch);

    case 'OS_INSTALL_FINISH_REBOOT':
      if (state.screenPhase !== 'os_installer') return state;
      return {
        ...finishOsInstallationAndReboot(state),
        resumeScreenPhase: undefined,
      };

    default:
      return state;
  }
}
