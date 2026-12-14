export type SocketType =
  | 'LGA1155'
  | 'LGA1150'
  | 'LGA1151-v1'
  | 'LGA1151-v2'
  | 'LGA1200'
  | 'LGA1700'
  | 'AM3+'
  | 'AM4'
  | 'AM5';

export type CpuGenerationTag =
  | 'intel-2nd'
  | 'intel-3rd'
  | 'intel-4th'
  | 'intel-6th'
  | 'intel-7th'
  | 'intel-8th'
  | 'intel-9th'
  | 'intel-10th'
  | 'intel-11th'
  | 'intel-12th'
  | 'intel-13th'
  | 'intel-14th'
  | 'amd-fx'
  | 'amd-zen2'
  | 'amd-zen3'
  | 'amd-zen4';

export type MemoryType = 'DDR3' | 'DDR4' | 'DDR5';

export type FormFactor = 'ATX' | 'mATX' | 'Mini-ITX';

export type VideoPort = 'HDMI' | 'DisplayPort';

export type MonitorInput = 'HDMI' | 'DisplayPort';

export type StorageInterface = 'SATA_25_SSD' | 'SATA_35_HDD' | 'M2_NVME';

export type ZoomZoneId =
  | 'overview'
  | 'cpu_ram'
  | 'power_panel'
  | 'gpu_pcie'
  | 'storage'
  | 'psu_io';

export type HardwareCategory =
  | 'motherboard'
  | 'cpu'
  | 'cooler'
  | 'ram'
  | 'gpu'
  | 'storage'
  | 'psu';

export interface CpuSpec {
  id: string;
  name: string;
  brand: 'Intel' | 'AMD';
  socket: SocketType;
  generation: CpuGenerationTag;
  cores: number;
  threads: number;
  baseClockGhz: number;
  boostClockGhz: number;
  tdpWatts: number;
  supportedMemory: MemoryType[];
  maxMemorySpeedMt: number;
  integratedGraphics: string | null;
}

export interface GpuSpec {
  id: string;
  name: string;
  brand: 'NVIDIA' | 'AMD';
  vramGb: number;
  vramType: string;
  pcieInterface: string;
  tdpWatts: number;
  recommendedPsuWatts: number;
  powerConnectors: {
    pcie8Pin: number;
    pcie6Pin: number;
  };
  videoOutputs: VideoPort[];
}

export interface MotherboardSpec {
  id: string;
  name: string;
  brand: 'ASUS' | 'MSI' | 'Gigabyte' | 'ASRock';
  biosVendorLabel: string;
  socket: SocketType;
  chipset: string;
  supportedCpuGenerations: CpuGenerationTag[];
  formFactor: FormFactor;
  memoryType: MemoryType;
  memorySlots: 2 | 4;
  maxMemoryGb: number;
  maxMemorySpeedMt: number;
  pcieX16Slots: 1 | 2;
  m2Slots: number;
  sataPorts: number;
  epsConnectors: 1 | 2;
  onboardVideoOutputs: VideoPort[];
  rearUsbPorts: number;
}

export interface RamSpec {
  id: string;
  name: string;
  memoryType: MemoryType;
  pinCount: 240 | 288;
  notchKey: 'DDR3-KEY' | 'DDR4-KEY' | 'DDR5-KEY';
  capacityGb: 4 | 8 | 16 | 32;
  speedMt: number;
}

export interface StorageSpec {
  id: string;
  name: string;
  interface: StorageInterface;
  capacityGb: number;
  readMbps: number;
}

export interface PsuSpec {
  id: string;
  name: string;
  wattage: number;
  efficiencyRating: string;
  atx24Pin: 1;
  eps8PinCount: 1 | 2;
  pcie6Plus2Count: number;
  sataPowerCount: number;
}

export type CoolerStyle =
  | 'box_low_profile'
  | 'tower_single'
  | 'tower_dual'
  | 'aio_liquid';

export interface CoolerSpec {
  id: string;
  name: string;
  type: 'Air' | 'AIO';
  coolerStyle: CoolerStyle;
  supportedSockets: SocketType[];
  maxTdpWatts: number;
  fanConnector: '4-pin PWM';
}

export interface PeripheralSpec {
  id: string;
  name: string;
  type: 'keyboard' | 'mouse' | 'bootable_usb';
  interfaceLabel: string;
  descriptionRu: string;
}

export interface MonitorPeripheralSpec {
  id: string;
  name: string;
  type: 'monitor';
  resolution: string;
  diagonalInches: number;
  inputs: MonitorInput[];
  descriptionRu: string;
}
