import type { MonitorInput, SocketType } from '../types/hardware';
import type {
  InstalledRamStick,
  InstalledStorageDrive,
  OsInstalledConfig,
  OsInstallerState,
  RigState,
} from '../types/rig';
import { COOLERS } from './coolers';
import { CPUS } from './cpus';
import { GPUS } from './gpus';
import { MOTHERBOARDS } from './motherboards';
import { PSUS } from './psus';
import { RAM_MODULES } from './ram';
import { STORAGE_DRIVES } from './storage';

export interface RandomRigOptions {
  rng?: () => number;
  requireDiscreteGpu?: boolean;
  requireIgpuNoDgpu?: boolean;
  requireGpuExternalPower?: boolean;
  requireMoboVideoOutput?: boolean;
  requireSataPrimaryDrive?: boolean;
  requireHddPrimaryDrive?: boolean;
  requireTwoDrives?: boolean;
  requireHighTdpCpuWithLowCooler?: boolean;
  excludeMotherboardId?: string | null;
  preferSocket?: SocketType;
}

export function createDefaultInstalledOsConfig(): OsInstalledConfig {
  return {
    osEdition: 'win11_edu',
    osEditionLabelRu: 'Учебная ОС Pro (Windows 11)',
    languageRu: 'Русский (Россия)',
    keyboardLayoutRu: 'Русская / США (QWERTY)',
    hostname: 'DEMO-PC-01',
    username: 'student',
    networkMode: 'dhcp',
    ipAddress: '192.168.10.25',
    subnetMask: '255.255.255.0',
    gateway: '192.168.10.1',
  };
}

export function createDefaultOsInstallerState(): OsInstallerState {
  return {
    step: 'language',
    osEdition: 'win11_edu',
    languageRu: 'Русский (Россия)',
    keyboardLayoutRu: 'Русская / США (QWERTY)',
    licenseAccepted: false,
    selectedDriveInstanceId: null,
    formatted: false,
    hostname: 'DEMO-PC-01',
    username: 'student',
    networkMode: 'dhcp',
    ipAddress: '192.168.10.25',
    subnetMask: '255.255.255.0',
    gateway: '192.168.10.1',
  };
}

function pickRandom<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(rng() * items.length) % items.length;
  return items[idx];
}

function getMonitorPorts(ports: readonly string[]): MonitorInput[] {
  return ports.filter(
    (p): p is MonitorInput => p === 'HDMI' || p === 'DisplayPort',
  );
}

