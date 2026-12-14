import type { GpuSpec, MotherboardSpec, VideoPort } from '../types/hardware';
import type { InspectableCaseZoneId } from './case3d';
import { MONITOR_PORT_DESCRIPTORS } from './monitor3d';

export type HardwareLabelArea =
  | 'motherboard'
  | 'rear_io'
  | 'gpu'
  | 'storage'
  | 'psu'
  | 'monitor';

export interface PortLabelEntry {
  id: string;
  area: HardwareLabelArea;
  zone: InspectableCaseZoneId | 'monitor_rear' | 'monitor_front';
  label: string;
  sublabel?: string;
  silkscreen: string;
  pinout?: readonly string[];
  testId?: string;
  interactive: boolean;
}

export const VIDEO_PORT_SHORT_LABELS: Record<VideoPort, string> = {
  VGA: 'VGA',
  HDMI: 'HDMI',
  DisplayPort: 'DP',
  'DVI-D': 'DVI-D',
};

export const MOTHERBOARD_PORT_LABELS = {
  atx24Pin: {
    id: 'mb-atx-pwr1',
    area: 'motherboard',
    zone: 'power_panel',
    label: 'ATX_PWR1 24-pin',
    silkscreen: 'ATX_PWR1 24-pin',
    testId: 'svg-atx-24pin-plug',
    interactive: true,
  },
  cpuPwr8Pin: {
    id: 'mb-cpu-pwr1',
    area: 'motherboard',
    zone: 'power_panel',
    label: 'CPU_PWR1 8-pin',
    sublabel: '4+4 EPS',
    silkscreen: 'CPU_PWR1 8-pin',
    testId: 'svg-eps-cpu-plug',
    interactive: true,
  },
  cpuFan4Pin: {
    id: 'mb-cpu-fan',
    area: 'motherboard',
    zone: 'cpu_ram',
    label: 'CPU_FAN 4-pin',
    silkscreen: 'CPU_FAN 4-pin',
    testId: 'svg-cpu-fan-plug',
    interactive: true,
  },
  jfp1: {
    id: 'mb-jfp1',
    area: 'motherboard',
    zone: 'power_panel',
    label: 'JFP1 / F_PANEL',
    sublabel: 'PWR_SW · RESET_SW · PWR_LED · HDD_LED',
    silkscreen: 'JFP1 / F_PANEL',
    pinout: ['PWR_SW', 'RESET_SW', 'PWR_LED', 'HDD_LED'] as const,
    testId: 'svg-fpanel-pwr-plug',
    interactive: true,
  },
  dimm: {
    id: 'mb-dimm',
    area: 'motherboard',
    zone: 'cpu_ram',
    label: 'Слоты DIMM',
    silkscreen: 'DIMM',
    pinout: ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'] as const,
    testId: 'case-tag-dimm',
    interactive: false,
  },
  pcieX16: {
    id: 'mb-pcie-x16',
    area: 'motherboard',
    zone: 'gpu_pcie',
    label: 'Слот PCIe x16',
    silkscreen: 'PCIe x16',
    testId: 'case-tag-pcie-x16',
    interactive: false,
  },
  m2: {
    id: 'mb-m2',
    area: 'motherboard',
    zone: 'storage',
    label: 'Слот M.2',
    silkscreen: 'M.2',
    testId: 'case-tag-m2',
    interactive: false,
  },
  sata: {
    id: 'mb-sata',
    area: 'motherboard',
    zone: 'storage',
    label: 'Порты SATA',
    silkscreen: 'SATA',
    pinout: ['SATA1', 'SATA2', 'SATA3', 'SATA4'] as const,
    testId: 'case-tag-sata',
    interactive: false,
  },
} as const satisfies Record<string, PortLabelEntry>;

