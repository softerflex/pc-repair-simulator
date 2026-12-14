import {
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getRamById,
  getStorageById,
} from '../data';
import { getRequiredGpuPcieConnectors } from '../engine';
import type { ZoomZoneId } from '../types/hardware';
import type { RigState } from '../types/rig';

export type InspectableCaseZoneId = Exclude<ZoomZoneId, 'overview'>;

export interface CaseNodeDescriptor {
  zone: InspectableCaseZoneId;
  testId: string;
  titleRu: string;
  ariaLabelRu: string;
}

export const CASE_NODE_DESCRIPTORS: Record<
  InspectableCaseZoneId,
  CaseNodeDescriptor
> = {
  cpu_ram: {
    zone: 'cpu_ram',
    testId: 'case-node-cpu-ram',
    titleRu: 'CPU и ОЗУ',
    ariaLabelRu: 'Осмотреть процессор, кулер и слоты оперативной памяти',
  },
  power_panel: {
    zone: 'power_panel',
    testId: 'case-node-power-panel',
    titleRu: 'Питание и F_PANEL',
    ariaLabelRu:
      'Осмотреть разъёмы питания ATX 24-pin, CPU_PWR и колодку F_PANEL',
  },
  gpu_pcie: {
    zone: 'gpu_pcie',
    testId: 'case-node-gpu-pcie',
    titleRu: 'Видеокарта (PCIe)',
    ariaLabelRu:
      'Осмотреть видеокарту, слот PCIe x16 и дополнительное питание',
  },
  storage: {
    zone: 'storage',
    testId: 'case-node-storage',
    titleRu: 'Накопители',
    ariaLabelRu: 'Осмотреть накопители M.2 и SATA и их подключения',
  },
  psu_io: {
    zone: 'psu_io',
    testId: 'case-node-psu-io',
    titleRu: 'БП и задняя панель',
    ariaLabelRu:
      'Осмотреть блок питания, заднюю панель Rear I/O и периферию',
  },
};

export interface CaseOverviewDriveItem {
  instanceId: string;
  slotLabel: string;
  name: string;
  interfaceLabel: 'M.2 NVMe' | '2.5" SSD' | '3.5" HDD';
  capacityGb: number;
}

export interface CaseOverviewSummary {
  motherboardName: string | null;
  motherboardSocket: string | null;
  motherboardMemoryType: string | null;
  cpuName: string | null;
  coolerName: string | null;
  ramCount: number;
  ramTotalGb: number;
  ramSlotCount: number;
  occupiedRamSlots: number[];
  gpuName: string | null;
  gpuVramGb: number | null;
  drives: CaseOverviewDriveItem[];
  psuName: string | null;
  psuWattage: number | null;
  hasStandbyPower: boolean;
  cpuFanSpinning: boolean;
  gpuFansSpinning: boolean;
}

function mapStorageInterfaceLabel(
  iface: 'M2_NVME' | 'SATA_25_SSD' | 'SATA_35_HDD' | undefined,
): 'M.2 NVMe' | '2.5" SSD' | '3.5" HDD' {
  if (iface === 'M2_NVME') return 'M.2 NVMe';
  if (iface === 'SATA_35_HDD') return '3.5" HDD';
  return '2.5" SSD';
}

export function getCaseOverviewSummary(state: RigState): CaseOverviewSummary {
  const mb = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;

  // Spoiler-free invariant: sum ALL installed RAM sticks & slots regardless of stick.seated
  const ramTotalGb = state.ramSticks.reduce((acc, stick) => {
    const spec = getRamById(stick.ramId);
    return acc + (spec ? spec.capacityGb : 0);
  }, 0);

  const occupiedRamSlots = Array.from(
    new Set(state.ramSticks.map((stick) => stick.slotIndex)),
  ).sort((a, b) => a - b);

  // Spoiler-free invariant: omit sataDataConnected, sataPowerConnected, hasOs
  const drives: CaseOverviewDriveItem[] = state.drives.map((drive) => {
    const spec = getStorageById(drive.storageId);
    return {
      instanceId: drive.instanceId,
      slotLabel: drive.slotLabel,
      name: spec?.name ?? drive.storageId,
      interfaceLabel: mapStorageInterfaceLabel(spec?.interface),
      capacityGb: spec?.capacityGb ?? 0,
    };
  });

  const gpuNeedsPower = gpu ? getRequiredGpuPcieConnectors(gpu) > 0 : false;
  const fansSpinning =
    state.powerState === 'on' && state.postResult.fansSpinning;
  const cpuFanSpinning =
    fansSpinning && Boolean(cooler) && state.cables.cpuFanConnected;
  const gpuFansSpinning =
    fansSpinning &&
    Boolean(gpu) &&
    state.gpuSeated &&
    (!gpuNeedsPower || state.cables.gpuPowerConnected);

  return {
    motherboardName: mb?.name ?? null,
    motherboardSocket: mb?.socket ?? null,
    motherboardMemoryType: mb?.memoryType ?? null,
    cpuName: cpu?.name ?? null,
    coolerName: cooler?.name ?? null,
    ramCount: state.ramSticks.length,
    ramTotalGb,
    ramSlotCount: mb?.memorySlots ?? 0,
    occupiedRamSlots,
    gpuName: gpu?.name ?? null,
    gpuVramGb: gpu?.vramGb ?? null,
    drives,
    psuName: psu?.name ?? null,
    psuWattage: psu?.wattage ?? null,
    hasStandbyPower: state.postResult.hasStandbyPower,
    cpuFanSpinning,
    gpuFansSpinning,
  };
}
