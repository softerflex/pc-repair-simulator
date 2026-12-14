import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  buildMonitorScene,
  updateMonitorScreenTexture,
} from '../../src/components/monitorBuilder';
import { buildPcCaseScene } from '../../src/components/SystemUnit3D/pcCaseBuilder';
import {
  clearPcTextureCache,
  getOrCreateCachedTexture,
  getPcTextureCacheSize,
} from '../../src/components/SystemUnit3D/textureCache';
import {
  MONITOR_CAMERA_FOV,
  MONITOR_CAMERA_TARGET_Y,
  MONITOR_HEAD_GEOMETRY,
  MONITOR_STAND_GEOMETRY,
  computeMonitorCameraDistance,
} from '../../src/utils/monitor3d';
import {
  CASE_CAMERA_PRESETS,
  DEFAULT_DEOVERLAP_MAX_ITERATIONS,
  deoverlapHotspots,
} from '../../src/utils/scene3dLayout';
import {
  COOLERS,
  CPUS,
  GPUS,
  MOTHERBOARDS,
  PSUS,
  RAM_MODULES,
  STORAGE_DRIVES,
  createEmptyRigState,
  createWorkingRigState,
  getGpuById,
  getMotherboardById,
  getRamById,
  getStorageById,
} from '../../src/data';
import {
  ALL_FAULT_IDS,
  FAULT_CATALOG,
  evaluateBootTarget,
  evaluatePost,
  generateFaultRig,
  getBiosBootTargets,
  getBiosHwMonitorData,
  getBiosMainData,
  getHint,
  getRequiredGpuPcieConnectors,
  isFaultConditionFixed,
  isFaultResolved,
  rigReducer,
  validateRigCompatibility,
  type RigAction,
} from '../../src/engine';
import type { MonitorInput, RigState } from '../../src/types/rig';
import {
  createEmptyProgressMap,
  loadAudioEnabled,
  loadTrainingProgress,
  recordFaultSolved,
  resetTrainingProgress,
  saveAudioEnabled,
  saveTrainingProgress,
} from '../../src/utils/progressStorage';

function assertRigInvariants(s: RigState): void {
  expect(['off', 'on']).toContain(s.powerState);
  if (s.powerState === 'off') {
    expect(s.screenPhase).toBe('off');
  } else {
    expect(s.postResult.fansSpinning).toBe(true);
  }

  const mb = getMotherboardById(s.motherboardId) ?? null;
  if (!mb) {
    expect(s.cpuId).toBeNull();
    expect(s.coolerId).toBeNull();
    expect(s.gpuId).toBeNull();
    expect(s.ramSticks).toEqual([]);
    expect(s.drives).toEqual([]);
  } else {
    const seenSlots = new Set<number>();
    for (const stick of s.ramSticks) {
      expect(Number.isNaN(stick.slotIndex)).toBe(false);
      expect(stick.slotIndex).toBeGreaterThanOrEqual(0);
      expect(stick.slotIndex).toBeLessThan(mb.memorySlots);
      expect(seenSlots.has(stick.slotIndex)).toBe(false);
      seenSlots.add(stick.slotIndex);
      expect(getRamById(stick.ramId)).toBeDefined();
    }
  }

  const seenDriveIds = new Set<string>();
  for (const d of s.drives) {
    expect(seenDriveIds.has(d.instanceId)).toBe(false);
    seenDriveIds.add(d.instanceId);
    expect(getStorageById(d.storageId)).toBeDefined();
  }

  for (const bId of s.bootOrder) {
    if (bId !== 'bootable_usb') {
      expect(seenDriveIds.has(bId)).toBe(true);
    }
  }
  for (const bId of s.bios.pendingBootOrder) {
    if (bId !== 'bootable_usb') {
      expect(seenDriveIds.has(bId)).toBe(true);
    }
  }

  const gpu = getGpuById(s.gpuId) ?? null;
  if (!gpu) {
    expect(s.gpuSeated).toBe(false);
    expect(s.cables.gpuPowerConnected).toBe(false);
    expect(s.cables.monitorCable.target).not.toBe('gpu');
  } else if (getRequiredGpuPcieConnectors(gpu) === 0) {
    expect(s.cables.gpuPowerConnected).toBe(false);
  }

  const mainData = getBiosMainData(s);
  expect(Number.isNaN(mainData.totalSeatedMemoryGb)).toBe(false);
  const hwData = getBiosHwMonitorData(s);
  expect(Number.isNaN(hwData.cpuTempC)).toBe(false);
  expect(Number.isNaN(hwData.cpuFanRpm)).toBe(false);
  getBiosBootTargets(s);
  getHint(s);
  validateRigCompatibility(s);
}