export const REAR_IO_PORT_LABELS = {
  videoHeader: {
    id: 'rear-io-video',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'Rear I/O',
    silkscreen: 'REAR I/O',
    pinout: ['VGA', 'HDMI', 'DP'] as const,
    testId: 'case-tag-rear-io',
    interactive: false,
  },
  usbSummary: {
    id: 'rear-io-usb',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'USB: Клав. · Мышь · Флешка',
    silkscreen: 'USB',
    pinout: ['USB Клав.', 'USB Мышь', 'USB Флешка'] as const,
    testId: 'case-tag-rear-usb',
    interactive: false,
  },
  usbKeyboard: {
    id: 'rear-usb-kbd',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'USB Клав.',
    silkscreen: 'USB Клав.',
    testId: 'svg-usb-keyboard',
    interactive: true,
  },
  usbMouse: {
    id: 'rear-usb-mouse',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'USB Мышь',
    silkscreen: 'USB Мышь',
    testId: 'svg-usb-mouse',
    interactive: true,
  },
  usbFlash: {
    id: 'rear-usb-boot',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'USB Флешка',
    silkscreen: 'USB Флешка',
    testId: 'svg-bootable-usb',
    interactive: true,
  },
  vga: {
    id: 'rear-io-vga',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'VGA',
    sublabel: 'D-Sub 15-pin',
    silkscreen: 'VGA',
    interactive: true,
  },
  hdmi: {
    id: 'rear-io-hdmi',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'HDMI',
    sublabel: 'HDMI Digital',
    silkscreen: 'HDMI',
    interactive: true,
  },
  displayPort: {
    id: 'rear-io-dp',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'DP',
    sublabel: 'DisplayPort',
    silkscreen: 'DP',
    interactive: true,
  },
  lanRj45: {
    id: 'rear-io-lan',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'LAN RJ-45',
    sublabel: 'Ethernet 1GbE',
    silkscreen: 'LAN RJ-45',
    interactive: false,
  },
  audio35mm: {
    id: 'rear-io-audio',
    area: 'rear_io',
    zone: 'psu_io',
    label: 'Audio 3.5mm',
    sublabel: 'Line-Out / Mic / Line-In',
    silkscreen: 'Audio 3.5mm',
    interactive: false,
  },
} as const satisfies Record<string, PortLabelEntry>;

export const REAR_IO_INDIVIDUAL_PORT_LABELS: readonly PortLabelEntry[] = [
  REAR_IO_PORT_LABELS.vga,
  REAR_IO_PORT_LABELS.hdmi,
  REAR_IO_PORT_LABELS.displayPort,
  REAR_IO_PORT_LABELS.usbKeyboard,
  REAR_IO_PORT_LABELS.usbMouse,
  REAR_IO_PORT_LABELS.usbFlash,
  REAR_IO_PORT_LABELS.lanRj45,
  REAR_IO_PORT_LABELS.audio35mm,
];

export const GPU_PORT_LABELS = {
  pcie6Plus2: {
    id: 'gpu-pcie-power',
    area: 'gpu',
    zone: 'gpu_pcie',
    label: 'PCIe 6+2 pin',
    sublabel: 'Доп. питание GPU',
    silkscreen: 'PCIe 6+2 pin',
    testId: 'svg-gpu-power-plug',
    interactive: true,
  },
  pcieX16Seat: {
    id: 'gpu-pcie-seat',
    area: 'gpu',
    zone: 'gpu_pcie',
    label: 'PCIe x16 · Видеокарта',
    silkscreen: 'PCIe x16',
    testId: 'svg-gpu-seat',
    interactive: true,
  },
  videoOutputs: {
    id: 'gpu-video-outputs',
    area: 'gpu',
    zone: 'psu_io',
    label: 'Видеовыходы GPU',
    silkscreen: 'GPU PCIe',
    pinout: ['VGA', 'HDMI', 'DP', 'DVI-D'] as const,
    testId: 'case-tag-gpu-outputs',
    interactive: false,
  },
} as const satisfies Record<string, PortLabelEntry>;

