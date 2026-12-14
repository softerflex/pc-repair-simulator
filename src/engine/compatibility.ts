import {
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getRamById,
  getStorageById,
} from '../data';
import type {
  CoolerSpec,
  CpuSpec,
  GpuSpec,
  MonitorInput,
  MotherboardSpec,
  PsuSpec,
  RamSpec,
  StorageSpec,
} from '../types/hardware';
import type {
  CompatibilityResult,
  InstalledRamStick,
  InstalledStorageDrive,
  RigState,
} from '../types/rig';

const OK: CompatibilityResult = { compatible: true, severity: 'ok' };

export function checkCpuMotherboardCompatibility(
  cpu: CpuSpec,
  motherboard: MotherboardSpec,
): CompatibilityResult {
  if (cpu.socket !== motherboard.socket) {
    return {
      compatible: false,
      severity: 'error',
      code: 'CPU_SOCKET_MISMATCH',
      reasonRu: `Несовместимый сокет: процессор ${cpu.name} требует ${cpu.socket}, на плате установлен ${motherboard.socket}`,
    };
  }

  if (!motherboard.supportedCpuGenerations.includes(cpu.generation)) {
    if (
      motherboard.socket === 'LGA1200' &&
      (motherboard.chipset === 'H410' || motherboard.chipset === 'B460') &&
      cpu.generation === 'intel-11th'
    ) {
      return {
        compatible: false,
        severity: 'error',
        code: 'CPU_GEN_UNSUPPORTED',
        reasonRu: `Чипсет ${motherboard.chipset} (${motherboard.name}) не поддерживает процессоры Intel 11-го поколения`,
      };
    }
    return {
      compatible: false,
      severity: 'error',
      code: 'CPU_GEN_UNSUPPORTED',
      reasonRu: `Чипсет ${motherboard.chipset} платы ${motherboard.name} не поддерживает поколение процессора ${cpu.name}`,
    };
  }

  if (!cpu.supportedMemory.includes(motherboard.memoryType)) {
    return {
      compatible: false,
      severity: 'error',
      code: 'CPU_MEMORY_MISMATCH',
      reasonRu: `Плата поддерживает ${motherboard.memoryType}, а процессор ${cpu.name} поддерживает только ${cpu.supportedMemory.join('/')}`,
    };
  }

  return OK;
}

export function checkRamMotherboardCompatibility(
  ram: RamSpec,
  motherboard: MotherboardSpec,
  existingSticks: InstalledRamStick[] = [],
  targetSlotIndex?: number,
): CompatibilityResult {
  if (ram.memoryType !== motherboard.memoryType) {
    const targetKey = `${motherboard.memoryType}-KEY`;
    return {
      compatible: false,
      severity: 'error',
      code: 'RAM_TYPE_MISMATCH',
      reasonRu: `Невозможно установить модуль ${ram.memoryType} (ключ ${ram.notchKey}) в слот ${motherboard.memoryType} (ключ ${targetKey})`,
    };
  }

  if (
    targetSlotIndex !== undefined &&
    (targetSlotIndex < 0 || targetSlotIndex >= motherboard.memorySlots)
  ) {
    return {
      compatible: false,
      severity: 'error',
      code: 'RAM_SLOT_OUT_OF_RANGE',
      reasonRu: `Слот ОЗУ #${targetSlotIndex + 1} отсутствует на плате ${motherboard.name} (всего слотов: ${motherboard.memorySlots})`,
    };
  }

  const replacingExisting =
    targetSlotIndex !== undefined &&
    existingSticks.some((s) => s.slotIndex === targetSlotIndex);

  const nextCount = replacingExisting
    ? existingSticks.length
    : existingSticks.length + 1;

  if (nextCount > motherboard.memorySlots) {
    return {
      compatible: false,
      severity: 'error',
      code: 'RAM_SLOTS_FULL',
      reasonRu: `Все слоты ОЗУ (${motherboard.memorySlots}) на материнской плате уже заняты`,
    };
  }

  const baseCapacityGb = existingSticks.reduce((sum, stick) => {
    if (replacingExisting && stick.slotIndex === targetSlotIndex) {
      return sum;
    }
    const spec = getRamById(stick.ramId);
    return sum + (spec ? spec.capacityGb : 0);
  }, 0);

  const nextTotalGb = baseCapacityGb + ram.capacityGb;
  if (nextTotalGb > motherboard.maxMemoryGb) {
    return {
      compatible: false,
      severity: 'error',
      code: 'RAM_CAPACITY_EXCEEDED',
      reasonRu: `Превышен максимальный объём ОЗУ для платы ${motherboard.name}: ${nextTotalGb} ГБ при лимите ${motherboard.maxMemoryGb} ГБ`,
    };
  }

  return OK;
}

