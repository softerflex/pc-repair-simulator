import { describe, expect, it } from 'vitest';
import {
  BOOTABLE_USB,
  COOLERS,
  CPUS,
  DEFAULT_RIG_STATE,
  GPUS,
  KEYBOARD,
  MONITOR,
  MOTHERBOARDS,
  MOUSE,
  PERIPHERALS,
  PSUS,
  RAM_MODULES,
  STORAGE_DRIVES,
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
} from '../../src/data';
import {
  checkCoolerCompatibility,
  checkCpuMotherboardCompatibility,
  checkPsuMotherboardCompatibility,
  checkRamMotherboardCompatibility,
  validateRigCompatibility,
} from '../../src/engine/compatibility';
import {
  evaluateBootTarget,
  evaluatePost,
  getRequiredGpuPcieConnectors,
} from '../../src/engine';
import type { MemoryType, SocketType, VideoPort } from '../../src/types/hardware';

const VALID_SOCKETS: SocketType[] = [
  'LGA1155',
  'LGA1150',
  'LGA1151-v1',
  'LGA1151-v2',
  'LGA1200',
  'LGA1700',
  'AM3+',
  'AM4',
  'AM5',
];

const VALID_MEMORY_TYPES: MemoryType[] = ['DDR3', 'DDR4', 'DDR5'];
const VALID_VIDEO_PORTS: VideoPort[] = ['HDMI', 'DisplayPort'];