export const STORAGE_PORT_LABELS = {
  sataData: {
    id: 'storage-sata-data',
    area: 'storage',
    zone: 'storage',
    label: '7-pin SATA Data',
    silkscreen: '7-pin SATA Data',
    interactive: true,
  },
  sataPower: {
    id: 'storage-sata-power',
    area: 'storage',
    zone: 'storage',
    label: '15-pin SATA Power',
    silkscreen: '15-pin SATA Power',
    interactive: true,
  },
} as const satisfies Record<string, PortLabelEntry>;

export const PSU_PORT_LABELS = {
  iecC14: {
    id: 'psu-iec-c14',
    area: 'psu',
    zone: 'psu_io',
    label: '220V IEC C14',
    silkscreen: '220V IEC C14',
    testId: 'svg-ac-cord',
    interactive: true,
  },
  rockerSwitch: {
    id: 'psu-rocker',
    area: 'psu',
    zone: 'psu_io',
    label: 'Тумблер БП (I / O)',
    silkscreen: 'I / O',
    pinout: ['I', 'O'] as const,
    testId: 'svg-psu-switch',
    interactive: true,
  },
} as const satisfies Record<string, PortLabelEntry>;

export const MONITOR_PORT_LABELS = {
  vga: {
    id: 'mon-vga',
    area: 'monitor',
    zone: 'monitor_rear',
    label: 'VGA',
    sublabel: 'D-Sub 15-pin',
    silkscreen: 'VGA',
    testId: 'monitor-3d-pin-VGA',
    interactive: true,
  },
  hdmi: {
    id: 'mon-hdmi',
    area: 'monitor',
    zone: 'monitor_rear',
    label: 'HDMI',
    sublabel: 'HDMI Digital',
    silkscreen: 'HDMI',
    testId: 'monitor-3d-pin-HDMI',
    interactive: true,
  },
  displayPort: {
    id: 'mon-dp',
    area: 'monitor',
    zone: 'monitor_rear',
    label: 'DisplayPort',
    sublabel: 'DP',
    silkscreen: 'DisplayPort',
    testId: 'monitor-3d-pin-DisplayPort',
    interactive: true,
  },
  iecC14: {
    id: 'mon-iec-c14',
    area: 'monitor',
    zone: 'monitor_rear',
    label: '220V IEC C14',
    sublabel: 'AC 220V',
    silkscreen: '220V IEC C14',
    testId: 'monitor-3d-tag-iec-c14',
    interactive: false,
  },
  rearPowerSwitch: {
    id: 'mon-rear-power',
    area: 'monitor',
    zone: 'monitor_rear',
    label: 'Выключатель питания (I / O)',
    sublabel: 'I / O',
    silkscreen: 'I / O',
    testId: 'monitor-3d-pin-power',
    interactive: true,
  },
  frontPowerButton: {
    id: 'mon-front-power',
    area: 'monitor',
    zone: 'monitor_front',
    label: 'Кнопка питания (⏻)',
    silkscreen: '⏻',
    testId: 'monitor-bezel-power-btn',
    interactive: true,
  },
} as const satisfies Record<string, PortLabelEntry>;

export const R2_PORT_LABEL_INVENTORY: readonly PortLabelEntry[] = [
  ...Object.values(MOTHERBOARD_PORT_LABELS),
  ...Object.values(REAR_IO_PORT_LABELS),
  ...Object.values(GPU_PORT_LABELS),
  ...Object.values(STORAGE_PORT_LABELS),
  ...Object.values(PSU_PORT_LABELS),
  ...Object.values(MONITOR_PORT_LABELS),
];

export function formatVideoPortLabel(
  port: VideoPort,
  compact = true,
): string {
  if (!compact) {
    return port;
  }
  return VIDEO_PORT_SHORT_LABELS[port] ?? port;
}