export function checkCoolerCompatibility(
  cooler: CoolerSpec,
  motherboard: MotherboardSpec,
  cpu?: CpuSpec | null,
): CompatibilityResult {
  if (!cooler.supportedSockets.includes(motherboard.socket)) {
    return {
      compatible: false,
      severity: 'error',
      code: 'COOLER_SOCKET_MISMATCH',
      reasonRu: `Кулер ${cooler.name} не имеет крепления для сокета ${motherboard.socket}`,
    };
  }

  if (cpu && cpu.tdpWatts > cooler.maxTdpWatts) {
    return {
      compatible: true,
      severity: 'warning',
      code: 'COOLER_TDP_INSUFFICIENT',
      reasonRu: `Мощность кулера (${cooler.maxTdpWatts} Вт) ниже TDP процессора (${cpu.tdpWatts} Вт) — возможен перегрев`,
    };
  }

  return OK;
}

export function checkStorageCompatibility(
  storage: StorageSpec,
  motherboard: MotherboardSpec,
  psu: PsuSpec | null,
  existingDrives: InstalledStorageDrive[],
): CompatibilityResult {
  if (storage.interface === 'M2_NVME') {
    if (motherboard.m2Slots === 0) {
      return {
        compatible: false,
        severity: 'error',
        code: 'NO_M2_SLOTS',
        reasonRu: `На материнской плате ${motherboard.name} отсутствуют слоты M.2`,
      };
    }

    const installedM2 = existingDrives.filter((d) => {
      const spec = getStorageById(d.storageId);
      return spec?.interface === 'M2_NVME';
    }).length;

    if (installedM2 >= motherboard.m2Slots) {
      return {
        compatible: false,
        severity: 'error',
        code: 'M2_SLOTS_FULL',
        reasonRu: `Все слоты M.2 (${motherboard.m2Slots}) на плате уже заняты`,
      };
    }

    return OK;
  }

  const installedSata = existingDrives.filter((d) => {
    const spec = getStorageById(d.storageId);
    return spec?.interface === 'SATA_25_SSD' || spec?.interface === 'SATA_35_HDD';
  }).length;

  if (installedSata >= motherboard.sataPorts) {
    return {
      compatible: false,
      severity: 'error',
      code: 'SATA_PORTS_FULL',
      reasonRu: `Все порты SATA (${motherboard.sataPorts}) на плате уже заняты`,
    };
  }

  if (psu && installedSata >= psu.sataPowerCount) {
    return {
      compatible: false,
      severity: 'error',
      code: 'PSU_SATA_POWER_FULL',
      reasonRu: `У блока питания ${psu.name} недостаточно разъёмов SATA Power (${psu.sataPowerCount}) для ещё одного накопителя`,
    };
  }

  return OK;
}

export function getRequiredGpuPcieConnectors(gpu: GpuSpec): number {
  return gpu.powerConnectors.pcie8Pin + gpu.powerConnectors.pcie6Pin;
}

export function canAttachGpuPower(
  gpu: GpuSpec | null | undefined,
  psu: PsuSpec | null | undefined,
): CompatibilityResult {
  if (!gpu) {
    return {
      compatible: false,
      severity: 'error',
      code: 'NO_GPU',
      reasonRu: 'Видеокарта не установлена',
    };
  }
  const needed = getRequiredGpuPcieConnectors(gpu);
  if (needed === 0) {
    return {
      compatible: true,
      severity: 'ok',
      code: 'GPU_BUS_POWERED',
      reasonRu: 'Видеокарта питается только от слота PCIe и не требует дополнительного кабеля',
    };
  }
  if (!psu) {
    return {
      compatible: false,
      severity: 'error',
      code: 'NO_PSU',
      reasonRu: 'Блок питания не установлен',
    };
  }
  if (psu.pcie6Plus2Count < needed) {
    return {
      compatible: false,
      severity: 'error',
      code: 'PSU_PCIE_CONNECTORS_INSUFFICIENT',
      reasonRu: `Видеокарта ${gpu.name} требует ${needed} разъём(а) питания PCIe, а у БП ${psu.name} доступно ${psu.pcie6Plus2Count}`,
    };
  }
  return OK;
}

