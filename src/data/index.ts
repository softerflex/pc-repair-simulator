import { COOLERS } from './coolers';
import { CPUS } from './cpus';
import { GPUS } from './gpus';
import { MOTHERBOARDS } from './motherboards';
import {
  BOOTABLE_USB,
  KEYBOARD,
  MONITOR,
  MOUSE,
  PERIPHERALS,
} from './peripherals';
import {
  createDefaultInstalledOsConfig,
  createDefaultOsInstallerState,
  createEmptyRigState,
  createRandomWorkingRigState,
  createWorkingRigState,
  DEFAULT_RIG_STATE,
  type RandomRigOptions,
} from './presets';
import { PSUS } from './psus';
import { RAM_MODULES } from './ram';
import { STORAGE_DRIVES } from './storage';
import type {
  CoolerSpec,
  CpuSpec,
  GpuSpec,
  MotherboardSpec,
  PsuSpec,
  RamSpec,
  StorageSpec,
} from '../types/hardware';

export {
  CPUS,
  GPUS,
  MOTHERBOARDS,
  RAM_MODULES,
  STORAGE_DRIVES,
  PSUS,
  COOLERS,
  KEYBOARD,
  MOUSE,
  MONITOR,
  BOOTABLE_USB,
  PERIPHERALS,
  createDefaultInstalledOsConfig,
  createDefaultOsInstallerState,
  createRandomWorkingRigState,
  createWorkingRigState,
  createEmptyRigState,
  DEFAULT_RIG_STATE,
  type RandomRigOptions,
};

const cpuById = new Map<string, CpuSpec>(CPUS.map((item) => [item.id, item]));
const gpuById = new Map<string, GpuSpec>(GPUS.map((item) => [item.id, item]));
const motherboardById = new Map<string, MotherboardSpec>(
  MOTHERBOARDS.map((item) => [item.id, item]),
);
const ramById = new Map<string, RamSpec>(RAM_MODULES.map((item) => [item.id, item]));
const storageById = new Map<string, StorageSpec>(
  STORAGE_DRIVES.map((item) => [item.id, item]),
);
const psuById = new Map<string, PsuSpec>(PSUS.map((item) => [item.id, item]));
const coolerById = new Map<string, CoolerSpec>(COOLERS.map((item) => [item.id, item]));

export function getCpuById(id: string | null | undefined): CpuSpec | undefined {
  return id ? cpuById.get(id) : undefined;
}

export function getGpuById(id: string | null | undefined): GpuSpec | undefined {
  return id ? gpuById.get(id) : undefined;
}

export function getMotherboardById(
  id: string | null | undefined,
): MotherboardSpec | undefined {
  return id ? motherboardById.get(id) : undefined;
}

export function getRamById(id: string | null | undefined): RamSpec | undefined {
  return id ? ramById.get(id) : undefined;
}

export function getStorageById(id: string | null | undefined): StorageSpec | undefined {
  return id ? storageById.get(id) : undefined;
}

export function getPsuById(id: string | null | undefined): PsuSpec | undefined {
  return id ? psuById.get(id) : undefined;
}

export function getCoolerById(id: string | null | undefined): CoolerSpec | undefined {
  return id ? coolerById.get(id) : undefined;
}