export function getDimmSlotNames(slotCount: number): string[] {
  return slotCount === 2
    ? ['DIMM_A1', 'DIMM_B1']
    : ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'];
}

export function getSataPortNames(sataCount = 4): string[] {
  const count = Number.isFinite(sataCount)
    ? Math.max(1, Math.min(8, Math.floor(sataCount)))
    : 4;
  return Array.from({ length: count }, (_, idx) => `SATA${idx + 1}`);
}

export function getGpuVideoOutputLabels(
  gpu: Pick<GpuSpec, 'videoOutputs'> | null | undefined,
  options: { compact?: boolean } = {},
): string[] {
  if (!gpu || gpu.videoOutputs.length === 0) {
    return [];
  }
  const compact = options.compact ?? true;
  return gpu.videoOutputs.map((port) => formatVideoPortLabel(port, compact));
}

export function getGpuVideoOutputsSummary(
  gpu: Pick<GpuSpec, 'videoOutputs'> | null | undefined,
): string {
  const labels = getGpuVideoOutputLabels(gpu, { compact: true });
  return labels.length > 0
    ? `${GPU_PORT_LABELS.videoOutputs.label}: ${labels.join(' · ')}`
    : `${GPU_PORT_LABELS.videoOutputs.label}: нет`;
}

export interface RearIoPortSummary {
  videoLabels: string[];
  videoText: string;
  usbLabels: readonly string[];
  usbText: string;
  summaryText: string;
}

export function getRearIoPortSummary(
  mb: Pick<MotherboardSpec, 'onboardVideoOutputs' | 'rearUsbPorts'> | null | undefined,
): RearIoPortSummary {
  const videoLabels = (mb?.onboardVideoOutputs ?? []).map((port) =>
    formatVideoPortLabel(port, true),
  );
  const videoText =
    videoLabels.length > 0
      ? `Rear I/O: ${videoLabels.join(' · ')}`
      : 'Rear I/O: нет видео';
  const usbLabels = REAR_IO_PORT_LABELS.usbSummary.pinout;
  const usbText = REAR_IO_PORT_LABELS.usbSummary.label;
  return {
    videoLabels,
    videoText,
    usbLabels,
    usbText,
    summaryText: `${videoText} · ${usbText}`,
  };
}

export interface StorageDrivePinLabels {
  dataLabel: string;
  dataSublabel: string;
  dataAriaLabel: string;
  powerLabel: string;
  powerSublabel: string;
  powerAriaLabel: string;
}

export function getStorageDrivePinLabels(
  slotLabel: string,
): StorageDrivePinLabels {
  return {
    dataLabel: `${slotLabel} · Data`,
    dataSublabel: STORAGE_PORT_LABELS.sataData.label,
    dataAriaLabel: `Кабель ${STORAGE_PORT_LABELS.sataData.label} для ${slotLabel} — нажмите для подключения или снятия`,
    powerLabel: `${slotLabel} · Power`,
    powerSublabel: STORAGE_PORT_LABELS.sataPower.label,
    powerAriaLabel: `Кабель ${STORAGE_PORT_LABELS.sataPower.label} для ${slotLabel} — нажмите для подключения или снятия`,
  };
}

export function getJfp1PinoutLegend(): {
  title: string;
  pins: readonly string[];
  summary: string;
} {
  return {
    title: MOTHERBOARD_PORT_LABELS.jfp1.label,
    pins: MOTHERBOARD_PORT_LABELS.jfp1.pinout,
    summary: MOTHERBOARD_PORT_LABELS.jfp1.sublabel,
  };
}

export function getRearIoIndividualPortLabels(): readonly PortLabelEntry[] {
  return REAR_IO_INDIVIDUAL_PORT_LABELS;
}

export function getMonitorRearLabels(): typeof MONITOR_PORT_DESCRIPTORS {
  return MONITOR_PORT_DESCRIPTORS;
}