export function checkGpuCompatibility(
  gpu: GpuSpec,
  motherboard: MotherboardSpec,
  psu?: PsuSpec | null,
): CompatibilityResult {
  if (motherboard.pcieX16Slots < 1) {
    return {
      compatible: false,
      severity: 'error',
      code: 'NO_PCIE_X16',
      reasonRu: `На плате ${motherboard.name} нет слота PCIe x16`,
    };
  }

  const neededConnectors = getRequiredGpuPcieConnectors(gpu);
  if (psu && neededConnectors > psu.pcie6Plus2Count) {
    return {
      compatible: false,
      severity: 'error',
      code: 'PSU_PCIE_CONNECTORS_INSUFFICIENT',
      reasonRu: `Блок питания ${psu.name} имеет ${psu.pcie6Plus2Count} разъём(а) PCIe 6+2 pin, а видеокарте ${gpu.name} требуется ${neededConnectors}`,
    };
  }

  if (psu && psu.wattage < gpu.recommendedPsuWatts) {
    return {
      compatible: true,
      severity: 'warning',
      code: 'PSU_WATTAGE_LOW_FOR_GPU',
      reasonRu: `Мощность БП (${psu.wattage} Вт) ниже рекомендуемой для ${gpu.name} (${gpu.recommendedPsuWatts} Вт)`,
    };
  }

  return OK;
}

export function checkPsuMotherboardCompatibility(
  psu: PsuSpec,
  motherboard: MotherboardSpec,
): CompatibilityResult {
  if (psu.eps8PinCount < 1) {
    return {
      compatible: false,
      severity: 'error',
      code: 'PSU_NO_EPS',
      reasonRu: `Блок питания ${psu.name} не оснащён кабелем питания процессора CPU_PWR (EPS 8-pin)`,
    };
  }

  if (motherboard.epsConnectors === 2 && psu.eps8PinCount < 2) {
    return {
      compatible: true,
      severity: 'warning',
      code: 'EPS_SINGLE_CONNECTOR_WARNING',
      reasonRu:
        'У платы 2 разъёма CPU_PWR (EPS), у БП только 1 — система запустится, но без запаса под разгон',
    };
  }

  return OK;
}

export function canAttachMonitorCable(
  target: 'none' | 'mobo' | 'gpu',
  port: MonitorInput | null,
  motherboard: MotherboardSpec | null,
  gpu: GpuSpec | null,
): CompatibilityResult {
  if (target === 'none') {
    return OK;
  }

  if (!port) {
    return {
      compatible: false,
      severity: 'error',
      code: 'MONITOR_PORT_REQUIRED',
      reasonRu: 'Выберите тип видеоразъёма (VGA, HDMI или DisplayPort)',
    };
  }

  if (target === 'mobo') {
    if (!motherboard) {
      return {
        compatible: false,
        severity: 'error',
        code: 'NO_MOTHERBOARD',
        reasonRu: 'Материнская плата не установлена',
      };
    }
    if (motherboard.onboardVideoOutputs.length === 0) {
      return {
        compatible: false,
        severity: 'error',
        code: 'NO_ONBOARD_VIDEO_PORTS',
        reasonRu: `На материнской плате ${motherboard.name} отсутствуют встроенные видеовыходы`,
      };
    }
    if (!motherboard.onboardVideoOutputs.includes(port)) {
      return {
        compatible: false,
        severity: 'error',
        code: 'MOBO_PORT_MISSING',
        reasonRu: `На плате ${motherboard.name} отсутствует разъём ${port}`,
      };
    }
    return OK;
  }

  if (!gpu) {
    return {
      compatible: false,
      severity: 'error',
      code: 'NO_GPU',
      reasonRu: 'Дискретная видеокарта не установлена',
    };
  }

  if (!gpu.videoOutputs.includes(port)) {
    return {
      compatible: false,
      severity: 'error',
      code: 'GPU_PORT_MISSING',
      reasonRu: `На видеокарте ${gpu.name} отсутствует разъём ${port}`,
    };
  }

  return OK;
}

export function getEffectiveRamSpeedMt(
  cpu: CpuSpec | null,
  motherboard: MotherboardSpec | null,
  ramSticks: InstalledRamStick[],
): number | null {
  const seatedSpeeds = ramSticks
    .filter((s) => s.seated)
    .map((s) => getRamById(s.ramId)?.speedMt)
    .filter((v): v is number => typeof v === 'number');

  if (seatedSpeeds.length === 0) {
    return null;
  }

  const limits = [...seatedSpeeds];
  if (cpu) {
    limits.push(cpu.maxMemorySpeedMt);
  }
  if (motherboard) {
    limits.push(motherboard.maxMemorySpeedMt);
  }
  return Math.min(...limits);
}