describe('Gate 2 Challenger Cross-Verification & Regression Suite', () => {
  describe('Hardware Spec Cross-Verification', () => {
    it('validates real-world CPU socket/generation/memory/iGPU/clock invariants across all CPUs', () => {
      for (const cpu of CPUS) {
        expect(cpu.boostClockGhz).toBeGreaterThanOrEqual(cpu.baseClockGhz);
        expect(cpu.threads).toBeGreaterThanOrEqual(cpu.cores);

        if (cpu.socket === 'LGA1155' || cpu.socket === 'LGA1150' || cpu.socket === 'AM3+') {
          expect(cpu.supportedMemory).toEqual(['DDR3']);
        }
        if (
          cpu.socket === 'LGA1151-v1' ||
          cpu.socket === 'LGA1151-v2' ||
          cpu.socket === 'LGA1200' ||
          cpu.socket === 'AM4'
        ) {
          expect(cpu.supportedMemory).toEqual(['DDR4']);
        }
        if (cpu.socket === 'LGA1700') {
          expect(cpu.supportedMemory).toEqual(['DDR4', 'DDR5']);
        }
        if (cpu.socket === 'AM5') {
          expect(cpu.supportedMemory).toEqual(['DDR5']);
        }

        if (cpu.brand === 'Intel' && cpu.name.endsWith('F')) {
          expect(cpu.integratedGraphics).toBeNull();
        }
        if (cpu.brand === 'Intel' && !cpu.name.endsWith('F')) {
          expect(cpu.integratedGraphics).not.toBeNull();
        }
      }
    });

    it('validates GPU TDP vs PCIe power connectors and Motherboard DDR/socket invariants', () => {
      for (const gpu of GPUS) {
        const totalConn = gpu.powerConnectors.pcie8Pin + gpu.powerConnectors.pcie6Pin;
        if (gpu.tdpWatts > 75) {
          expect(totalConn).toBeGreaterThanOrEqual(1);
        } else {
          expect(totalConn).toBe(0);
        }
        expect(gpu.videoOutputs).toEqual(['HDMI', 'DisplayPort']);
      }

      for (const mb of MOTHERBOARDS) {
        if (mb.socket === 'LGA1700') {
          expect(['DDR4', 'DDR5']).toContain(mb.memoryType);
        } else if (mb.socket === 'AM5') {
          expect(mb.memoryType).toBe('DDR5');
        } else if (
          mb.socket === 'AM4' ||
          mb.socket === 'LGA1200' ||
          mb.socket === 'LGA1151-v1' ||
          mb.socket === 'LGA1151-v2'
        ) {
          expect(mb.memoryType).toBe('DDR4');
        } else {
          expect(mb.memoryType).toBe('DDR3');
        }
      }
    });

    it('produces distinct symptom signatures for every fault in ALL_FAULT_IDS', () => {
      const signatures = new Set<string>();
      let sigSeed = 987654321;
      const sigRng = () => {
        sigSeed = (sigSeed * 1664525 + 1013904223) >>> 0;
        return sigSeed / 4294967296;
      };
      for (const faultId of ALL_FAULT_IDS) {
        expect(FAULT_CATALOG[faultId]).toBeDefined();
        const rig = generateFaultRig({ faultId, rng: sigRng });
        expect(isFaultConditionFixed(rig)).toBe(false);

        const afterPower = rigReducer(rig, { type: 'POWER_ON' });
        const afterBoot = rigReducer(afterPower, { type: 'CONTINUE_BOOT' });
        expect(isFaultResolved(afterBoot)).toBe(false);
        expect(
          afterBoot.screenPhase !== 'os_desktop' ||
            afterBoot.postResult.osIssues.length > 0,
        ).toBe(true);

        const bootEval = evaluateBootTarget(afterPower);
        const sataWiringSig = afterPower.drives
          .map(
            (d) =>
              `${getStorageById(d.storageId)?.interface ?? ''}:${d.hasOs ? 'OS' : 'DATA'}:${d.sataDataConnected ? 'D1' : 'D0'}${d.sataPowerConnected ? 'P1' : 'P0'}`,
          )
          .join(';');
        const cableAndSeatSig = [
          afterPower.cables.acCordConnected ? 'AC1' : 'AC0',
          afterPower.cables.psuSwitchOn ? 'SW1' : 'SW0',
          afterPower.cables.atx24Pin ? 'ATX1' : 'ATX0',
          afterPower.cables.epsCpuPower ? 'EPS1' : 'EPS0',
          afterPower.gpuId ? 'DGPU1' : 'IGPU',
          afterPower.gpuSeated ? 'GS1' : 'GS0',
          afterPower.cables.gpuPowerConnected ? 'GP1' : 'GP0',
          afterPower.cables.usbKeyboardConnected ? 'KB1' : 'KB0',
          afterPower.cables.usbMouseConnected ? 'MS1' : 'MS0',
          afterPower.cables.ethernetConnected ? 'ETH1' : 'ETH0',
          afterPower.cmosBatteryInstalled ? 'CMOS1' : 'CMOS0',
          afterPower.cpuSeated ? 'CPU1' : 'CPU0',
          afterPower.thermalPasteApplied ? 'TP1' : 'TP0',
          afterPower.coolerMounted ? 'CLR1' : 'CLR0',
          `T${afterPower.postResult.cpuTempC}`,
          afterPower.postResult.osIssues.map((i) => i.code).join('+'),
          `${afterPower.cables.monitorCable.target}:${afterPower.cables.monitorCable.port ?? 'none'}`,
          afterPower.monitor.powerOn ? 'MON1' : 'MON0',
          afterPower.monitor.inputSource,
        ].join(',');
        signatures.add(
          [
            afterPower.powerState,
            afterPower.postResult.hasStandbyPower,
            afterPower.postResult.errorCode ?? '',
            afterPower.postResult.ledStatus.cpu,
            afterPower.postResult.ledStatus.dram,
            afterPower.postResult.ledStatus.vga,
            afterPower.screenPhase,
            afterBoot.screenPhase,
            afterPower.postResult.videoSignal.reasonRu ?? '',
            afterPower.postResult.detectedDriveIds.join(','),
            bootEval.errorMessageRu ?? '',
            afterPower.cables.bootableUsbConnected,
            sataWiringSig,
            cableAndSeatSig,
          ].join('|'),
        );
      }
      expect(signatures.size).toBe(ALL_FAULT_IDS.length);
    });
  });

  describe('Boundary & Fuzz Stress Probes', () => {
    it('survives rapid motherboard swaps, PSU/AC cuts mid-OS-installer, and 2000-step randomized fuzzing', () => {
      let s = createWorkingRigState();
      s = rigReducer(s, { type: 'INSTALL_MOTHERBOARD', motherboardId: 'mb-msi-z790-tomahawk-wifi' });
      s = rigReducer(s, { type: 'INSTALL_CPU', cpuId: 'cpu-i7-14700k' });
      s = rigReducer(s, { type: 'INSTALL_RAM', ramId: 'ram-ddr5-32g-6000', slotIndex: 0 });
      s = rigReducer(s, { type: 'INSTALL_STORAGE', storageId: 'ssd-m2-nv2-250' });
      s = rigReducer(s, { type: 'INSTALL_MOTHERBOARD', motherboardId: 'mb-asus-p8h61-m-lx3' });
      assertRigInvariants(s);
      expect(s.cpuId).toBeNull();
      expect(s.ramSticks).toEqual([]);
      expect(s.drives.length).toBe(2); // SATA1 SSD + SATA2 HDD remain; M.2 ejected

      let seed = 0xdeadbeef;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
      const ports: MonitorInput[] = ['HDMI', 'DisplayPort'];
      const zones = ['overview', 'cpu_ram', 'power_panel', 'gpu_pcie', 'storage', 'psu_io'] as const;
      const biosTabs = ['main', 'monitor', 'boot', 'exit'] as const;

      for (let i = 0; i < 2000; i += 1) {
        const roll = Math.floor(rand() * 41);
        let action: RigAction;
        switch (roll) {
          case 0: action = { type: 'SET_MODE', mode: rand() < 0.5 ? 'free' : 'training' }; break;
          case 1: action = { type: 'SET_ZOOM_ZONE', zone: pick(zones) }; break;
          case 2: action = { type: 'LOAD_PRESET', preset: pick(['working', 'empty', 'random'] as const), rng: rand }; break;
          case 3: action = { type: 'START_FAULT_SCENARIO', faultId: rand() < 0.5 ? pick(ALL_FAULT_IDS) : undefined, rng: rand }; break;
          case 4: action = { type: 'TOGGLE_HINT' }; break;
          case 5: action = { type: 'INSTALL_MOTHERBOARD', motherboardId: rand() < 0.1 ? null : pick(MOTHERBOARDS).id }; break;
          case 6: action = { type: 'INSTALL_CPU', cpuId: rand() < 0.1 ? null : pick(CPUS).id }; break;
          case 7: action = { type: 'INSTALL_COOLER', coolerId: rand() < 0.1 ? null : pick(COOLERS).id }; break;
          case 8: action = { type: 'INSTALL_RAM', ramId: pick(RAM_MODULES).id, slotIndex: rand() < 0.5 ? undefined : Math.floor(rand() * 5) }; break;
          case 9: action = { type: 'REMOVE_RAM', slotIndex: Math.floor(rand() * 4) }; break;
          case 10: action = { type: 'TOGGLE_RAM_SEATED', slotIndex: Math.floor(rand() * 4) }; break;
          case 11: action = { type: 'INSTALL_GPU', gpuId: rand() < 0.2 ? null : pick(GPUS).id }; break;
          case 35: action = { type: 'TOGGLE_GPU_SEATED' }; break;
          case 36: action = { type: 'TOGGLE_ETHERNET' }; break;
          case 37: action = { type: 'TOGGLE_CMOS_BATTERY' }; break;
          case 38: action = { type: 'TOGGLE_CPU_SEATED' }; break;
          case 39: action = { type: 'TOGGLE_THERMAL_PASTE' }; break;
          case 40: action = { type: 'TOGGLE_COOLER_MOUNTED' }; break;
          case 12: action = { type: 'INSTALL_STORAGE', storageId: pick(STORAGE_DRIVES).id, hasOs: rand() < 0.5 }; break;
          case 13: action = { type: 'REMOVE_STORAGE', instanceId: s.drives.length ? pick(s.drives).instanceId : 'drive-1' }; break;
          case 14: action = { type: 'INSTALL_PSU', psuId: rand() < 0.1 ? null : pick(PSUS).id }; break;
          case 15: action = { type: 'TOGGLE_AC_CORD' }; break;
          case 16: action = { type: 'TOGGLE_PSU_SWITCH' }; break;
          case 17: action = { type: 'TOGGLE_ATX_24PIN' }; break;
          case 18: action = { type: 'TOGGLE_EPS_CPU' }; break;
          case 19: action = { type: 'TOGGLE_FPANEL_POWER_SW' }; break;
          case 20: action = { type: 'TOGGLE_CPU_FAN' }; break;
          case 21: action = { type: 'TOGGLE_GPU_POWER' }; break;
          case 22: action = { type: 'TOGGLE_SATA_DATA', instanceId: s.drives.length ? pick(s.drives).instanceId : 'drive-1' }; break;
          case 23: action = { type: 'TOGGLE_SATA_POWER', instanceId: s.drives.length ? pick(s.drives).instanceId : 'drive-1' }; break;
          case 24: action = { type: 'SET_MONITOR_CABLE', target: pick(['none', 'mobo', 'gpu'] as const), port: pick(ports) }; break;
          case 25: action = { type: 'TOGGLE_MONITOR_POWER' }; break;
          case 26: action = { type: 'SET_MONITOR_INPUT', inputSource: pick(ports) }; break;
          case 27: action = { type: 'TOGGLE_USB_KEYBOARD' }; break;
          case 28: action = { type: 'TOGGLE_USB_MOUSE' }; break;
          case 29: action = { type: 'TOGGLE_BOOTABLE_USB' }; break;
          case 30: action = { type: 'POWER_ON' }; break;
          case 31: action = { type: 'POWER_OFF' }; break;
          case 32: action = { type: 'RESTART' }; break;
          case 33: action = pick([
            { type: 'ENTER_BIOS', activeTab: pick(biosTabs) },
            { type: 'ENTER_BOOT_MENU' },
            { type: 'CONTINUE_BOOT' },
            { type: 'SET_BIOS_TAB', tab: pick(biosTabs) },
            { type: 'MOVE_BIOS_BOOT_OPTION', index: Math.floor(rand() * 4), direction: rand() < 0.5 ? 'up' : 'down' },
            { type: 'BIOS_SAVE_AND_EXIT' },
            { type: 'BIOS_DISCARD_AND_EXIT' },
          ] as RigAction[]); break;
          default: action = pick([
            { type: 'OS_INSTALL_NEXT' },
            { type: 'OS_INSTALL_SET_LICENSE', accepted: rand() < 0.5 },
            { type: 'OS_INSTALL_SELECT_DRIVE', instanceId: s.drives.length ? pick(s.drives).instanceId : 'drive-1' },
            { type: 'OS_INSTALL_FORMAT_DRIVE' },
            { type: 'OS_INSTALL_START' },
            {
              type: 'OS_INSTALL_UPDATE_CONFIG',
              patch: {
                osEdition: rand() < 0.5 ? 'win11_edu' : 'alt_linux_workstation',
                networkMode: rand() < 0.5 ? 'dhcp' : 'static',
                hostname: 'FUZZ-PC',
                username: 'fuzz',
                ipAddress: '192.168.1.10',
                subnetMask: '255.255.255.0',
                gateway: '192.168.1.1',
              },
            },
            { type: 'OS_INSTALL_FINISH_REBOOT' },
          ] as RigAction[]); break;
        }
        s = rigReducer(s, action);
        assertRigInvariants(s);
      }
    });
  });

  describe('Reproducible Bugs Found by Challenger', () => {
    it('BUG-1: generateFaultRig must not light EZ Debug error LEDs or spin fans while powerState is off', () => {
      for (const faultId of ALL_FAULT_IDS) {
        const rig = generateFaultRig({ faultId });
        expect(rig.powerState).toBe('off');
        expect(rig.postResult.fansSpinning).toBe(false);
        expect(rig.postResult.ledStatus).toEqual({
          cpu: false,
          dram: false,
          vga: false,
          boot: false,
        });
      }
    });

    it('BUG-2: toggling monitor power off/on while in os_desktop should not reset screenPhase back to post_logo', () => {
      let s = createWorkingRigState();
      s = rigReducer(s, { type: 'POWER_ON' });
      s = rigReducer(s, { type: 'CONTINUE_BOOT' });
      expect(s.screenPhase).toBe('os_desktop');

      s = rigReducer(s, { type: 'TOGGLE_MONITOR_POWER', powerOn: false });
      expect(s.screenPhase).toBe('off');

      s = rigReducer(s, { type: 'TOGGLE_MONITOR_POWER', powerOn: true });
      expect(s.screenPhase).toBe('os_desktop');
    });

    it('BUG-3: INSTALL_RAM without slotIndex on a full board should reject with RAM_SLOTS_FULL instead of overwriting slot 0', () => {
      let s = createWorkingRigState();
      s = rigReducer(s, { type: 'INSTALL_MOTHERBOARD', motherboardId: 'mb-asus-p8h61-m-lx3' }); // 2 DDR3 slots
      s = rigReducer(s, { type: 'INSTALL_RAM', ramId: 'ram-ddr3-8g-1600' });
      s = rigReducer(s, { type: 'INSTALL_RAM', ramId: 'ram-ddr3-8g-1600' });
      expect(s.ramSticks).toHaveLength(2);

      const next = rigReducer(s, { type: 'INSTALL_RAM', ramId: 'ram-ddr3-4g-1600' });
      expect(next.ramSticks.map((stick) => stick.ramId)).toEqual([
        'ram-ddr3-8g-1600',
        'ram-ddr3-8g-1600',
      ]);
      expect(next.lastNoticeRu).toContain('Все слоты ОЗУ');
    });

    it('BUG-4: bootCycleId tracks every real POST/reboot cleanly without advancing on failed power or failed OOBE validation', () => {
      let s = createWorkingRigState();
      expect(s.bootCycleId).toBe(0);

      // Failed power-on (PSU switch off) must NOT increment bootCycleId
      const offPsu = rigReducer(s, { type: 'TOGGLE_PSU_SWITCH', on: false });
      const failedBoot = rigReducer(offPsu, { type: 'POWER_ON' });
      expect(failedBoot.bootCycleId).toBe(0);

      // Power ON increments 0 -> 1
      s = rigReducer(s, { type: 'POWER_ON' });
      expect(s.bootCycleId).toBe(1);

      // RESTART while already ON increments 1 -> 2 (fixes missing beep on restart)
      s = rigReducer(s, { type: 'RESTART' });
      expect(s.bootCycleId).toBe(2);

      // BIOS Save & Exit increments 2 -> 3
      s = rigReducer(s, { type: 'ENTER_BIOS' });
      s = rigReducer(s, { type: 'BIOS_SAVE_AND_EXIT' });
      expect(s.bootCycleId).toBe(3);

      // Turning OFF does not increment
      s = rigReducer(s, { type: 'POWER_OFF' });
      expect(s.bootCycleId).toBe(3);

      // Mode switch / new scenario preserves monotonic bootCycleId
      s = rigReducer(s, { type: 'START_FAULT_SCENARIO', faultId: 'no_os_installed' });
      expect(s.bootCycleId).toBe(3);
      s = rigReducer(s, { type: 'POWER_ON' });
      expect(s.bootCycleId).toBe(4);
      s = rigReducer(s, { type: 'ENTER_BOOT_MENU' });
      s = rigReducer(s, { type: 'SELECT_BOOT_MENU_DEVICE', deviceId: 'bootable_usb' });

      // Premature finish before formatting is blocked and does not increment bootCycleId
      const premature = rigReducer(s, { type: 'OS_INSTALL_FINISH_REBOOT' });
      expect(premature.screenPhase).toBe('os_installer');
      expect(premature.bootCycleId).toBe(4);

      // Advance to OOBE, test whitespace/overlong hostname rejection
      s = rigReducer(s, { type: 'OS_INSTALL_NEXT' });
      s = rigReducer(s, { type: 'OS_INSTALL_SET_LICENSE', accepted: true });
      s = rigReducer(s, { type: 'OS_INSTALL_NEXT' });
      s = rigReducer(s, { type: 'OS_INSTALL_SELECT_DRIVE', instanceId: 'drive-1' });
      s = rigReducer(s, { type: 'OS_INSTALL_FORMAT_DRIVE' });
      s = rigReducer(s, { type: 'OS_INSTALL_START' });
      s = rigReducer(s, { type: 'OS_INSTALL_NEXT' });
      const badHost = rigReducer(
        rigReducer(s, {
          type: 'OS_INSTALL_UPDATE_CONFIG',
          patch: { hostname: 'BAD HOST NAME' },
        }),
        { type: 'OS_INSTALL_FINISH_REBOOT' },
      );
      expect(badHost.screenPhase).toBe('os_installer');
      expect(badHost.lastNoticeRu).toContain('пробелов');
      expect(badHost.bootCycleId).toBe(4);

      // Valid OOBE finish increments 4 -> 5
      const okDone = rigReducer(s, { type: 'OS_INSTALL_FINISH_REBOOT' });
      expect(okDone.screenPhase).toBe('os_desktop');
      expect(okDone.bootCycleId).toBe(5);
    });

    it('BUG-5: progressStorage keeps progress strictly in-memory (resets on reload), ignores storage errors, and preserves independent solves', () => {
      const fakeStorage = {
        getItem: vi.fn<() => string | null>(() => {
          throw new DOMException('Blocked', 'SecurityError');
        }),
        setItem: vi.fn(() => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }),
        removeItem: vi.fn(() => {
          throw new DOMException('Blocked', 'SecurityError');
        }),
      };

      const origWindow = globalThis.window;
      vi.stubGlobal('window', { localStorage: fakeStorage });
      try {
        expect(loadTrainingProgress()).toEqual(createEmptyProgressMap());
        expect(loadAudioEnabled()).toBe(true);
        expect(() => saveAudioEnabled(false)).not.toThrow();
        expect(() => saveTrainingProgress(createEmptyProgressMap())).not.toThrow();
        expect(resetTrainingProgress()).toEqual(createEmptyProgressMap());

        // Independent solve never downgrades to solved_with_hint and never writes progress to localStorage
        fakeStorage.setItem.mockClear();
        const step1 = recordFaultSolved(createEmptyProgressMap(), 'sata_no_power', false);
        expect(step1.sata_no_power).toBe('solved_independent');
        expect(fakeStorage.setItem).not.toHaveBeenCalled();
        const step2 = recordFaultSolved(step1, 'sata_no_power', true);
        expect(step2.sata_no_power).toBe('solved_independent');

        // Fresh page load always starts empty (even if legacy storage existed)
        fakeStorage.getItem.mockReturnValueOnce(
          JSON.stringify({ sata_no_power: 'solved_independent' }),
        );
        expect(loadTrainingProgress()).toEqual(createEmptyProgressMap());
      } finally {
        vi.stubGlobal('window', origWindow);
      }
    });
  });

  describe('Milestone C: Audit Regression Probes', () => {
    it('tracks bootedDriveId accurately across skipped bootOrder[0], F12 Boot Menu override, POWER_OFF/RESTART, OS_INSTALL_FINISH_REBOOT, and monitor-blocked boots', () => {
      // 1. Skipped bootOrder[0]: drive-1 is unpowered (not detected), drive-2 has OS -> bootedDriveId is 'drive-2'
      let s = rigReducer(createWorkingRigState(), {
        type: 'REMOVE_STORAGE',
        instanceId: 'drive-2',
      });
      s = rigReducer(s, {
        type: 'INSTALL_STORAGE',
        storageId: 'ssd-m2-970evo-500',
        hasOs: true,
      });
      expect(s.bootOrder).toEqual(['drive-1', 'drive-2']);
      s = rigReducer(s, {
        type: 'TOGGLE_SATA_POWER',
        instanceId: 'drive-1',
        connected: false,
      });
      s = rigReducer(s, { type: 'POWER_ON' });
      expect(s.bootedDriveId).toBeNull();
      s = rigReducer(s, { type: 'CONTINUE_BOOT' });
      expect(s.screenPhase).toBe('os_desktop');
      expect(s.bootedDriveId).toBe('drive-2');

      // POWER_OFF and RESTART reset bootedDriveId to null
      const off = rigReducer(s, { type: 'POWER_OFF' });
      expect(off.bootedDriveId).toBeNull();
      const restarted = rigReducer(s, { type: 'RESTART' });
      expect(restarted.bootedDriveId).toBeNull();

      // 2. F12 Boot Menu override between two OS drives (drive-1 and drive-2 both detected & have OS)
      let twoOs = rigReducer(off, {
        type: 'TOGGLE_SATA_POWER',
        instanceId: 'drive-1',
        connected: true,
      });
      twoOs = rigReducer(twoOs, { type: 'POWER_ON' });
      twoOs = rigReducer(twoOs, { type: 'ENTER_BOOT_MENU' });
      twoOs = rigReducer(twoOs, {
        type: 'SELECT_BOOT_MENU_DEVICE',
        deviceId: 'drive-2',
      });
      expect(twoOs.screenPhase).toBe('os_desktop');
      expect(twoOs.bootedDriveId).toBe('drive-2');
      expect(twoOs.bootOrder).toEqual(['drive-1', 'drive-2']);

      // Booting drive-1 via F12 Boot Menu updates bootedDriveId to 'drive-1'
      twoOs = rigReducer(twoOs, { type: 'RESTART' });
      twoOs = rigReducer(twoOs, { type: 'ENTER_BOOT_MENU' });
      twoOs = rigReducer(twoOs, {
        type: 'SELECT_BOOT_MENU_DEVICE',
        deviceId: 'drive-1',
      });
      expect(twoOs.screenPhase).toBe('os_desktop');
      expect(twoOs.bootedDriveId).toBe('drive-1');

      // 3. CONTINUE_BOOT and SELECT_BOOT_MENU_DEVICE keep bootedDriveId === null when monitor power or signal prevents os_desktop
      const monitorOffBoot = rigReducer(
        rigReducer(
          rigReducer(twoOs, { type: 'RESTART' }),
          { type: 'TOGGLE_MONITOR_POWER', powerOn: false },
        ),
        { type: 'CONTINUE_BOOT' },
      );
      expect(monitorOffBoot.screenPhase).toBe('off');
      expect(monitorOffBoot.bootedDriveId).toBeNull();

      const noSignalMenuBoot = rigReducer(
        rigReducer(
          rigReducer(
            rigReducer(twoOs, { type: 'TOGGLE_MONITOR_POWER', powerOn: true }),
            { type: 'RESTART' },
          ),
          { type: 'ENTER_BOOT_MENU' },
        ),
        { type: 'SET_MONITOR_INPUT', inputSource: 'DisplayPort' },
      );
      const blockedMenuBoot = rigReducer(noSignalMenuBoot, {
        type: 'SELECT_BOOT_MENU_DEVICE',
        deviceId: 'drive-2',
      });
      expect(blockedMenuBoot.screenPhase).toBe('no_signal');
      expect(blockedMenuBoot.bootedDriveId).toBeNull();

      // 4. OS_INSTALL_FINISH_REBOOT sets bootedDriveId to the newly installed drive
      let installRig = rigReducer(createWorkingRigState(), {
        type: 'INSTALL_STORAGE',
        storageId: 'ssd-m2-970evo-500',
        hasOs: false,
      });
      installRig = rigReducer(installRig, {
        type: 'TOGGLE_BOOTABLE_USB',
        connected: true,
      });
      installRig = rigReducer(installRig, { type: 'POWER_ON' });
      installRig = rigReducer(installRig, { type: 'ENTER_BOOT_MENU' });
      installRig = rigReducer(installRig, {
        type: 'SELECT_BOOT_MENU_DEVICE',
        deviceId: 'bootable_usb',
      });
      installRig = rigReducer(installRig, { type: 'OS_INSTALL_NEXT' });
      installRig = rigReducer(installRig, {
        type: 'OS_INSTALL_SET_LICENSE',
        accepted: true,
      });
      installRig = rigReducer(installRig, { type: 'OS_INSTALL_NEXT' });
      installRig = rigReducer(installRig, {
        type: 'OS_INSTALL_SELECT_DRIVE',
        instanceId: 'drive-3',
      });
      installRig = rigReducer(installRig, { type: 'OS_INSTALL_FORMAT_DRIVE' });
      installRig = rigReducer(installRig, { type: 'OS_INSTALL_START' });
      installRig = rigReducer(installRig, { type: 'OS_INSTALL_NEXT' });
      installRig = rigReducer(installRig, { type: 'OS_INSTALL_FINISH_REBOOT' });
      expect(installRig.screenPhase).toBe('os_desktop');
      expect(installRig.bootedDriveId).toBe('drive-3');
    });

    it('keeps hasStandbyPower false when motherboardId is null in both rigReducer and evaluatePost', () => {
      // Removing motherboard from a powered-ready rig clears hasStandbyPower
      let s = createWorkingRigState();
      expect(s.postResult.hasStandbyPower).toBe(true);
      s = rigReducer(s, { type: 'INSTALL_MOTHERBOARD', motherboardId: null });
      expect(s.motherboardId).toBeNull();
      expect(s.postResult.hasStandbyPower).toBe(false);

      // Even if PSU + AC + PSU switch + atx24Pin are programmatically true while motherboardId is null
      const syntheticState: RigState = {
        ...createEmptyRigState(),
        psuId: 'psu-bequiet-600w',
        motherboardId: null,
        cables: {
          ...createEmptyRigState().cables,
          acCordConnected: true,
          psuSwitchOn: true,
          atx24Pin: true,
        },
      };
      expect(evaluatePost(syntheticState).hasStandbyPower).toBe(false);
      const afterToggle = rigReducer(syntheticState, {
        type: 'TOGGLE_PSU_SWITCH',
        on: true,
      });
      expect(afterToggle.postResult.hasStandbyPower).toBe(false);
    });

    it('wrong_boot_order and no_os_installed boot_error messages show authentic Operating System not found / Reboot and Select proper Boot device text without coaching spoilers', () => {
      const coachingPattern =
        /Проверьте|Boot Priority|UEFI BIOS|Boot Menu|USB-флешк/i;

      for (const faultId of ['wrong_boot_order', 'no_os_installed'] as const) {
        const faultRig = generateFaultRig({ faultId });
        const on = rigReducer(faultRig, { type: 'POWER_ON' });
        const booted = rigReducer(on, { type: 'CONTINUE_BOOT' });
        expect(booted.screenPhase).toBe('boot_error');

        const bootEval = evaluateBootTarget(on);
        expect(bootEval.screenPhase).toBe('boot_error');
        expect(bootEval.errorMessageRu).toContain('Operating System not found');
        expect(bootEval.errorMessageRu).toContain(
          'Reboot and Select proper Boot device',
        );
        expect(bootEval.errorMessageRu ?? '').not.toMatch(coachingPattern);
      }

      for (const faultId of ['sata_no_power', 'sata_no_data'] as const) {
        const faultRig = generateFaultRig({ faultId });
        const on = rigReducer(faultRig, { type: 'POWER_ON' });
        const booted = rigReducer(on, { type: 'CONTINUE_BOOT' });
        expect(booted.screenPhase).toBe('boot_error');

        const bootEval = evaluateBootTarget(on);
        expect(bootEval.screenPhase).toBe('boot_error');
        expect(bootEval.errorMessageRu).toContain(
          'Reboot and Select proper Boot device',
        );
        expect(bootEval.errorMessageRu ?? '').not.toMatch(coachingPattern);
      }
    });

    it('TOGGLE_BOOTABLE_USB blocks unplugging during os_installer before oobe_complete and allows unplugging at oobe_complete', () => {
      let s = rigReducer(createWorkingRigState(), {
        type: 'TOGGLE_BOOTABLE_USB',
        connected: true,
      });
      s = rigReducer(s, { type: 'POWER_ON' });
      s = rigReducer(s, { type: 'ENTER_BOOT_MENU' });
      s = rigReducer(s, {
        type: 'SELECT_BOOT_MENU_DEVICE',
        deviceId: 'bootable_usb',
      });
      expect(s.screenPhase).toBe('os_installer');
      expect(s.osInstaller.step).toBe('language');

      // Step 1 (language): blocked
      const blockedStep1 = rigReducer(s, { type: 'TOGGLE_BOOTABLE_USB' });
      expect(blockedStep1.cables.bootableUsbConnected).toBe(true);
      expect(blockedStep1.lastNoticeRu).toBeTruthy();
      expect(blockedStep1.lastNoticeRu).toMatch(/USB|флешк/i);

      // Step 2 (edition): blocked
      s = rigReducer(s, { type: 'OS_INSTALL_NEXT' });
      expect(s.osInstaller.step).toBe('edition');
      const blockedStep2 = rigReducer(s, {
        type: 'TOGGLE_BOOTABLE_USB',
        connected: false,
      });
      expect(blockedStep2.cables.bootableUsbConnected).toBe(true);
      expect(blockedStep2.lastNoticeRu).toBeTruthy();

      // Step 3 (partition) & Step 4 (installing): blocked
      s = rigReducer(s, { type: 'OS_INSTALL_SET_LICENSE', accepted: true });
      s = rigReducer(s, { type: 'OS_INSTALL_NEXT' });
      s = rigReducer(s, {
        type: 'OS_INSTALL_SELECT_DRIVE',
        instanceId: 'drive-1',
      });
      s = rigReducer(s, { type: 'OS_INSTALL_FORMAT_DRIVE' });
      expect(rigReducer(s, { type: 'TOGGLE_BOOTABLE_USB' }).cables.bootableUsbConnected).toBe(true);

      s = rigReducer(s, { type: 'OS_INSTALL_START' });
      expect(s.osInstaller.step).toBe('installing');
      const blockedStep4 = rigReducer(s, { type: 'TOGGLE_BOOTABLE_USB' });
      expect(blockedStep4.cables.bootableUsbConnected).toBe(true);
      expect(blockedStep4.lastNoticeRu).toBeTruthy();

      // Step 5 (oobe_complete): unplugging is allowed
      s = rigReducer(s, { type: 'OS_INSTALL_NEXT' });
      expect(s.osInstaller.step).toBe('oobe_complete');
      const allowedOobe = rigReducer(s, { type: 'TOGGLE_BOOTABLE_USB' });
      expect(allowedOobe.cables.bootableUsbConnected).toBe(false);
      expect(allowedOobe.lastNoticeRu).toBeNull();
    });
  });

  describe('3D Monitor & Case Scene Gate 2 Challenger Probes', () => {
    it('verifies buildMonitorScene headless Node mesh coordinates match MONITOR_HEAD_GEOMETRY/MONITOR_STAND_GEOMETRY, zero-spoiler LED, and rapid toggle stress', () => {
      const state = createWorkingRigState();
      const built = buildMonitorScene(state);
      try {
        built.root.updateMatrixWorld(true);
        const turntableBox = new THREE.Box3().setFromObject(built.turntable);
        expect(turntableBox.min.y).toBeCloseTo(MONITOR_STAND_GEOMETRY.deskY, 3);
        expect(turntableBox.max.y).toBeGreaterThanOrEqual(MONITOR_HEAD_GEOMETRY.topY);
        expect(built.screenMesh.position.z).toBeLessThan(MONITOR_HEAD_GEOMETRY.depth / 2);

        // Zero-spoiler front LED during monitor_power_off in training mode
        const offFaultRig = generateFaultRig({ faultId: 'monitor_power_off' });
        built.updateDynamicState(offFaultRig);
        expect(built.bezelLedMat.emissiveIntensity).toBe(0);

        // Rapid 100-cycle dynamic state + screen mirror update stress
        const ports: MonitorInput[] = ['HDMI', 'DisplayPort'];
        for (let i = 0; i < 100; i += 1) {
          const next: RigState = {
            ...state,
            monitor: {
              powerOn: i % 2 === 0,
              inputSource: ports[i % 2],
            },
            cables: {
              ...state.cables,
              monitorCable:
                i % 4 === 0
                  ? { target: 'none', port: null }
                  : { target: i % 2 === 0 ? 'gpu' : 'mobo', port: ports[i % 2] },
            },
          };
          updateMonitorScreenTexture(built, next);
          built.updateDynamicState(next);
        }
      } finally {
        built.dispose();
      }
    });

    it('verifies BoxGeometry -X face UV orientation matches pcCaseBuilder rear-wall texture mapping', () => {
      const box = new THREE.BoxGeometry(0.08, 4.56, 1.82);
      try {
        const pos = box.attributes.position;
        const uv = box.attributes.uv;
        const idx = box.index!;
        const negXGroup = box.groups[1]; // materialIndex 1 (-X exterior face)
        for (let i = negXGroup.start; i < negXGroup.start + negXGroup.count; i += 1) {
          const vi = idx.getX(i);
          expect(pos.getX(vi)).toBeCloseTo(-0.04, 5);
          const expectedU = (pos.getZ(vi) + 0.91) / 1.82;
          const expectedV = (pos.getY(vi) + 2.28) / 4.56;
          expect(uv.getX(vi)).toBeCloseTo(expectedU, 5);
          expect(uv.getY(vi)).toBeCloseTo(expectedV, 5);
        }
      } finally {
        box.dispose();
      }
    });

    it('separates all 3 rear Monitor3D anchors across desktop, laptop, and mobile at yaw 91°/135°/180°', () => {
      const built = buildMonitorScene(createWorkingRigState());
      expect(built.rearAnchors).toHaveLength(3);
      try {
        const viewports = [
          { w: 720, h: 320 },
          { w: 490, h: 290 },
          { w: 368, h: 440 },
        ];
        for (const vp of viewports) {
          for (const yaw of [91, 135, 180]) {
            const dist = computeMonitorCameraDistance(vp.w / vp.h, MONITOR_CAMERA_FOV, true);
            const cam = new THREE.PerspectiveCamera(MONITOR_CAMERA_FOV, vp.w / vp.h, 0.1, 50);
            cam.position.set(0, MONITOR_CAMERA_TARGET_Y, dist);
            cam.lookAt(0, MONITOR_CAMERA_TARGET_Y, 0);
            cam.updateProjectionMatrix();
            cam.updateMatrixWorld();

            built.turntable.rotation.y = THREE.MathUtils.degToRad(yaw);
            built.turntable.updateMatrixWorld(true);

            const tmp = new THREE.Vector3();
            const inputs = built.rearAnchors.map((a) => {
              tmp.copy(a.localPos).applyMatrix4(built.turntable.matrixWorld).project(cam);
              return {
                id: a.id,
                x: (tmp.x * 0.5 + 0.5) * vp.w,
                y: (-tmp.y * 0.5 + 0.5) * vp.h,
                width: a.interactive ? 160 : 120,
                height: a.interactive ? 38 : 32,
              };
            });
            const resolved = deoverlapHotspots(
              inputs,
              vp.w,
              vp.h,
              { top: 10, right: 10, bottom: 10, left: 10 },
              8,
              DEFAULT_DEOVERLAP_MAX_ITERATIONS,
            );
            const byId = new Map(resolved.map((r) => [r.id, r]));
            for (let i = 0; i < inputs.length; i += 1) {
              for (let j = i + 1; j < inputs.length; j += 1) {
                const a = inputs[i];
                const b = inputs[j];
                const pa = byId.get(a.id)!;
                const pb = byId.get(b.id)!;
                const ox = (a.width + b.width) / 2 - Math.abs(pa.x - pb.x);
                const oy = (a.height + b.height) / 2 - Math.abs(pa.y - pb.y);
                expect(ox > 2 && oy > 2).toBe(false);
              }
            }
          }
        }
      } finally {
        built.dispose();
      }
    });

    it('BUG-6: deoverlapHotspots separates 4 simultaneous SATA drives + M.2/SATA port tags in storage zone on laptop (490x380) and mobile (368x350)', () => {
      const preset = CASE_CAMERA_PRESETS.storage;
      // Exact local SATA drive positions from pcCaseBuilder.ts (bays 0..3)
      const driveCenters = [0, 1, 2, 3].map((idx) => {
        const bayY = 1.18 - idx * 0.66;
        const driveH = idx >= 2 ? 0.22 : 0.16;
        return new THREE.Vector3(1.62, bayY - 0.12 + driveH / 2, -0.05);
      });
      const driveQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.22, 0));
      const driveScale = new THREE.Vector3(1, 1, 1);

      const anchors: Array<{ id: string; worldPos: THREE.Vector3; width: number; height: number }> = [];
      driveCenters.forEach((pos, idx) => {
        const mat = new THREE.Matrix4().compose(pos, driveQuat, driveScale);
        anchors.push({
          id: `sata-data-drive-${idx + 1}`,
          worldPos: new THREE.Vector3(-0.48 - 0.36, 0.16, 0.26).applyMatrix4(mat),
          width: 117,
          height: 36,
        });
        anchors.push({
          id: `sata-power-drive-${idx + 1}`,
          worldPos: new THREE.Vector3(-0.48 - 0.78, -0.1, -0.14).applyMatrix4(mat),
          width: 128,
          height: 36,
        });
      });
      anchors.push(
        { id: 'tag-m2-slot', worldPos: new THREE.Vector3(-0.02, -0.34, -0.54), width: 69, height: 32 },
        { id: 'tag-sata-ports', worldPos: new THREE.Vector3(0.84, -0.24, -0.52), width: 81, height: 32 },
      );

      for (const vp of [
        { name: 'laptop-490x380', w: 490, h: 380 },
        { name: 'mobile-368x350', w: 368, h: 350 },
      ]) {
        const cam = new THREE.PerspectiveCamera(preset.fov, vp.w / vp.h, 0.1, 50);
        cam.position.set(...preset.position);
        cam.lookAt(...preset.target);
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();

        const tmp = new THREE.Vector3();
        const inputs = anchors.map((a) => {
          tmp.copy(a.worldPos).project(cam);
          return {
            id: a.id,
            x: (tmp.x * 0.5 + 0.5) * vp.w,
            y: (-tmp.y * 0.5 + 0.5) * vp.h,
            width: a.width,
            height: a.height,
          };
        });

        const resolved = deoverlapHotspots(
          inputs,
          vp.w,
          vp.h,
          { top: 44, right: 10, bottom: 10, left: 10 },
          8,
          DEFAULT_DEOVERLAP_MAX_ITERATIONS,
        );
        const byId = new Map(resolved.map((r) => [r.id, r]));
        const overlaps: string[] = [];
        for (let i = 0; i < inputs.length; i += 1) {
          for (let j = i + 1; j < inputs.length; j += 1) {
            const a = inputs[i];
            const b = inputs[j];
            const pa = byId.get(a.id)!;
            const pb = byId.get(b.id)!;
            const ox = (a.width + b.width) / 2 - Math.abs(pa.x - pb.x);
            const oy = (a.height + b.height) / 2 - Math.abs(pa.y - pb.y);
            if (ox > 2 && oy > 2) {
              overlaps.push(`${a.id} vs ${b.id} (${ox.toFixed(1)}x${oy.toFixed(1)}px)`);
            }
          }
        }
        expect(overlaps, `Overlaps at ${vp.name}`).toEqual([]);
      }
    });

    it('caches procedural PC textures across lookups and preserves cached textures when BuiltPcScene.dispose() runs', () => {
      clearPcTextureCache();
      expect(getPcTextureCacheSize()).toBe(0);

      let drawCount = 0;
      const t1 = getOrCreateCachedTexture('unit-test-plate', 128, 64, () => {
        drawCount += 1;
      });
      const t2 = getOrCreateCachedTexture('unit-test-plate', 128, 64, () => {
        drawCount += 1;
      });
      expect(t2).toBe(t1);
      expect(getPcTextureCacheSize()).toBe(1);
      expect(drawCount).toBeLessThanOrEqual(1);

      const built1 = buildPcCaseScene(createWorkingRigState());
      const sizeAfterBuild = getPcTextureCacheSize();
      expect(sizeAfterBuild).toBeGreaterThan(5);
      const disposeSpy = vi.spyOn(t1, 'dispose');
      built1.dispose();
      // Disposing a PC scene must NOT dispose cached textures
      expect(disposeSpy).not.toHaveBeenCalled();
      expect(getPcTextureCacheSize()).toBe(sizeAfterBuild);

      const built2 = buildPcCaseScene(createWorkingRigState());
      expect(getPcTextureCacheSize()).toBe(sizeAfterBuild);
      built2.dispose();
      disposeSpy.mockRestore();
    });

    it('animates all PC cables & hardware smoothly via BuiltPcScene.applyRigState + stepAnimations and snaps spoiler-free on overview', () => {
      let state = createWorkingRigState();
      const built = buildPcCaseScene(state);
      try {
        expect(built.getActiveAnimationCount()).toBe(0);

        const settle = (): number => {
          let steps = 0;
          while (built.stepAnimations(0.016) && steps < 120) {
            steps += 1;
          }
          expect(built.getActiveAnimationCount()).toBe(0);
          return steps;
        };

        const verifyAnimatedToggle = (
          zone: RigState['activeZoomZone'],
          action: RigAction,
          label: string,
        ) => {
          if (state.activeZoomZone !== zone) {
            state = rigReducer(state, { type: 'SET_ZOOM_ZONE', zone });
            const switchRes = built.applyRigState(state, false);
            expect(switchRes.hasActiveAnimations, `zone switch ${zone}`).toBe(false);
          }
          state = rigReducer(state, action);
          const res = built.applyRigState(state, true);
          expect(res.hasActiveAnimations, `${label} should start animation`).toBe(true);
          expect(built.getActiveAnimationCount(), `${label} active count`).toBeGreaterThan(0);
          expect(built.stepAnimations(0.016), `${label} still animating after 16ms`).toBe(true);
          const settledIn = settle();
          expect(settledIn, `${label} settles smoothly`).toBeGreaterThan(2);
          expect(settledIn, `${label} settles within <1s`).toBeLessThan(60);
        };

        verifyAnimatedToggle('cpu_ram', { type: 'TOGGLE_RAM_SEATED', slotIndex: 1, seated: false }, 'RAM unseat');
        verifyAnimatedToggle('cpu_ram', { type: 'TOGGLE_COOLER_MOUNTED', mounted: false }, 'Cooler unmount');
        verifyAnimatedToggle('cpu_ram', { type: 'TOGGLE_THERMAL_PASTE', applied: false }, 'Thermal paste wipe');
        verifyAnimatedToggle('cpu_ram', { type: 'TOGGLE_CPU_SEATED', seated: false }, 'CPU unseat');

        verifyAnimatedToggle('gpu_pcie', { type: 'TOGGLE_GPU_POWER', connected: false }, 'GPU PCIe power unplug');
        verifyAnimatedToggle('gpu_pcie', { type: 'TOGGLE_GPU_SEATED', seated: false }, 'GPU unseat');

        verifyAnimatedToggle('power_panel', { type: 'TOGGLE_CMOS_BATTERY', installed: false }, 'CR2032 remove');

        verifyAnimatedToggle(
          'storage',
          { type: 'TOGGLE_SATA_DATA', instanceId: 'drive-1', connected: false },
          'SATA Data unplug',
        );
        verifyAnimatedToggle(
          'storage',
          { type: 'TOGGLE_SATA_POWER', instanceId: 'drive-1', connected: false },
          'SATA Power unplug',
        );

        verifyAnimatedToggle('psu_io', { type: 'TOGGLE_ETHERNET', connected: false }, 'Ethernet unplug');
        verifyAnimatedToggle('psu_io', { type: 'TOGGLE_PSU_SWITCH', on: false }, 'PSU rocker off');
        verifyAnimatedToggle('psu_io', { type: 'TOGGLE_AC_CORD', connected: false }, '220V AC unplug');

        // Returning to overview snaps immediately with 0 active animations and strictly 5 spoiler-free overview nodes
        state = rigReducer(state, { type: 'SET_ZOOM_ZONE', zone: 'overview' });
        const ovRes = built.applyRigState(state, true);
        expect(ovRes.hasActiveAnimations).toBe(false);
        expect(built.getActiveAnimationCount()).toBe(0);
        expect(ovRes.hotspots.every((h) => h.kind === 'overview-node')).toBe(true);
        expect(ovRes.hotspots).toHaveLength(5);
      } finally {
        built.dispose();
      }
    });

    it('animates Monitor 220V IEC C14 cord and HDMI/DisplayPort cable transitions smoothly via stepAnimations', () => {
      let state = createWorkingRigState();
      const built = buildMonitorScene(state);
      try {
        expect(built.hasActiveAnimations()).toBe(false);

        const runAndSettle = (nextState: RigState, label: string) => {
          built.updateDynamicState(nextState, true);
          expect(built.hasActiveAnimations(), `${label} starts animating`).toBe(true);
          expect(built.stepAnimations(0.016), `${label} active at 16ms`).toBe(true);
          let steps = 0;
          while (built.stepAnimations(0.016) && steps < 120) {
            steps += 1;
          }
          expect(built.hasActiveAnimations(), `${label} settled`).toBe(false);
          expect(steps).toBeGreaterThan(2);
          expect(steps).toBeLessThan(60);
        };

        // Unplug & re-plug monitor 220V AC cord
        state = rigReducer(state, { type: 'TOGGLE_MONITOR_POWER', powerOn: false });
        runAndSettle(state, 'monitor AC unplug');
        state = rigReducer(state, { type: 'TOGGLE_MONITOR_POWER', powerOn: true });
        runAndSettle(state, 'monitor AC replug');

        // Switch HDMI <-> DisplayPort cable & input
        state = rigReducer(state, { type: 'SET_MONITOR_INPUT', inputSource: 'DisplayPort' });
        runAndSettle(state, 'monitor input DisplayPort');
        state = rigReducer(state, { type: 'SET_MONITOR_CABLE', target: 'gpu', port: 'DisplayPort' });
        runAndSettle(state, 'monitor cable glide to DP');
      } finally {
        built.dispose();
      }
    });

    it('enforces physically accurate PSU rocker switch tilt polarity (ON presses I inward < 0, OFF presses O inward > 0, overview neutral 0)', () => {
      let state = rigReducer(createWorkingRigState(), {
        type: 'SET_ZOOM_ZONE',
        zone: 'psu_io',
      });
      const built = buildPcCaseScene(state);
      try {
        const rocker = built.root.getObjectByName('psu-rocker-pivot');
        expect(rocker).toBeDefined();
        // ON (psuSwitchOn === true): I (+Y) pressed inward (+X) => rotation.z < 0 (-0.28 rad)
        expect(rocker!.rotation.z).toBeLessThan(-0.2);

        // OFF (psuSwitchOn === false): O (-Y) pressed inward (+X) => rotation.z > 0 (+0.28 rad)
        state = rigReducer(state, { type: 'TOGGLE_PSU_SWITCH', on: false });
        built.applyRigState(state, false);
        expect(rocker!.rotation.z).toBeGreaterThan(0.2);

        // Overview snaps neutral 0 (zero spoiler)
        state = rigReducer(state, { type: 'SET_ZOOM_ZONE', zone: 'overview' });
        built.applyRigState(state, false);
        expect(rocker!.rotation.z).toBe(0);
      } finally {
        built.dispose();
      }
    });
  });
});