export function createWorkingRigState(): RigState {
  return {
    mode: 'free',
    activeZoomZone: 'overview',
    motherboardId: 'mb-msi-pro-b660m-a-d4',
    cpuId: 'cpu-i5-12400f',
    cpuSeated: true,
    thermalPasteApplied: true,
    coolerId: 'cooler-id-se224xts',
    coolerMounted: true,
    cmosBatteryInstalled: true,
    gpuId: 'gpu-rtx-3060',
    gpuSeated: true,
    psuId: 'psu-bequiet-600w',
    ramSticks: [
      { slotIndex: 1, ramId: 'ram-ddr4-8g-3200', seated: true },
      { slotIndex: 3, ramId: 'ram-ddr4-8g-3200', seated: true },
    ],
    drives: [
      {
        instanceId: 'drive-1',
        storageId: 'ssd-sata-mx500-500',
        slotLabel: 'SATA1',
        hasOs: true,
        sataDataConnected: true,
        sataPowerConnected: true,
      },
      {
        instanceId: 'drive-2',
        storageId: 'hdd-sata-wdblue-1000',
        slotLabel: 'SATA2',
        hasOs: false,
        sataDataConnected: true,
        sataPowerConnected: true,
      },
    ],
    bootOrder: ['drive-1', 'drive-2'],
    cables: {
      acCordConnected: true,
      psuSwitchOn: true,
      atx24Pin: true,
      epsCpuPower: true,
      frontPanelPowerSw: true,
      cpuFanConnected: true,
      gpuPowerConnected: true,
      monitorCable: {
        target: 'gpu',
        port: 'HDMI',
      },
      ethernetConnected: true,
      usbKeyboardConnected: true,
      usbMouseConnected: true,
      bootableUsbConnected: false,
    },
    monitor: {
      powerOn: true,
      inputSource: 'HDMI',
    },
    powerState: 'off',
    screenPhase: 'off',
    bootedDriveId: null,
    bootCycleId: 0,
    postResult: {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: true,
      ledStatus: {
        cpu: false,
        dram: false,
        vga: false,
        boot: false,
      },
      beepCodeRu: null,
      errorCode: null,
      errorMessageRu: null,
      videoSignal: {
        hasSignal: false,
        reasonRu: null,
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt: null,
      cpuTempC: 25,
      rtcReset: false,
      osIssues: [],
    },
    bios: {
      activeTab: 'main',
      pendingBootOrder: ['drive-1', 'drive-2'],
    },
    osInstaller: createDefaultOsInstallerState(),
    installedOsConfig: createDefaultInstalledOsConfig(),
    activeFaultId: null,
    isMysteryFault: false,
    hintUsedForCurrentFault: false,
    hintOpen: false,
    lastNoticeRu: null,
    noticePulseId: 0,
  };
}

export function createRandomWorkingRigState(
  options: RandomRigOptions = {},
): RigState {
  const rng = options.rng ?? Math.random;

  // 1. Choose Motherboard balanced across all (socket, memoryType) platform buckets
  let mbCandidates = MOTHERBOARDS.filter((mb) => {
    if (options.preferSocket && mb.socket !== options.preferSocket) {
      return false;
    }
    if (
      (options.requireMoboVideoOutput || options.requireIgpuNoDgpu) &&
      getMonitorPorts(mb.onboardVideoOutputs).length === 0
    ) {
      return false;
    }
    if (options.requireIgpuNoDgpu) {
      const hasIgpuCpu = CPUS.some(
        (cpu) =>
          cpu.socket === mb.socket &&
          mb.supportedCpuGenerations.includes(cpu.generation) &&
          cpu.supportedMemory.includes(mb.memoryType) &&
          cpu.integratedGraphics !== null,
      );
      if (!hasIgpuCpu) {
        return false;
      }
    }
    if (options.requireHighTdpCpuWithLowCooler) {
      const hasHotCpu = CPUS.some(
        (cpu) =>
          cpu.socket === mb.socket &&
          mb.supportedCpuGenerations.includes(cpu.generation) &&
          cpu.supportedMemory.includes(mb.memoryType) &&
          cpu.tdpWatts >= 105 &&
          COOLERS.some(
            (c) =>
              c.supportedSockets.includes(mb.socket) &&
              c.coolerStyle === 'box_low_profile' &&
              c.maxTdpWatts < cpu.tdpWatts,
          ),
      );
      if (!hasHotCpu) {
        return false;
      }
    }
    return true;
  });

  if (options.excludeMotherboardId && mbCandidates.length > 1) {
    mbCandidates = mbCandidates.filter(
      (mb) => mb.id !== options.excludeMotherboardId,
    );
  }
  if (mbCandidates.length === 0) {
    mbCandidates = [...MOTHERBOARDS];
  }

  const buckets = new Map<string, typeof mbCandidates>();
  for (const mb of mbCandidates) {
    const key = `${mb.socket}::${mb.memoryType}`;
    const list = buckets.get(key);
    if (list) {
      list.push(mb);
    } else {
      buckets.set(key, [mb]);
    }
  }
  const bucketKeys = Array.from(buckets.keys());
  const chosenBucket = buckets.get(pickRandom(bucketKeys, rng)) ?? mbCandidates;
  const mb = pickRandom(chosenBucket, rng);

  // 2. Choose compatible CPU
  let cpuCandidates = CPUS.filter(
    (cpu) =>
      cpu.socket === mb.socket &&
      mb.supportedCpuGenerations.includes(cpu.generation) &&
      cpu.supportedMemory.includes(mb.memoryType),
  );
  if (options.requireIgpuNoDgpu) {
    const igpuOnly = cpuCandidates.filter((c) => c.integratedGraphics !== null);
    if (igpuOnly.length > 0) {
      cpuCandidates = igpuOnly;
    }
  }
  if (options.requireHighTdpCpuWithLowCooler) {
    const hotCpus = cpuCandidates.filter(
      (c) =>
        c.tdpWatts >= 105 &&
        COOLERS.some(
          (cl) =>
            cl.supportedSockets.includes(mb.socket) &&
            cl.coolerStyle === 'box_low_profile' &&
            cl.maxTdpWatts < c.tdpWatts,
        ),
    );
    if (hotCpus.length > 0) {
      cpuCandidates = hotCpus;
    }
  }
  const cpu = pickRandom(cpuCandidates, rng);

  // 3. Choose TDP-appropriate Cooler matching CoolerStyle tiers (or underpowered box cooler when requested)
  const socketCoolers = COOLERS.filter((c) =>
    c.supportedSockets.includes(mb.socket),
  );
  let coolerCandidates = socketCoolers.filter((c) => c.maxTdpWatts >= cpu.tdpWatts);

  if (options.requireHighTdpCpuWithLowCooler) {
    const weakBoxCoolers = socketCoolers.filter(
      (c) => c.coolerStyle === 'box_low_profile' && c.maxTdpWatts < cpu.tdpWatts,
    );
    if (weakBoxCoolers.length > 0) {
      coolerCandidates = weakBoxCoolers;
    }
  } else if (coolerCandidates.length > 0) {
    let tierCoolers = coolerCandidates;
    if (cpu.tdpWatts <= 65) {
      tierCoolers = coolerCandidates.filter(
        (c) =>
          c.coolerStyle === 'box_low_profile' ||
          c.coolerStyle === 'tower_single',
      );
    } else if (cpu.tdpWatts <= 125) {
      tierCoolers = coolerCandidates.filter(
        (c) =>
          c.coolerStyle === 'tower_single' ||
          (cpu.tdpWatts >= 120 &&
            (c.coolerStyle === 'tower_dual' || c.coolerStyle === 'aio_liquid')),
      );
    } else {
      tierCoolers = coolerCandidates.filter(
        (c) =>
          c.coolerStyle === 'tower_dual' || c.coolerStyle === 'aio_liquid',
      );
    }
    if (tierCoolers.length > 0) {
      coolerCandidates = tierCoolers;
    }
  }
  if (coolerCandidates.length === 0) {
    coolerCandidates = socketCoolers;
  }
  const cooler = pickRandom(coolerCandidates, rng);

  // 4. Choose compatible RAM modules (2 sticks in optimal dual-channel slots)
  let ramCandidates = RAM_MODULES.filter(
    (r) => r.memoryType === mb.memoryType && r.capacityGb * 2 <= mb.maxMemoryGb,
  );
  if (ramCandidates.length === 0) {
    ramCandidates = RAM_MODULES.filter(
      (r) => r.memoryType === mb.memoryType && r.capacityGb <= mb.maxMemoryGb,
    );
  }
  const ramSpec = pickRandom(ramCandidates, rng);
  const ramSlots = mb.memorySlots === 4 ? [1, 3] : [0, 1];
  const ramSticks: InstalledRamStick[] =
    ramSpec.capacityGb * 2 <= mb.maxMemoryGb
      ? ramSlots.map((slotIndex) => ({
          slotIndex,
          ramId: ramSpec.id,
          seated: true,
        }))
      : [{ slotIndex: 0, ramId: ramSpec.id, seated: true }];

  // 5. Choose GPU (skip discrete GPU when requireIgpuNoDgpu; require when no iGPU / no mobo video / fault precondition)
  const mbMonitorPorts = getMonitorPorts(mb.onboardVideoOutputs);
  const mustHaveDiscreteGpu =
    !options.requireIgpuNoDgpu &&
    Boolean(
      options.requireDiscreteGpu ||
        options.requireGpuExternalPower ||
        options.requireMoboVideoOutput ||
        cpu.integratedGraphics === null ||
        mbMonitorPorts.length === 0,
    );
  const useDiscreteGpu = options.requireIgpuNoDgpu
    ? false
    : mustHaveDiscreteGpu || rng() < 0.78;

  let gpu = null;
  if (useDiscreteGpu) {
    let gpuCandidates = GPUS.filter((g) => {
      const gpuPorts = getMonitorPorts(g.videoOutputs);
      if (gpuPorts.length === 0) return false;
      const neededConn =
        g.powerConnectors.pcie8Pin + g.powerConnectors.pcie6Pin;
      if (options.requireGpuExternalPower && neededConn === 0) {
        return false;
      }
      if (
        options.requireMoboVideoOutput &&
        !gpuPorts.some((p) => mbMonitorPorts.includes(p))
      ) {
        return false;
      }
      return true;
    });
    if (gpuCandidates.length === 0) {
      gpuCandidates = GPUS.filter(
        (g) => getMonitorPorts(g.videoOutputs).length > 0,
      );
    }
    gpu = pickRandom(gpuCandidates, rng);
  }

  // 6. Choose Storage Drives (showcase M.2 NVMe + 2.5" SATA SSD + 3.5" SATA HDD cleanly)
  const m2Catalog = STORAGE_DRIVES.filter((s) => s.interface === 'M2_NVME');
  const sataSsdCatalog = STORAGE_DRIVES.filter(
    (s) => s.interface === 'SATA_25_SSD',
  );
  const sataHddCatalog = STORAGE_DRIVES.filter(
    (s) => s.interface === 'SATA_35_HDD',
  );
  const sataAllCatalog = STORAGE_DRIVES.filter(
    (s) => s.interface !== 'M2_NVME',
  );

  const canUseM2Primary =
    !options.requireSataPrimaryDrive &&
    !options.requireHddPrimaryDrive &&
    mb.m2Slots > 0 &&
    m2Catalog.length > 0;

  const primarySpec = options.requireHddPrimaryDrive
    ? pickRandom(sataHddCatalog, rng)
    : canUseM2Primary && rng() < 0.55
      ? pickRandom(m2Catalog, rng)
      : pickRandom(
          sataSsdCatalog.length > 0 ? sataSsdCatalog : sataAllCatalog,
          rng,
        );

  const primaryIsM2 = primarySpec.interface === 'M2_NVME';
  const drives: InstalledStorageDrive[] = [
    {
      instanceId: 'drive-1',
      storageId: primarySpec.id,
      slotLabel: primaryIsM2 ? 'M2_1' : 'SATA1',
      hasOs: true,
      sataDataConnected: !primaryIsM2,
      sataPowerConnected: !primaryIsM2,
    },
  ];

  let m2Used = primaryIsM2 ? 1 : 0;
  let sataUsed = primaryIsM2 ? 0 : 1;

  const addSecondaryDrive =
    options.requireTwoDrives ||
    options.requireHddPrimaryDrive ||
    (!options.requireSataPrimaryDrive && rng() < 0.55);

  if (addSecondaryDrive) {
    const canAddM2 = m2Used < mb.m2Slots && m2Catalog.length > 0;
    let secondarySpec;
    if (options.requireHddPrimaryDrive) {
      secondarySpec =
        canAddM2 && rng() < 0.55
          ? pickRandom(m2Catalog, rng)
          : pickRandom(sataSsdCatalog, rng);
    } else if (primaryIsM2) {
      secondarySpec =
        rng() < 0.65
          ? pickRandom(sataHddCatalog, rng)
          : pickRandom(sataSsdCatalog, rng);
    } else if (options.requireTwoDrives) {
      secondarySpec =
        canAddM2 && rng() < 0.35
          ? pickRandom(m2Catalog, rng)
          : pickRandom(sataHddCatalog, rng);
    } else {
      secondarySpec = pickRandom(sataHddCatalog, rng);
    }

    const secondaryIsM2 = secondarySpec.interface === 'M2_NVME';
    if (secondaryIsM2) {
      m2Used += 1;
    } else {
      sataUsed += 1;
    }
    drives.push({
      instanceId: 'drive-2',
      storageId: secondarySpec.id,
      slotLabel: secondaryIsM2 ? `M2_${m2Used}` : `SATA${sataUsed}`,
      hasOs: false,
      sataDataConnected: !secondaryIsM2,
      sataPowerConnected: !secondaryIsM2,
    });
  }

  // 7. Choose PSU with healthy headroom, connector counts, and EPS support
  const peakDraw = Math.round(
    cpu.tdpWatts * 1.25 + (gpu?.tdpWatts ?? 0) * 1.15 + 75,
  );
  const neededPcie = gpu
    ? gpu.powerConnectors.pcie8Pin + gpu.powerConnectors.pcie6Pin
    : 0;
  const recGpuWatts = gpu?.recommendedPsuWatts ?? 0;

  let psuCandidates = PSUS.filter(
    (p) =>
      p.wattage >= peakDraw &&
      p.wattage >= recGpuWatts &&
      p.pcie6Plus2Count >= neededPcie &&
      p.sataPowerCount >= sataUsed &&
      p.eps8PinCount >= mb.epsConnectors,
  );
  if (psuCandidates.length === 0) {
    psuCandidates = PSUS.filter(
      (p) =>
        p.wattage >= peakDraw &&
        p.pcie6Plus2Count >= neededPcie &&
        p.sataPowerCount >= sataUsed,
    );
  }
  if (psuCandidates.length === 0) {
    psuCandidates = [PSUS[PSUS.length - 1]];
  }
  const psu = pickRandom(psuCandidates, rng);

  // 8. Choose valid monitor cable routing & matching monitor input
  let monitorTarget: 'gpu' | 'mobo' = gpu ? 'gpu' : 'mobo';
  let monitorPort: MonitorInput = 'HDMI';

  if (gpu) {
    const gpuPorts = getMonitorPorts(gpu.videoOutputs);
    const sharedPorts = options.requireMoboVideoOutput
      ? gpuPorts.filter((p) => mbMonitorPorts.includes(p))
      : gpuPorts;
    const pool = sharedPorts.length > 0 ? sharedPorts : gpuPorts;
    monitorPort = pickRandom(pool, rng);
    monitorTarget = 'gpu';
  } else {
    monitorPort = pickRandom(mbMonitorPorts, rng);
    monitorTarget = 'mobo';
  }

  const bootOrder = drives.map((d) => d.instanceId);

  return {
    mode: 'free',
    activeZoomZone: 'overview',
    motherboardId: mb.id,
    cpuId: cpu.id,
    cpuSeated: true,
    thermalPasteApplied: true,
    coolerId: cooler.id,
    coolerMounted: true,
    cmosBatteryInstalled: true,
    gpuId: gpu?.id ?? null,
    gpuSeated: Boolean(gpu),
    psuId: psu.id,
    ramSticks,
    drives,
    bootOrder,
    cables: {
      acCordConnected: true,
      psuSwitchOn: true,
      atx24Pin: true,
      epsCpuPower: true,
      frontPanelPowerSw: true,
      cpuFanConnected: true,
      gpuPowerConnected: Boolean(gpu && neededPcie > 0),
      monitorCable: {
        target: monitorTarget,
        port: monitorPort,
      },
      ethernetConnected: true,
      usbKeyboardConnected: true,
      usbMouseConnected: true,
      bootableUsbConnected: false,
    },
    monitor: {
      powerOn: true,
      inputSource: monitorPort,
    },
    powerState: 'off',
    screenPhase: 'off',
    bootedDriveId: null,
    bootCycleId: 0,
    postResult: {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: true,
      ledStatus: {
        cpu: false,
        dram: false,
        vga: false,
        boot: false,
      },
      beepCodeRu: null,
      errorCode: null,
      errorMessageRu: null,
      videoSignal: {
        hasSignal: false,
        reasonRu: null,
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt: null,
      cpuTempC: 25,
      rtcReset: false,
      osIssues: [],
    },
    bios: {
      activeTab: 'main',
      pendingBootOrder: [...bootOrder],
    },
    osInstaller: createDefaultOsInstallerState(),
    installedOsConfig: createDefaultInstalledOsConfig(),
    activeFaultId: null,
    isMysteryFault: false,
    hintUsedForCurrentFault: false,
    hintOpen: false,
    lastNoticeRu: null,
    noticePulseId: 0,
  };
}

export function createEmptyRigState(): RigState {
  return {
    mode: 'free',
    activeZoomZone: 'overview',
    motherboardId: null,
    cpuId: null,
    cpuSeated: false,
    thermalPasteApplied: false,
    coolerId: null,
    coolerMounted: false,
    cmosBatteryInstalled: false,
    gpuId: null,
    gpuSeated: false,
    psuId: null,
    ramSticks: [],
    drives: [],
    bootOrder: [],
    cables: {
      acCordConnected: false,
      psuSwitchOn: false,
      atx24Pin: false,
      epsCpuPower: false,
      frontPanelPowerSw: false,
      cpuFanConnected: false,
      gpuPowerConnected: false,
      monitorCable: {
        target: 'none',
        port: null,
      },
      ethernetConnected: false,
      usbKeyboardConnected: false,
      usbMouseConnected: false,
      bootableUsbConnected: false,
    },
    monitor: {
      powerOn: true,
      inputSource: 'HDMI',
    },
    powerState: 'off',
    screenPhase: 'off',
    bootedDriveId: null,
    bootCycleId: 0,
    postResult: {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: false,
      ledStatus: {
        cpu: false,
        dram: false,
        vga: false,
        boot: false,
      },
      beepCodeRu: null,
      errorCode: null,
      errorMessageRu: null,
      videoSignal: {
        hasSignal: false,
        reasonRu: null,
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt: null,
      cpuTempC: 25,
      rtcReset: false,
      osIssues: [],
    },
    bios: {
      activeTab: 'main',
      pendingBootOrder: [],
    },
    osInstaller: createDefaultOsInstallerState(),
    installedOsConfig: createDefaultInstalledOsConfig(),
    activeFaultId: null,
    isMysteryFault: false,
    hintUsedForCurrentFault: false,
    hintOpen: false,
    lastNoticeRu: null,
    noticePulseId: 0,
  };
}

export const DEFAULT_RIG_STATE: RigState = createWorkingRigState();