export interface RigValidationSummary {
  valid: boolean;
  errors: CompatibilityResult[];
  warnings: CompatibilityResult[];
  issues: CompatibilityResult[];
}

export function validateRigCompatibility(state: RigState): RigValidationSummary {
  const issues: CompatibilityResult[] = [];

  const motherboard = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;

  if (motherboard && cpu) {
    const res = checkCpuMotherboardCompatibility(cpu, motherboard);
    if (res.severity !== 'ok') issues.push(res);
  }

  if (motherboard && cooler) {
    const res = checkCoolerCompatibility(cooler, motherboard, cpu);
    if (res.severity !== 'ok') issues.push(res);
  }

  if (motherboard && state.ramSticks.length > 0) {
    if (state.ramSticks.length > motherboard.memorySlots) {
      issues.push({
        compatible: false,
        severity: 'error',
        code: 'RAM_SLOTS_FULL',
        reasonRu: `Установлено модулей ОЗУ (${state.ramSticks.length}) больше, чем слотов на плате (${motherboard.memorySlots})`,
      });
    }

    let totalRamGb = 0;
    for (const stick of state.ramSticks) {
      const ram = getRamById(stick.ramId);
      if (!ram) continue;
      totalRamGb += ram.capacityGb;
      if (ram.memoryType !== motherboard.memoryType) {
        issues.push({
          compatible: false,
          severity: 'error',
          code: 'RAM_TYPE_MISMATCH',
          reasonRu: `Несовместимая ОЗУ ${ram.name} (${ram.notchKey}) для платы с типом памяти ${motherboard.memoryType}`,
        });
      }
      if (stick.slotIndex < 0 || stick.slotIndex >= motherboard.memorySlots) {
        issues.push({
          compatible: false,
          severity: 'error',
          code: 'RAM_SLOT_OUT_OF_RANGE',
          reasonRu: `Модуль ОЗУ в слоте #${stick.slotIndex + 1} выходит за пределы слотов платы`,
        });
      }
    }

    if (totalRamGb > motherboard.maxMemoryGb) {
      issues.push({
        compatible: false,
        severity: 'error',
        code: 'RAM_CAPACITY_EXCEEDED',
        reasonRu: `Суммарный объём ОЗУ (${totalRamGb} ГБ) превышает лимит платы (${motherboard.maxMemoryGb} ГБ)`,
      });
    }
  }

  if (motherboard && state.drives.length > 0) {
    let m2Count = 0;
    let sataCount = 0;
    for (const drive of state.drives) {
      const spec = getStorageById(drive.storageId);
      if (!spec) continue;
      if (spec.interface === 'M2_NVME') m2Count += 1;
      else sataCount += 1;
    }

    if (m2Count > motherboard.m2Slots) {
      issues.push({
        compatible: false,
        severity: 'error',
        code: 'M2_SLOTS_FULL',
        reasonRu: `Установлено M.2 накопителей (${m2Count}) больше доступных слотов (${motherboard.m2Slots})`,
      });
    }
    if (sataCount > motherboard.sataPorts) {
      issues.push({
        compatible: false,
        severity: 'error',
        code: 'SATA_PORTS_FULL',
        reasonRu: `Установлено SATA накопителей (${sataCount}) больше портов на плате (${motherboard.sataPorts})`,
      });
    }
    if (psu && sataCount > psu.sataPowerCount) {
      issues.push({
        compatible: false,
        severity: 'error',
        code: 'PSU_SATA_POWER_FULL',
        reasonRu: `Установлено SATA накопителей (${sataCount}) больше разъёмов питания на БП (${psu.sataPowerCount})`,
      });
    }
  }

  if (motherboard && gpu) {
    const res = checkGpuCompatibility(gpu, motherboard, psu);
    if (res.severity !== 'ok') issues.push(res);
  }

  if (motherboard && psu) {
    const res = checkPsuMotherboardCompatibility(psu, motherboard);
    if (res.severity !== 'ok') issues.push(res);
  }

  if (state.cables.monitorCable.target !== 'none') {
    const cableCheck = canAttachMonitorCable(
      state.cables.monitorCable.target,
      state.cables.monitorCable.port,
      motherboard,
      gpu,
    );
    if (cableCheck.severity !== 'ok') {
      issues.push(cableCheck);
    }
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    issues,
  };
}
