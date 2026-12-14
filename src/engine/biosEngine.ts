import {
  getCoolerById,
  getCpuById,
  getMotherboardById,
  getRamById,
  getStorageById,
} from '../data';
import type { CoolerStyle, MemoryType } from '../types/hardware';
import type { BiosState, BiosTab, InstalledStorageDrive, RigState } from '../types/rig';
import { getEffectiveRamSpeedMt } from './compatibility';
import { computeCpuTemperatureC, getDetectedDriveIds } from './postEngine';

export interface BiosRamSlotInfo {
  slotIndex: number;
  slotName: string;
  installed: boolean;
  seated: boolean;
  ramName: string | null;
  capacityGb: number | null;
  speedMt: number | null;
  statusRu: string;
}

export interface BiosStoragePortInfo {
  slotLabel: string;
  interfaceType: 'M2' | 'SATA';
  storageInterfaceLabel: 'M.2 NVMe' | '2.5" SATA SSD' | '3.5" SATA HDD' | null;
  driveInstanceId: string | null;
  driveName: string | null;
  capacityGb: number | null;
  detected: boolean;
  sataDataConnected: boolean;
  sataPowerConnected: boolean;
  statusTextRu: string;
  diagnosticNoteRu: string | null;
}

export interface BiosMainData {
  biosVendorLabel: string;
  biosVersion: string;
  systemDateTimeRu: string;
  rtcReset: boolean;
  motherboardName: string;
  chipset: string;
  cpuName: string;
  cpuSocket: string;
  cpuCoresThreads: string;
  memoryType: MemoryType | '—';
  totalSeatedMemoryGb: number;
  effectiveRamSpeedMt: number | null;
  ramSlots: BiosRamSlotInfo[];
  storagePorts: BiosStoragePortInfo[];
}

export interface BiosHwMonitorData {
  cpuTempC: number;
  cpuOverheating: boolean;
  cpuTempWarning: boolean;
  moboTempC: number;
  coolerStyle: CoolerStyle | null;
  coolerName: string | null;
  cpuFanConnected: boolean;
  cpuFanRpm: number;
  cpuFanStatusRu: string;
  voltages: {
    v12: string;
    v5: string;
    v33: string;
    vcore: string;
  };
}

export interface BiosBootTarget {
  id: string;
  label: string;
  kind: 'drive' | 'usb';
  hasOs: boolean;
}

function getDimmSlotNames(slotCount: 2 | 4): string[] {
  if (slotCount === 2) {
    return ['DIMM_A1', 'DIMM_B1'];
  }
  return ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'];
}