describe('Hardware Catalog Integrity (M1)', () => {
  describe('CPUs', () => {
    it('contains at least 20 real CPU models with unique IDs and names', () => {
      expect(CPUS.length).toBeGreaterThanOrEqual(20);
      expect(new Set(CPUS.map((c) => c.id)).size).toBe(CPUS.length);
      expect(new Set(CPUS.map((c) => c.name)).size).toBe(CPUS.length);
    });

    it('has valid sockets, clock speeds, TDP, and memory specs on every CPU', () => {
      for (const cpu of CPUS) {
        expect(VALID_SOCKETS).toContain(cpu.socket);
        expect(cpu.cores).toBeGreaterThanOrEqual(2);
        expect(cpu.threads).toBeGreaterThanOrEqual(cpu.cores);
        expect(cpu.baseClockGhz).toBeGreaterThan(1);
        expect(cpu.boostClockGhz).toBeGreaterThanOrEqual(cpu.baseClockGhz);
        expect(cpu.tdpWatts).toBeGreaterThanOrEqual(35);
        expect(cpu.supportedMemory.length).toBeGreaterThan(0);
        for (const mem of cpu.supportedMemory) {
          expect(VALID_MEMORY_TYPES).toContain(mem);
        }
        expect(cpu.maxMemorySpeedMt).toBeGreaterThanOrEqual(1333);
      }
    });

    it('models iGPU availability accurately (null for F-series/non-G/FX vs string for iGPU models)', () => {
      const noIgpuIds = [
        'cpu-i5-9400f',
        'cpu-i3-10100f',
        'cpu-i5-11400f',
        'cpu-i3-12100f',
        'cpu-i5-12400f',
        'cpu-fx-6300',
        'cpu-fx-8350',
        'cpu-r5-3600',
        'cpu-r5-5500',
        'cpu-r5-5600x',
        'cpu-r7-5700x',
        'cpu-r7-5800x3d',
        'cpu-r5-7500f',
      ];
      for (const id of noIgpuIds) {
        expect(getCpuById(id)?.integratedGraphics).toBeNull();
      }

      const igpuIds = [
        'cpu-i5-2500k',
        'cpu-i5-6500',
        'cpu-i5-10400',
        'cpu-i5-13400',
        'cpu-r5-5600g',
        'cpu-r5-7600',
        'cpu-r7-7800x3d',
      ];
      for (const id of igpuIds) {
        const igpu = getCpuById(id)?.integratedGraphics;
        expect(typeof igpu).toBe('string');
        expect(igpu!.length).toBeGreaterThan(3);
      }
    });
  });

  describe('GPUs', () => {
    it('contains at least 20 real GPU models with unique IDs and names', () => {
      expect(GPUS.length).toBeGreaterThanOrEqual(20);
      expect(new Set(GPUS.map((g) => g.id)).size).toBe(GPUS.length);
      expect(new Set(GPUS.map((g) => g.name)).size).toBe(GPUS.length);
    });

    it('accurately models bus-powered vs external PCIe power connectors and video outputs', () => {
      const busPoweredIds = [
        'gpu-gt-710',
        'gpu-gt-1030',
        'gpu-gtx-750ti',
        'gpu-gtx-1050ti',
        'gpu-gtx-1650',
        'gpu-rx-6400',
        'gpu-rtx-3050-6g',
      ];
      for (const id of busPoweredIds) {
        const gpu = getGpuById(id);
        expect(gpu).toBeDefined();
        expect(gpu!.tdpWatts).toBeLessThanOrEqual(75);
        expect(gpu!.powerConnectors).toEqual({ pcie8Pin: 0, pcie6Pin: 0 });
      }

      expect(getGpuById('gpu-gtx-1060-6g')?.powerConnectors).toEqual({
        pcie8Pin: 0,
        pcie6Pin: 1,
      });
      expect(getGpuById('gpu-rtx-3060')?.powerConnectors).toEqual({
        pcie8Pin: 1,
        pcie6Pin: 0,
      });
      expect(getGpuById('gpu-rx-6700xt')?.powerConnectors).toEqual({
        pcie8Pin: 1,
        pcie6Pin: 1,
      });
      expect(getGpuById('gpu-rtx-3070')?.powerConnectors).toEqual({
        pcie8Pin: 2,
        pcie6Pin: 0,
      });

      for (const gpu of GPUS) {
        expect(gpu.vramGb).toBeGreaterThanOrEqual(2);
        expect(gpu.tdpWatts).toBeGreaterThan(0);
        expect(gpu.recommendedPsuWatts).toBeGreaterThanOrEqual(300);
        expect(gpu.powerConnectors.pcie8Pin).toBeGreaterThanOrEqual(0);
        expect(gpu.powerConnectors.pcie6Pin).toBeGreaterThanOrEqual(0);
        expect(gpu.videoOutputs).toEqual(['HDMI', 'DisplayPort']);
        for (const port of gpu.videoOutputs) {
          expect(VALID_VIDEO_PORTS).toContain(port);
        }
      }
    });
  });

  describe('Motherboards', () => {
    it('contains at least 20 real Motherboard models with unique IDs and names', () => {
      expect(MOTHERBOARDS.length).toBeGreaterThanOrEqual(20);
      expect(new Set(MOTHERBOARDS.map((m) => m.id)).size).toBe(MOTHERBOARDS.length);
      expect(new Set(MOTHERBOARDS.map((m) => m.name)).size).toBe(MOTHERBOARDS.length);
    });

    it('has valid sockets, chipsets, DDR generations, slot counts, and real-world chipset quirks', () => {
      for (const mb of MOTHERBOARDS) {
        expect(VALID_SOCKETS).toContain(mb.socket);
        expect(VALID_MEMORY_TYPES).toContain(mb.memoryType);
        expect([2, 4]).toContain(mb.memorySlots);
        expect(mb.maxMemoryGb).toBeGreaterThanOrEqual(16);
        expect(mb.pcieX16Slots).toBeGreaterThanOrEqual(1);
        expect(mb.m2Slots).toBeGreaterThanOrEqual(0);
        expect(mb.sataPorts).toBeGreaterThanOrEqual(4);
        expect([1, 2]).toContain(mb.epsConnectors);
        expect(mb.supportedCpuGenerations.length).toBeGreaterThan(0);
        for (const port of mb.onboardVideoOutputs) {
          expect(VALID_VIDEO_PORTS).toContain(port);
        }
      }

      expect(getMotherboardById('mb-asrock-h410m-hvs')?.supportedCpuGenerations).toEqual([
        'intel-10th',
      ]);
      expect(getMotherboardById('mb-gb-b460m-ds3h')?.supportedCpuGenerations).toEqual([
        'intel-10th',
      ]);
      expect(getMotherboardById('mb-msi-b560m-bazooka')?.supportedCpuGenerations).toEqual([
        'intel-10th',
        'intel-11th',
      ]);

      const am3Boards = MOTHERBOARDS.filter((m) => m.socket === 'AM3+');
      expect(am3Boards.length).toBeGreaterThanOrEqual(2);
      for (const am3 of am3Boards) {
        expect(am3.onboardVideoOutputs).toEqual([]);
      }
      for (const mb of MOTHERBOARDS.filter((m) => m.socket !== 'AM3+')) {
        expect(mb.onboardVideoOutputs).toEqual(['HDMI', 'DisplayPort']);
      }
    });
  });

  describe('RAM, Storage, PSUs, Coolers & Peripherals', () => {
    it('covers DDR3 (240-pin), DDR4 (288-pin), and DDR5 (288-pin) with accurate notch keys', () => {
      expect(RAM_MODULES.length).toBeGreaterThanOrEqual(9);
      expect(new Set(RAM_MODULES.map((r) => r.id)).size).toBe(RAM_MODULES.length);

      for (const ram of RAM_MODULES) {
        if (ram.memoryType === 'DDR3') {
          expect(ram.pinCount).toBe(240);
          expect(ram.notchKey).toBe('DDR3-KEY');
        } else if (ram.memoryType === 'DDR4') {
          expect(ram.pinCount).toBe(288);
          expect(ram.notchKey).toBe('DDR4-KEY');
        } else {
          expect(ram.pinCount).toBe(288);
          expect(ram.notchKey).toBe('DDR5-KEY');
        }
      }

      expect(RAM_MODULES.some((r) => r.memoryType === 'DDR3')).toBe(true);
      expect(RAM_MODULES.some((r) => r.memoryType === 'DDR4')).toBe(true);
      expect(RAM_MODULES.some((r) => r.memoryType === 'DDR5')).toBe(true);
    });

    it('covers M2_NVME, SATA_25_SSD, and SATA_35_HDD drives', () => {
      expect(STORAGE_DRIVES.length).toBeGreaterThanOrEqual(12);
      expect(new Set(STORAGE_DRIVES.map((s) => s.id)).size).toBe(STORAGE_DRIVES.length);

      expect(STORAGE_DRIVES.filter((s) => s.interface === 'M2_NVME').length).toBeGreaterThanOrEqual(4);
      expect(STORAGE_DRIVES.filter((s) => s.interface === 'SATA_25_SSD').length).toBeGreaterThanOrEqual(4);
      expect(STORAGE_DRIVES.filter((s) => s.interface === 'SATA_35_HDD').length).toBeGreaterThanOrEqual(4);
      for (const drive of STORAGE_DRIVES) {
        expect(drive.capacityGb).toBeGreaterThanOrEqual(120);
        expect(drive.readMbps).toBeGreaterThan(100);
      }
    });

    it('covers PSUs and CPU Coolers with valid connector, coolerStyle, and TDP specs', () => {
      expect(PSUS.length).toBeGreaterThanOrEqual(6);
      expect(new Set(PSUS.map((p) => p.id)).size).toBe(PSUS.length);
      for (const psu of PSUS) {
        expect(psu.wattage).toBeGreaterThanOrEqual(400);
        expect(psu.atx24Pin).toBe(1);
        expect([1, 2]).toContain(psu.eps8PinCount);
        expect(psu.pcie6Plus2Count).toBeGreaterThanOrEqual(0);
        expect(psu.sataPowerCount).toBeGreaterThanOrEqual(3);
      }

      expect(COOLERS.length).toBeGreaterThanOrEqual(12);
      expect(new Set(COOLERS.map((c) => c.id)).size).toBe(COOLERS.length);
      const seenStyles = new Set<string>();
      for (const cooler of COOLERS) {
        expect(cooler.supportedSockets.length).toBeGreaterThan(0);
        expect(cooler.maxTdpWatts).toBeGreaterThanOrEqual(65);
        expect(cooler.fanConnector).toBe('4-pin PWM');
        expect(['box_low_profile', 'tower_single', 'tower_dual', 'aio_liquid']).toContain(
          cooler.coolerStyle,
        );
        seenStyles.add(cooler.coolerStyle);
      }
      expect(seenStyles).toEqual(
        new Set(['box_low_profile', 'tower_single', 'tower_dual', 'aio_liquid']),
      );
    });

    it('defines generalized USB Keyboard, Mouse, Monitor (HDMI/DisplayPort), and Bootable USB', () => {
      expect(KEYBOARD.type).toBe('keyboard');
      expect(MOUSE.type).toBe('mouse');
      expect(BOOTABLE_USB.type).toBe('bootable_usb');
      expect(MONITOR.type).toBe('monitor');
      expect(MONITOR.inputs).toEqual(['HDMI', 'DisplayPort']);
      expect(PERIPHERALS.KEYBOARD).toBe(KEYBOARD);
      expect(PERIPHERALS.MOUSE).toBe(MOUSE);
      expect(PERIPHERALS.MONITOR).toBe(MONITOR);
      expect(PERIPHERALS.BOOTABLE_USB).toBe(BOOTABLE_USB);
    });
  });

  describe('Presets & Cross-Catalog Compatibility', () => {
    it('provides valid working and empty rig presets', () => {
      const working = createWorkingRigState();
      expect(working.mode).toBe('free');
      expect(working.powerState).toBe('off');
      expect(working.motherboardId).toBeTruthy();
      expect(working.cpuId).toBeTruthy();
      expect(working.coolerId).toBeTruthy();
      expect(working.gpuId).toBeTruthy();
      expect(working.psuId).toBeTruthy();
      expect(working.ramSticks.length).toBeGreaterThan(0);
      expect(working.drives.some((d) => d.hasOs)).toBe(true);
      expect(working.cables.acCordConnected).toBe(true);
      expect(working.cables.psuSwitchOn).toBe(true);
      expect(working.cables.ethernetConnected).toBe(true);
      expect(working.cmosBatteryInstalled).toBe(true);
      expect(working.cpuSeated).toBe(true);
      expect(working.thermalPasteApplied).toBe(true);
      expect(working.coolerMounted).toBe(true);
      expect(working.drives).toHaveLength(2);
      expect(getStorageById(working.drives[0]!.storageId)?.interface).toBe('SATA_25_SSD');
      expect(getStorageById(working.drives[1]!.storageId)?.interface).toBe('SATA_35_HDD');
      expect(working.monitor.powerOn).toBe(true);
      expect(validateRigCompatibility(working).valid).toBe(true);
      expect(DEFAULT_RIG_STATE).toEqual(working);

      const empty = createEmptyRigState();
      expect(empty.motherboardId).toBeNull();
      expect(empty.cpuId).toBeNull();
      expect(empty.coolerId).toBeNull();
      expect(empty.gpuId).toBeNull();
      expect(empty.psuId).toBeNull();
      expect(empty.ramSticks).toEqual([]);
      expect(empty.drives).toEqual([]);
      expect(empty.bootOrder).toEqual([]);
    });

    it('ensures every CPU has at least one compatible motherboard and cooler', () => {
      for (const cpu of CPUS) {
        const compatibleBoards = MOTHERBOARDS.filter(
          (mb) => checkCpuMotherboardCompatibility(cpu, mb).compatible,
        );
        expect(compatibleBoards.length).toBeGreaterThan(0);

        const compatibleCoolers = COOLERS.filter((cooler) =>
          compatibleBoards.some(
            (mb) => checkCoolerCompatibility(cooler, mb, cpu).compatible,
          ),
        );
        expect(compatibleCoolers.length).toBeGreaterThan(0);
      }
    });

    it('ensures every motherboard has compatible RAM, CPU, cooler, and PSU', () => {
      for (const mb of MOTHERBOARDS) {
        const compatibleRam = RAM_MODULES.filter(
          (ram) => checkRamMotherboardCompatibility(ram, mb).compatible,
        );
        expect(compatibleRam.length).toBeGreaterThan(0);

        const compatibleCpus = CPUS.filter(
          (cpu) => checkCpuMotherboardCompatibility(cpu, mb).compatible,
        );
        expect(compatibleCpus.length).toBeGreaterThan(0);

        const compatibleCoolers = COOLERS.filter(
          (cooler) => checkCoolerCompatibility(cooler, mb).compatible,
        );
        expect(compatibleCoolers.length).toBeGreaterThan(0);

        const compatiblePsus = PSUS.filter(
          (psu) => checkPsuMotherboardCompatibility(psu, mb).compatible,
        );
        expect(compatiblePsus.length).toBeGreaterThan(0);
      }
    });

    it('generates diverse valid working builds across all 9 sockets and DDR3/DDR4/DDR5 with clean POST and OS boot', () => {
      let seed = 1337;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      const seenSockets = new Set<string>();
      const seenMemoryTypes = new Set<string>();
      const seenMotherboards = new Set<string>();
      const seenCpus = new Set<string>();

      for (let i = 0; i < 120; i += 1) {
        const rig = createRandomWorkingRigState({ rng });
        const summary = validateRigCompatibility(rig);
        expect(summary.valid).toBe(true);
        expect(summary.warnings).toEqual([]);

        const post = evaluatePost(rig);
        expect(post.ok).toBe(true);
        expect(post.videoSignal.hasSignal).toBe(true);
        expect(evaluateBootTarget(rig).screenPhase).toBe('os_desktop');

        const mb = getMotherboardById(rig.motherboardId)!;
        const cpu = getCpuById(rig.cpuId)!;
        const cooler = getCoolerById(rig.coolerId)!;
        expect(cooler.maxTdpWatts).toBeGreaterThanOrEqual(cpu.tdpWatts);

        seenSockets.add(mb.socket);
        seenMemoryTypes.add(mb.memoryType);
        seenMotherboards.add(mb.id);
        seenCpus.add(cpu.id);
      }

      expect(seenSockets.size).toBe(9);
      expect(seenMemoryTypes).toEqual(new Set(['DDR3', 'DDR4', 'DDR5']));
      expect(seenMotherboards.size).toBeGreaterThanOrEqual(15);
      expect(seenCpus.size).toBeGreaterThanOrEqual(15);

      // Verify strict per-fault precondition options
      const dgpuExt = createRandomWorkingRigState({
        rng,
        requireDiscreteGpu: true,
        requireGpuExternalPower: true,
      });
      const dgpuSpec = getGpuById(dgpuExt.gpuId)!;
      expect(getRequiredGpuPcieConnectors(dgpuSpec)).toBeGreaterThan(0);

      const moboVid = createRandomWorkingRigState({
        rng,
        requireDiscreteGpu: true,
        requireMoboVideoOutput: true,
      });
      const moboVidMb = getMotherboardById(moboVid.motherboardId)!;
      const moboVidGpu = getGpuById(moboVid.gpuId)!;
      expect(moboVidMb.onboardVideoOutputs).toContain(moboVid.cables.monitorCable.port);
      expect(moboVidGpu.videoOutputs).toContain(moboVid.cables.monitorCable.port);

      const sataOnly = createRandomWorkingRigState({
        rng,
        requireSataPrimaryDrive: true,
      });
      expect(getStorageById(sataOnly.drives[0]!.storageId)?.interface).not.toBe('M2_NVME');
    });

    it('lookup helpers return undefined for unknown or null IDs', () => {
      expect(getCpuById(null)).toBeUndefined();
      expect(getGpuById('missing')).toBeUndefined();
      expect(getMotherboardById(undefined)).toBeUndefined();
      expect(getRamById('missing')).toBeUndefined();
      expect(getStorageById(null)).toBeUndefined();
      expect(getPsuById('missing')).toBeUndefined();
      expect(getCoolerById(undefined)).toBeUndefined();
    });
  });
});