export function getBiosMainData(state: RigState): BiosMainData {
  const motherboard = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;

  const slotCount = motherboard?.memorySlots ?? 0;
  const slotNames = motherboard ? getDimmSlotNames(motherboard.memorySlots) : [];
  const ramSlots: BiosRamSlotInfo[] = [];

  let totalSeatedMemoryGb = 0;

  for (let i = 0; i < slotCount; i += 1) {
    const stick = state.ramSticks.find((s) => s.slotIndex === i);
    const spec = stick ? getRamById(stick.ramId) : undefined;
    const slotName = slotNames[i] ?? `DIMM_${i + 1}`;

    if (!stick || !spec) {
      ramSlots.push({
        slotIndex: i,
        slotName,
        installed: false,
        seated: false,
        ramName: null,
        capacityGb: null,
        speedMt: null,
        statusRu: 'Пусто',
      });
      continue;
    }

    if (stick.seated) {
      totalSeatedMemoryGb += spec.capacityGb;
      ramSlots.push({
        slotIndex: i,
        slotName,
        installed: true,
        seated: true,
        ramName: spec.name,
        capacityGb: spec.capacityGb,
        speedMt: spec.speedMt,
        statusRu: `${spec.capacityGb} ГБ (${spec.speedMt} MT/s) — OK`,
      });
    } else {
      ramSlots.push({
        slotIndex: i,
        slotName,
        installed: true,
        seated: false,
        ramName: spec.name,
        capacityGb: spec.capacityGb,
        speedMt: spec.speedMt,
        statusRu: '[Не обнаружен]',
      });
    }
  }

  const effectiveRamSpeedMt = getEffectiveRamSpeedMt(
    cpu,
    motherboard,
    state.ramSticks,
  );

  const storagePorts: BiosStoragePortInfo[] = [];

  if (motherboard) {
    const m2Drives = state.drives.filter((d) => {
      const s = getStorageById(d.storageId);
      return s?.interface === 'M2_NVME';
    });
    const usedM2Ids = new Set<string>();

    for (let i = 1; i <= motherboard.m2Slots; i += 1) {
      const slotLabel = `M2_${i}`;
      let drive: InstalledStorageDrive | undefined = m2Drives.find(
        (d) => d.slotLabel === slotLabel && !usedM2Ids.has(d.instanceId),
      );
      if (!drive) {
        drive = m2Drives.find((d) => !usedM2Ids.has(d.instanceId));
      }

      if (!drive) {
        storagePorts.push({
          slotLabel,
          interfaceType: 'M2',
          storageInterfaceLabel: null,
          driveInstanceId: null,
          driveName: null,
          capacityGb: null,
          detected: false,
          sataDataConnected: false,
          sataPowerConnected: false,
          statusTextRu: '[Не установлен]',
          diagnosticNoteRu: null,
        });
        continue;
      }

      usedM2Ids.add(drive.instanceId);
      const spec = getStorageById(drive.storageId);
      storagePorts.push({
        slotLabel,
        interfaceType: 'M2',
        storageInterfaceLabel: spec ? 'M.2 NVMe' : null,
        driveInstanceId: drive.instanceId,
        driveName: spec?.name ?? null,
        capacityGb: spec?.capacityGb ?? null,
        detected: Boolean(spec),
        sataDataConnected: true,
        sataPowerConnected: true,
        statusTextRu: spec
          ? `${spec.name} (${spec.capacityGb} ГБ · M.2 NVMe)`
          : '[Не обнаружен]',
        diagnosticNoteRu: null,
      });
    }

    const sataDrives = state.drives.filter((d) => {
      const s = getStorageById(d.storageId);
      return s?.interface === 'SATA_25_SSD' || s?.interface === 'SATA_35_HDD';
    });
    const sataPortMap = new Map<number, InstalledStorageDrive>();
    const unmappedSata: InstalledStorageDrive[] = [];

    for (const d of sataDrives) {
      const match = /^SATA(\d+)$/.exec(d.slotLabel);
      const portNum = match ? Number(match[1]) : -1;
      if (portNum >= 1 && portNum <= motherboard.sataPorts && !sataPortMap.has(portNum)) {
        sataPortMap.set(portNum, d);
      } else {
        unmappedSata.push(d);
      }
    }

    let unmappedIdx = 0;
    for (let i = 1; i <= motherboard.sataPorts; i += 1) {
      const slotLabel = `SATA${i}`;
      let drive = sataPortMap.get(i);
      if (!drive && unmappedIdx < unmappedSata.length) {
        drive = unmappedSata[unmappedIdx];
        unmappedIdx += 1;
      }

      if (!drive) {
        storagePorts.push({
          slotLabel,
          interfaceType: 'SATA',
          storageInterfaceLabel: null,
          driveInstanceId: null,
          driveName: null,
          capacityGb: null,
          detected: false,
          sataDataConnected: false,
          sataPowerConnected: false,
          statusTextRu: '[Пусто]',
          diagnosticNoteRu: null,
        });
        continue;
      }

      const spec = getStorageById(drive.storageId);
      const detected = drive.sataDataConnected && drive.sataPowerConnected;
      const ifaceLabel =
        spec?.interface === 'SATA_35_HDD'
          ? '3.5" SATA HDD'
          : spec?.interface === 'SATA_25_SSD'
            ? '2.5" SATA SSD'
            : null;

      // Authentic UEFI BIOS cannot inspect physical SATA power/data cables individually:
      // an unpowered or unlinked drive simply appears as [Не обнаружен].
      storagePorts.push({
        slotLabel,
        interfaceType: 'SATA',
        storageInterfaceLabel: detected ? ifaceLabel : null,
        driveInstanceId: drive.instanceId,
        driveName: spec?.name ?? null,
        capacityGb: spec?.capacityGb ?? null,
        detected,
        sataDataConnected: drive.sataDataConnected,
        sataPowerConnected: drive.sataPowerConnected,
        statusTextRu:
          detected && spec
            ? `${spec.name} (${spec.capacityGb} ГБ${ifaceLabel ? ` · ${ifaceLabel}` : ''})`
            : '[Не обнаружен]',
        diagnosticNoteRu: null,
      });
    }
  }

  const rtcReset = Boolean(motherboard) && !state.cmosBatteryInstalled;

  return {
    biosVendorLabel: motherboard?.biosVendorLabel ?? 'UEFI BIOS Setup Utility',
    biosVersion: 'v2.40 UEFI',
    systemDateTimeRu: rtcReset
      ? '01.01.2000 00:00:00 [Сброс CMOS]'
      : '14.12.2026 12:00:00',
    rtcReset,
    motherboardName: motherboard?.name ?? 'Не установлена',
    chipset: motherboard?.chipset ?? '—',
    cpuName: cpu?.name ?? 'Не установлен',
    cpuSocket: cpu?.socket ?? motherboard?.socket ?? '—',
    cpuCoresThreads: cpu ? `${cpu.cores} ядер / ${cpu.threads} потоков` : '—',
    memoryType: motherboard?.memoryType ?? '—',
    totalSeatedMemoryGb,
    effectiveRamSpeedMt,
    ramSlots,
    storagePorts,
  };
}

export function getBiosHwMonitorData(state: RigState): BiosHwMonitorData {
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;

  const cpuTempC = computeCpuTemperatureC(state);
  const cpuOverheating = cpuTempC >= 90;
  const cpuTempWarning = !cpuOverheating && cpuTempC >= 60;
  const cpuFanConnected = state.cables.cpuFanConnected;
  const cpuFanRpm =
    cooler && cpuFanConnected
      ? cooler.coolerStyle === 'aio_liquid'
        ? 1650
        : 1250
      : 0;

  return {
    cpuTempC,
    cpuOverheating,
    cpuTempWarning,
    moboTempC: 32,
    coolerStyle: cooler?.coolerStyle ?? null,
    coolerName: cooler?.name ?? null,
    cpuFanConnected,
    cpuFanRpm,
    cpuFanStatusRu: cooler && cpuFanConnected ? `${cpuFanRpm} RPM` : '0 RPM [ERROR]',
    voltages: {
      v12: '12.096 V',
      v5: '5.040 V',
      v33: '3.328 V',
      vcore: cpu ? '1.212 V' : '0.000 V',
    },
  };
}

export function getAllDetectedBootableIds(state: RigState): string[] {
  const ids = [...getDetectedDriveIds(state)];
  if (state.cables.bootableUsbConnected) {
    ids.push('bootable_usb');
  }
  return ids;
}

export function normalizeBootOrder(state: RigState, rawOrder: string[]): string[] {
  const validIds = new Set(getAllDetectedBootableIds(state));
  const seen = new Set<string>();
  const result: string[] = [];

  for (const id of rawOrder) {
    if (validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }

  for (const id of validIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }

  return result;
}

export function getBiosBootTargets(
  state: RigState,
  bootOrderOverride?: string[],
): BiosBootTarget[] {
  const order = normalizeBootOrder(
    state,
    bootOrderOverride ?? state.bios.pendingBootOrder,
  );
  const targets: BiosBootTarget[] = [];

  for (const id of order) {
    if (id === 'bootable_usb') {
      targets.push({
        id: 'bootable_usb',
        label: 'UEFI: Загрузочная USB-флешка (Установщик ОС)',
        kind: 'usb',
        hasOs: true,
      });
      continue;
    }

    const drive = state.drives.find((d) => d.instanceId === id);
    if (!drive) continue;
    const spec = getStorageById(drive.storageId);
    if (!spec) continue;
    targets.push({
      id: drive.instanceId,
      label: `${drive.slotLabel}: ${spec.name} (${spec.capacityGb} ГБ)${drive.hasOs ? ' [ОС]' : ' [Чистый]'}`,
      kind: 'drive',
      hasOs: drive.hasOs,
    });
  }

  return targets;
}

export function moveBootOption(
  order: string[],
  index: number,
  direction: 'up' | 'down',
): string[] {
  if (index < 0 || index >= order.length) {
    return order;
  }
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= order.length) {
    return order;
  }
  const next = [...order];
  const current = next[index];
  next[index] = next[targetIndex];
  next[targetIndex] = current;
  return next;
}

export function enterBiosState(
  state: RigState,
  activeTab: BiosTab = 'main',
): BiosState {
  return {
    activeTab,
    pendingBootOrder: normalizeBootOrder(state, state.bootOrder),
  };
}

export function commitBiosBootOrder(state: RigState): string[] {
  const detectedSet = new Set(getAllDetectedBootableIds(state));
  const pendingNormalized = normalizeBootOrder(state, state.bios.pendingBootOrder);
  const undetectablePrevious = state.bootOrder.filter(
    (id) => !detectedSet.has(id) && !pendingNormalized.includes(id),
  );
  return [...pendingNormalized, ...undetectablePrevious];
}

export function discardBiosPendingState(state: RigState): BiosState {
  return {
    activeTab: 'main',
    pendingBootOrder: normalizeBootOrder(state, state.bootOrder),
  };
}
