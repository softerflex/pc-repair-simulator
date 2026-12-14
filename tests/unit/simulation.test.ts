import { describe, expect, it } from 'vitest';
import {
  COOLERS,
  createEmptyRigState,
  createWorkingRigState,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getStorageById,
} from '../../src/data';
import {
  ALL_FAULT_IDS,
  POST_CODE_REFERENCE,
  checkCoolerCompatibility,
  evaluateBootTarget,
  generateFaultRig,
  getBiosBootTargets,
  getBiosHwMonitorData,
  getBiosMainData,
  getDetectedDriveIds,
  getHint,
  getPostCardSnapshot,
  isFaultConditionFixed,
  isFaultResolved,
  pickRandomFaultId,
  rigReducer,
  type RigAction,
} from '../../src/engine';
import type { FaultId, MonitorInput, RigState } from '../../src/types/rig';
import { getShortPostBeepLabelRu } from '../../src/utils/postAudio';

function dispatchAll(initial: RigState, actions: RigAction[]): RigState {
  return actions.reduce((acc, action) => rigReducer(acc, action), initial);
}

function powerOnAndContinue(state: RigState): RigState {
  return dispatchAll(state, [{ type: 'POWER_ON' }, { type: 'CONTINUE_BOOT' }]);
}

describe('Simulation Engine (M2)', () => {
  describe('1. Power & POST Chain', () => {
    it.each([
      {
        label: 'missing AC cord',
        setup: (s: RigState) => rigReducer(s, { type: 'TOGGLE_AC_CORD', connected: false }),
        expectedError: 'no_ac_power',
        expectedStandby: false,
      },
      {
        label: 'PSU switch off',
        setup: (s: RigState) => rigReducer(s, { type: 'TOGGLE_PSU_SWITCH', on: false }),
        expectedError: 'psu_switch_off',
        expectedStandby: false,
      },
      {
        label: 'missing ATX 24-pin',
        setup: (s: RigState) => rigReducer(s, { type: 'TOGGLE_ATX_24PIN', connected: false }),
        expectedError: 'missing_atx_24pin',
        expectedStandby: false,
      },
      {
        label: 'missing F_PANEL PWR_SW',
        setup: (s: RigState) =>
          rigReducer(s, { type: 'TOGGLE_FPANEL_POWER_SW', connected: false }),
        expectedError: 'missing_fpanel_power_sw',
        expectedStandby: true,
      },
    ])(
      'keeps powerState off when $label',
      ({ setup, expectedError, expectedStandby }) => {
        const prepared = setup(createWorkingRigState());
        const afterPower = rigReducer(prepared, { type: 'POWER_ON' });
        expect(afterPower.powerState).toBe('off');
        expect(afterPower.screenPhase).toBe('off');
        expect(afterPower.postResult.fansSpinning).toBe(false);
        expect(afterPower.postResult.hasStandbyPower).toBe(expectedStandby);
        expect(afterPower.postResult.errorCode).toBe(expectedError);
      },
    );

    it('detects missing CPU and missing CPU EPS power with CPU LED ON and fans spinning', () => {
      const noCpu = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_CPU', cpuId: null },
        { type: 'POWER_ON' },
      ]);
      expect(noCpu.powerState).toBe('on');
      expect(noCpu.postResult.ok).toBe(false);
      expect(noCpu.postResult.fansSpinning).toBe(true);
      expect(noCpu.postResult.ledStatus.cpu).toBe(true);
      expect(noCpu.postResult.errorCode).toBe('no_cpu');
      expect(noCpu.screenPhase).toBe('no_signal');

      const noEps = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_EPS_CPU', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(noEps.powerState).toBe('on');
      expect(noEps.postResult.ok).toBe(false);
      expect(noEps.postResult.fansSpinning).toBe(true);
      expect(noEps.postResult.ledStatus.cpu).toBe(true);
      expect(noEps.postResult.errorCode).toBe('missing_cpu_power');
      expect(noEps.screenPhase).toBe('no_signal');
    });

    it('enters post_error on missing cooler or disconnected CPU_FAN', () => {
      const noCooler = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_COOLER', coolerId: null },
        { type: 'POWER_ON' },
      ]);
      expect(noCooler.powerState).toBe('on');
      expect(noCooler.screenPhase).toBe('post_error');
      expect(noCooler.postResult.errorCode).toBe('no_cooler');
      expect(noCooler.postResult.errorMessageRu).toContain('CPU Over Temperature Error!');

      // Cannot enter BIOS without cooler
      const blockedBios = rigReducer(noCooler, { type: 'ENTER_BIOS' });
      expect(blockedBios.screenPhase).toBe('post_error');

      const noFan = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_CPU_FAN', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(noFan.powerState).toBe('on');
      expect(noFan.screenPhase).toBe('post_error');
      expect(noFan.postResult.errorCode).toBe('cpu_fan_disconnected');
      expect(noFan.postResult.errorMessageRu).toContain('CPU Fan Error!');

      // Can enter BIOS H/W Monitor from CPU Fan Error and see 0 RPM [ERROR] + elevated 64°C temp
      const inBiosMonitor = rigReducer(noFan, {
        type: 'ENTER_BIOS',
        activeTab: 'monitor',
      });
      expect(inBiosMonitor.screenPhase).toBe('bios');
      const hw = getBiosHwMonitorData(inBiosMonitor);
      expect(hw.cpuFanRpm).toBe(0);
      expect(hw.cpuFanStatusRu).toBe('0 RPM [ERROR]');
      expect(hw.cpuTempC).toBe(64);
      expect(hw.cpuTempWarning).toBe(true);
    });

    it('trips realistic psu_overload on high-TDP builds with 400W/500W PSU while passing on 650W+', () => {
      const highTdp400 = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_CPU', cpuId: 'cpu-i7-14700k' }, // 125W
        { type: 'INSTALL_GPU', gpuId: 'gpu-rx-7800xt' }, // 263W -> peakDraw = Math.round(125*1.25 + 263*1.15 + 75) = 534W
        { type: 'INSTALL_PSU', psuId: 'psu-aerocool-400w' },
        { type: 'POWER_ON' },
      ]);
      expect(highTdp400.powerState).toBe('off');
      expect(highTdp400.postResult.errorCode).toBe('psu_overload');

      const highTdp500 = dispatchAll(highTdp400, [
        { type: 'INSTALL_PSU', psuId: 'psu-chieftec-500w' },
        { type: 'POWER_ON' },
      ]);
      expect(highTdp500.powerState).toBe('off');
      expect(highTdp500.postResult.errorCode).toBe('psu_overload');

      const highTdp750 = dispatchAll(highTdp500, [
        { type: 'INSTALL_PSU', psuId: 'psu-corsair-750w' },
        { type: 'TOGGLE_GPU_POWER', connected: true },
        { type: 'POWER_ON' },
      ]);
      expect(highTdp750.powerState).toBe('on');
      expect(highTdp750.postResult.ok).toBe(true);
    });

    it('lights DRAM LED with beep code when RAM is missing or unseated', () => {
      const noRam = dispatchAll(createWorkingRigState(), [
        { type: 'REMOVE_RAM', slotIndex: 1 },
        { type: 'REMOVE_RAM', slotIndex: 3 },
        { type: 'POWER_ON' },
      ]);
      expect(noRam.postResult.ok).toBe(false);
      expect(noRam.postResult.fansSpinning).toBe(true);
      expect(noRam.postResult.ledStatus.dram).toBe(true);
      expect(noRam.postResult.beepCodeRu).toBeTruthy();
      expect(noRam.postResult.errorCode).toBe('no_ram');
      expect(noRam.screenPhase).toBe('no_signal');

      const unseated = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_RAM_SEATED', slotIndex: 1, seated: false },
        { type: 'POWER_ON' },
      ]);
      expect(unseated.postResult.ok).toBe(false);
      expect(unseated.postResult.ledStatus.dram).toBe(true);
      expect(unseated.postResult.beepCodeRu).toBeTruthy();
      expect(unseated.postResult.errorCode).toBe('ram_unseated');
      expect(unseated.screenPhase).toBe('no_signal');
    });

    it('lights VGA LED on missing GPU power (rendering VBIOS post_error on GPU or no_signal on mobo/disconnected), F-series/non-G without GPU, or AM3+ without GPU', () => {
      const missingGpuPower = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_GPU_POWER', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(missingGpuPower.postResult.ledStatus.vga).toBe(true);
      expect(missingGpuPower.postResult.errorCode).toBe('missing_gpu_power');
      expect(missingGpuPower.postResult.videoSignal.hasSignal).toBe(true);
      expect(missingGpuPower.screenPhase).toBe('post_error');
      expect(missingGpuPower.postResult.errorMessageRu).toContain(
        'PLEASE POWER DOWN AND CONNECT THE PCIe POWER CABLE(S) FOR THIS GRAPHICS CARD.',
      );

      const missingGpuPowerMobo = rigReducer(missingGpuPower, {
        type: 'SET_MONITOR_CABLE',
        target: 'mobo',
        port: 'HDMI',
      });
      expect(missingGpuPowerMobo.postResult.videoSignal.hasSignal).toBe(false);
      expect(missingGpuPowerMobo.screenPhase).toBe('no_signal');

      const missingGpuPowerDisconnected = rigReducer(missingGpuPower, {
        type: 'SET_MONITOR_CABLE',
        target: 'none',
        port: null,
      });
      expect(missingGpuPowerDisconnected.postResult.videoSignal.hasSignal).toBe(false);
      expect(missingGpuPowerDisconnected.screenPhase).toBe('no_signal');

      // Working rig has i5-12400F (no iGPU)
      const fSeriesNoGpu = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_GPU', gpuId: null },
        { type: 'SET_MONITOR_CABLE', target: 'mobo', port: 'HDMI' },
        { type: 'POWER_ON' },
      ]);
      expect(fSeriesNoGpu.postResult.ledStatus.vga).toBe(true);
      expect(fSeriesNoGpu.postResult.errorCode).toBe('no_graphics_device');
      expect(fSeriesNoGpu.screenPhase).toBe('no_signal');

      // AM4 with Ryzen 5 5600X (no iGPU) and no GPU -> VGA LED
      const am4NoIgpu = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_MOTHERBOARD', motherboardId: 'mb-msi-b550-a-pro' },
        { type: 'INSTALL_CPU', cpuId: 'cpu-r5-5600x' },
        { type: 'INSTALL_COOLER', coolerId: 'cooler-id-se224xts' },
        { type: 'TOGGLE_CPU_FAN', connected: true },
        { type: 'INSTALL_GPU', gpuId: null },
        { type: 'SET_MONITOR_CABLE', target: 'mobo', port: 'HDMI' },
        { type: 'POWER_ON' },
      ]);
      expect(am4NoIgpu.postResult.ledStatus.vga).toBe(true);
      expect(am4NoIgpu.postResult.errorCode).toBe('no_graphics_device');

      // AM3+ has no onboard video outputs and FX-6300 has no iGPU
      const am3NoGpu = dispatchAll(createEmptyRigState(), [
        { type: 'INSTALL_PSU', psuId: 'psu-bequiet-600w' },
        { type: 'INSTALL_MOTHERBOARD', motherboardId: 'mb-gb-970a-ds3p' },
        { type: 'INSTALL_CPU', cpuId: 'cpu-fx-6300' },
        { type: 'INSTALL_COOLER', coolerId: 'cooler-cm-hyper212' },
        { type: 'INSTALL_RAM', ramId: 'ram-ddr3-8g-1600', slotIndex: 0 },
        { type: 'TOGGLE_AC_CORD', connected: true },
        { type: 'TOGGLE_PSU_SWITCH', on: true },
        { type: 'TOGGLE_ATX_24PIN', connected: true },
        { type: 'TOGGLE_EPS_CPU', connected: true },
        { type: 'TOGGLE_FPANEL_POWER_SW', connected: true },
        { type: 'TOGGLE_CPU_FAN', connected: true },
        { type: 'POWER_ON' },
      ]);
      expect(am3NoGpu.postResult.ledStatus.vga).toBe(true);
      expect(['no_graphics_device', 'no_video_outputs']).toContain(
        am3NoGpu.postResult.errorCode,
      );
    });

    it('handles monitor signal routing, input mismatch, and USB keyboard requirement', () => {
      const moboWithDgpu = dispatchAll(createWorkingRigState(), [
        { type: 'SET_MONITOR_CABLE', target: 'mobo', port: 'HDMI' },
        { type: 'POWER_ON' },
      ]);
      expect(moboWithDgpu.postResult.ok).toBe(true);
      expect(moboWithDgpu.postResult.videoSignal.hasSignal).toBe(false);
      expect(moboWithDgpu.screenPhase).toBe('no_signal');

      const wrongInput = dispatchAll(createWorkingRigState(), [
        { type: 'SET_MONITOR_INPUT', inputSource: 'DisplayPort' },
        { type: 'POWER_ON' },
      ]);
      expect(wrongInput.postResult.ok).toBe(true);
      expect(wrongInput.postResult.videoSignal.hasSignal).toBe(false);
      expect(wrongInput.postResult.videoSignal.reasonRu).toContain('DisplayPort');
      expect(wrongInput.screenPhase).toBe('no_signal');

      // Disconnected USB keyboard, USB mouse, and Ethernet boot to os_desktop with structured OS issues and recover live on hot-plug!
      const noKb = powerOnAndContinue(
        rigReducer(createWorkingRigState(), { type: 'TOGGLE_USB_KEYBOARD', connected: false }),
      );
      expect(noKb.screenPhase).toBe('os_desktop');
      expect(noKb.postResult.ok).toBe(true);
      expect(noKb.postResult.osIssues.map((i) => i.code)).toContain('no_keyboard');
      // Keyboard still blocks BIOS / Boot Menu entry from post_logo
      const noKbPost = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_USB_KEYBOARD', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(rigReducer(noKbPost, { type: 'ENTER_BIOS' }).screenPhase).toBe('post_logo');
      expect(rigReducer(noKbPost, { type: 'ENTER_BOOT_MENU' }).screenPhase).toBe('post_logo');
      const kbRecovered = rigReducer(noKb, { type: 'TOGGLE_USB_KEYBOARD', connected: true });
      expect(kbRecovered.postResult.osIssues).toEqual([]);

      const noMouse = powerOnAndContinue(
        rigReducer(createWorkingRigState(), { type: 'TOGGLE_USB_MOUSE', connected: false }),
      );
      expect(noMouse.screenPhase).toBe('os_desktop');
      expect(noMouse.postResult.osIssues.map((i) => i.code)).toContain('no_mouse');
      const mouseRecovered = rigReducer(noMouse, { type: 'TOGGLE_USB_MOUSE', connected: true });
      expect(mouseRecovered.postResult.osIssues).toEqual([]);

      const noEth = powerOnAndContinue(
        rigReducer(createWorkingRigState(), { type: 'TOGGLE_ETHERNET', connected: false }),
      );
      expect(noEth.screenPhase).toBe('os_desktop');
      expect(noEth.postResult.osIssues.map((i) => i.code)).toContain('no_internet');
      const ethRecovered = rigReducer(noEth, { type: 'TOGGLE_ETHERNET', connected: true });
      expect(ethRecovered.postResult.osIssues).toEqual([]);

      // Missing CR2032 CMOS battery resets BIOS date to 01.01.2000 and flags rtc_time_error in OS
      const noCmos = powerOnAndContinue(
        rigReducer(createWorkingRigState(), { type: 'TOGGLE_CMOS_BATTERY', installed: false }),
      );
      expect(noCmos.screenPhase).toBe('os_desktop');
      expect(noCmos.postResult.rtcReset).toBe(true);
      expect(noCmos.postResult.osIssues.map((i) => i.code)).toContain('rtc_time_error');
      expect(getBiosMainData(noCmos).systemDateTimeRu).toContain('01.01.2000');

      // Missing thermal paste -> 94°C overheat in OS & BIOS; unmounted cooler -> post_error 'cooler_unmounted' (99°C); unseated CPU -> POST '00'
      const noPaste = powerOnAndContinue(
        dispatchAll(createWorkingRigState(), [
          { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
          { type: 'TOGGLE_THERMAL_PASTE', applied: false },
          { type: 'TOGGLE_COOLER_MOUNTED', mounted: true },
        ]),
      );
      expect(noPaste.screenPhase).toBe('os_desktop');
      expect(noPaste.postResult.cpuTempC).toBe(94);
      expect(noPaste.postResult.osIssues.map((i) => i.code)).toContain('cpu_overheat');

      const unmountedCooler = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
        { type: 'POWER_ON' },
      ]);
      expect(unmountedCooler.screenPhase).toBe('post_error');
      expect(unmountedCooler.postResult.errorCode).toBe('cooler_unmounted');
      expect(unmountedCooler.postResult.cpuTempC).toBe(99);
      expect(rigReducer(unmountedCooler, { type: 'ENTER_BIOS', activeTab: 'monitor' }).screenPhase).toBe('bios');

      const unseatedCpu = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
        { type: 'TOGGLE_CPU_SEATED', seated: false },
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: true },
        { type: 'POWER_ON' },
      ]);
      expect(unseatedCpu.postResult.ledStatus.cpu).toBe(true);
      expect(unseatedCpu.postResult.errorCode).toBe('cpu_unseated');
      expect(getPostCardSnapshot(unseatedCpu).code).toBe('00');
    });
  });

  describe('2. BIOS / UEFI', () => {
    it('hides SATA drives without SATA Power in BIOS Main/Boot and detects them once powered', () => {
      const noSataPower = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_SATA_POWER', instanceId: 'drive-1', connected: false },
        { type: 'POWER_ON' },
        { type: 'ENTER_BIOS', activeTab: 'main' },
      ]);

      expect(getDetectedDriveIds(noSataPower)).toEqual(['drive-2']);
      const mainBefore = getBiosMainData(noSataPower);
      const sata1Before = mainBefore.storagePorts.find((p) => p.slotLabel === 'SATA1');
      expect(sata1Before?.detected).toBe(false);
      expect(sata1Before?.statusTextRu).toBe('[Не обнаружен]');
      expect(sata1Before?.diagnosticNoteRu).toBeNull();
      expect(sata1Before?.sataDataConnected).toBe(true);
      expect(sata1Before?.sataPowerConnected).toBe(false);
      expect(getBiosBootTargets(noSataPower).map((t) => t.id)).not.toContain('drive-1');

      // Power off, connect SATA power, reboot into BIOS
      const powered = dispatchAll(noSataPower, [
        { type: 'POWER_OFF' },
        { type: 'TOGGLE_SATA_POWER', instanceId: 'drive-1', connected: true },
        { type: 'POWER_ON' },
        { type: 'ENTER_BIOS', activeTab: 'main' },
      ]);
      expect(getDetectedDriveIds(powered)).toEqual(['drive-1', 'drive-2']);
      const mainAfter = getBiosMainData(powered);
      const sata1After = mainAfter.storagePorts.find((p) => p.slotLabel === 'SATA1');
      expect(sata1After?.detected).toBe(true);
      expect(sata1After?.statusTextRu).toContain('Crucial MX500');
      expect(sata1After?.storageInterfaceLabel).toBe('2.5" SATA SSD');
      const sata2After = mainAfter.storagePorts.find((p) => p.slotLabel === 'SATA2');
      expect(sata2After?.storageInterfaceLabel).toBe('3.5" SATA HDD');
      expect(getBiosBootTargets(powered).map((t) => t.id)).toContain('drive-1');
    });

    it('shows elevated CPU temperature (91°C) in H/W Monitor when cooler is undersized', () => {
      const hotRig = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_CPU', cpuId: 'cpu-i5-13600k' }, // 125W
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
        { type: 'TOGGLE_THERMAL_PASTE', applied: true },
        { type: 'INSTALL_COOLER', coolerId: 'cooler-intel-rm1' }, // 65W
        { type: 'TOGGLE_CPU_FAN', connected: true },
        { type: 'POWER_ON' },
        { type: 'ENTER_BIOS', activeTab: 'monitor' },
      ]);

      const hw = getBiosHwMonitorData(hotRig);
      expect(hw.cpuTempC).toBe(91);
      expect(hw.cpuOverheating).toBe(true);
      expect(hw.cpuFanRpm).toBe(1250);
    });

    it('commits pendingBootOrder on Save & Exit and discards changes on Discard & Exit', () => {
      const twoDrives = dispatchAll(createWorkingRigState(), [
        { type: 'POWER_ON' },
        { type: 'ENTER_BIOS', activeTab: 'boot' },
      ]);

      expect(twoDrives.bootOrder).toEqual(['drive-1', 'drive-2']);

      // Move drive-2 up in pendingBootOrder then discard
      const movedAndDiscarded = dispatchAll(twoDrives, [
        { type: 'MOVE_BIOS_BOOT_OPTION', index: 1, direction: 'up' },
        { type: 'BIOS_DISCARD_AND_EXIT' },
      ]);
      expect(movedAndDiscarded.screenPhase).toBe('post_logo');
      expect(movedAndDiscarded.bootOrder).toEqual(['drive-1', 'drive-2']);

      // Re-enter BIOS, move drive-2 up, and Save & Exit
      const movedAndSaved = dispatchAll(movedAndDiscarded, [
        { type: 'ENTER_BIOS', activeTab: 'boot' },
        { type: 'MOVE_BIOS_BOOT_OPTION', index: 1, direction: 'up' },
        { type: 'BIOS_SAVE_AND_EXIT' },
      ]);
      expect(movedAndSaved.screenPhase).toBe('post_logo');
      expect(movedAndSaved.bootOrder).toEqual(['drive-2', 'drive-1']);
    });
  });

  describe('3. OS Boot & OS Installer', () => {
    it('enters boot_error when no bootable OS exists', () => {
      const noOs = dispatchAll(createWorkingRigState(), [
        { type: 'REMOVE_STORAGE', instanceId: 'drive-1' },
        { type: 'INSTALL_STORAGE', storageId: 'ssd-sata-mx500-500', hasOs: false },
        { type: 'POWER_ON' },
        { type: 'CONTINUE_BOOT' },
      ]);
      expect(noOs.screenPhase).toBe('boot_error');
      expect(noOs.postResult.ledStatus.boot).toBe(true);
    });

    it('completes the full USB OS installation wizard and promotes installed drive without USB loop', () => {
      const cleanRig = dispatchAll(createWorkingRigState(), [
        { type: 'REMOVE_STORAGE', instanceId: 'drive-1' },
        { type: 'REMOVE_STORAGE', instanceId: 'drive-2' },
        { type: 'INSTALL_STORAGE', storageId: 'ssd-m2-970evo-500', hasOs: false },
        { type: 'TOGGLE_BOOTABLE_USB', connected: true },
        { type: 'POWER_ON' },
        { type: 'ENTER_BIOS', activeTab: 'boot' },
        { type: 'MOVE_BIOS_BOOT_OPTION', index: 1, direction: 'up' }, // bootable_usb first
        { type: 'BIOS_SAVE_AND_EXIT' },
        { type: 'CONTINUE_BOOT' },
      ]);

      expect(cleanRig.screenPhase).toBe('os_installer');
      expect(cleanRig.osInstaller.step).toBe('language');

      // Step 1 -> 2 (edition)
      const stepEdition = rigReducer(cleanRig, { type: 'OS_INSTALL_NEXT' });
      expect(stepEdition.osInstaller.step).toBe('edition');

      // License checkbox guard
      const blockedLicense = rigReducer(stepEdition, { type: 'OS_INSTALL_NEXT' });
      expect(blockedLicense.osInstaller.step).toBe('edition');
      expect(blockedLicense.lastNoticeRu).toBeTruthy();

      const stepPartition = dispatchAll(stepEdition, [
        { type: 'OS_INSTALL_SET_LICENSE', accepted: true },
        { type: 'OS_INSTALL_NEXT' },
      ]);
      expect(stepPartition.osInstaller.step).toBe('partition');

      // Format guard
      const blockedFormat = dispatchAll(stepPartition, [
        { type: 'OS_INSTALL_SELECT_DRIVE', instanceId: 'drive-1' },
        { type: 'OS_INSTALL_START' },
      ]);
      expect(blockedFormat.osInstaller.step).toBe('partition');
      expect(blockedFormat.lastNoticeRu).toBeTruthy();

      const finished = dispatchAll(blockedFormat, [
        { type: 'OS_INSTALL_FORMAT_DRIVE' },
        { type: 'OS_INSTALL_START' },
        { type: 'OS_INSTALL_FINISH_REBOOT' },
      ]);

      expect(finished.screenPhase).toBe('os_desktop');
      expect(finished.drives[0]?.hasOs).toBe(true);
      expect(finished.bootOrder[0]).toBe('drive-1');

      // Subsequent reboot still lands on os_desktop even with USB connected
      const rebooted = dispatchAll(finished, [
        { type: 'RESTART' },
        { type: 'CONTINUE_BOOT' },
      ]);
      expect(rebooted.screenPhase).toBe('os_desktop');
    });

    it('supports full 5-step OS installer with Step 5 OOBE (OS edition, hostname, user, static IP) and persists config', () => {
      const started = dispatchAll(createWorkingRigState(), [
        { type: 'REMOVE_STORAGE', instanceId: 'drive-1' },
        { type: 'INSTALL_STORAGE', storageId: 'ssd-m2-970evo-500', hasOs: false },
        { type: 'TOGGLE_BOOTABLE_USB', connected: true },
        { type: 'POWER_ON' },
        { type: 'ENTER_BOOT_MENU' },
        { type: 'SELECT_BOOT_MENU_DEVICE', deviceId: 'bootable_usb' },
        {
          type: 'OS_INSTALL_UPDATE_CONFIG',
          patch: {
            osEdition: 'alt_linux_workstation',
            languageRu: 'Русский (Россия)',
            keyboardLayoutRu: 'Русская / США (QWERTY)',
          },
        },
        { type: 'OS_INSTALL_NEXT' },
        { type: 'OS_INSTALL_SET_LICENSE', accepted: true },
        { type: 'OS_INSTALL_NEXT' },
        { type: 'OS_INSTALL_SELECT_DRIVE', instanceId: 'drive-1' },
        { type: 'OS_INSTALL_FORMAT_DRIVE' },
        { type: 'OS_INSTALL_START' },
      ]);
      expect(started.osInstaller.step).toBe('installing');

      // Step 4 -> Step 5 (oobe_complete)
      const oobe = rigReducer(started, { type: 'OS_INSTALL_NEXT' });
      expect(oobe.osInstaller.step).toBe('oobe_complete');

      // Guard invalid static IP
      const badIp = dispatchAll(oobe, [
        {
          type: 'OS_INSTALL_UPDATE_CONFIG',
          patch: {
            hostname: 'WS-EXAM-07',
            username: 'exam_user',
            networkMode: 'static',
            ipAddress: '999.168.1.5',
          },
        },
        { type: 'OS_INSTALL_FINISH_REBOOT' },
      ]);
      expect(badIp.screenPhase).toBe('os_installer');
      expect(badIp.lastNoticeRu).toContain('IPv4');

      // Valid static IP completes OOBE and persists config on os_desktop
      const done = dispatchAll(badIp, [
        {
          type: 'OS_INSTALL_UPDATE_CONFIG',
          patch: {
            ipAddress: '192.168.50.14',
            subnetMask: '255.255.255.0',
            gateway: '192.168.50.1',
          },
        },
        { type: 'OS_INSTALL_FINISH_REBOOT' },
      ]);
      expect(done.screenPhase).toBe('os_desktop');
      expect(done.installedOsConfig.osEdition).toBe('alt_linux_workstation');
      expect(done.installedOsConfig.osEditionLabelRu).toContain('Альт Линукс');
      expect(done.installedOsConfig.hostname).toBe('WS-EXAM-07');
      expect(done.installedOsConfig.username).toBe('exam_user');
      expect(done.installedOsConfig.networkMode).toBe('static');
      expect(done.installedOsConfig.ipAddress).toBe('192.168.50.14');
    });

    it('supports one-time Boot Menu (F12) launch without modifying saved bootOrder', () => {
      const state = dispatchAll(createWorkingRigState(), [
        { type: 'TOGGLE_BOOTABLE_USB', connected: true },
        { type: 'POWER_ON' },
      ]);
      const savedOrderBefore = [...state.bootOrder];

      const viaBootMenu = dispatchAll(state, [
        { type: 'ENTER_BOOT_MENU' },
        { type: 'SELECT_BOOT_MENU_DEVICE', deviceId: 'bootable_usb' },
      ]);
      expect(viaBootMenu.screenPhase).toBe('os_installer');
      expect(viaBootMenu.bootOrder).toEqual(savedOrderBefore);
    });
  });

  describe('4. Power-On Safety Guard & Cleanup Invariants', () => {
    it('blocks internal component and cable mutations while powerState is on', () => {
      const running = rigReducer(createWorkingRigState(), { type: 'POWER_ON' });
      expect(running.powerState).toBe('on');

      const blockedActions: RigAction[] = [
        { type: 'INSTALL_CPU', cpuId: 'cpu-i5-13400' },
        { type: 'INSTALL_GPU', gpuId: null },
        { type: 'REMOVE_RAM', slotIndex: 1 },
        { type: 'TOGGLE_EPS_CPU', connected: false },
        { type: 'TOGGLE_SATA_POWER', instanceId: 'drive-1', connected: false },
        { type: 'TOGGLE_CMOS_BATTERY', installed: false },
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
        { type: 'TOGGLE_CPU_SEATED', seated: false },
        { type: 'TOGGLE_THERMAL_PASTE', applied: false },
      ];

      // Repeated blocked internal actions while PC is ON must increment noticePulseId (1 -> 2 -> 3) every time
      let pulsed = running;
      expect(pulsed.noticePulseId ?? 0).toBe(0);
      const repeatedAttempts: RigAction[] = [
        { type: 'INSTALL_GPU', gpuId: null },
        { type: 'TOGGLE_ATX_24PIN', connected: false },
        { type: 'INSTALL_RAM', ramId: 'ram-ddr4-8g-3200' },
      ];
      repeatedAttempts.forEach((action, idx) => {
        pulsed = rigReducer(pulsed, action);
        expect(pulsed.lastNoticeRu).toContain('Сначала выключите ПК');
        expect(pulsed.noticePulseId).toBe(idx + 1);
      });

      for (const action of blockedActions) {
        const next = rigReducer(running, action);
        expect(next.lastNoticeRu).toContain('Сначала выключите ПК');
        expect(next.cpuId).toBe(running.cpuId);
        expect(next.gpuId).toBe(running.gpuId);
        expect(next.ramSticks).toEqual(running.ramSticks);
        expect(next.cables.epsCpuPower).toBe(true);
      }
    });

    it('immediately turns PC off when PSU switch, AC cord, or Power Off is triggered', () => {
      const running = powerOnAndContinue(createWorkingRigState());
      expect(running.powerState).toBe('on');
      expect(running.screenPhase).toBe('os_desktop');

      const offBySwitch = rigReducer(running, { type: 'TOGGLE_PSU_SWITCH', on: false });
      expect(offBySwitch.powerState).toBe('off');
      expect(offBySwitch.screenPhase).toBe('off');

      const offByAc = rigReducer(running, { type: 'TOGGLE_AC_CORD', connected: false });
      expect(offByAc.powerState).toBe('off');
      expect(offByAc.screenPhase).toBe('off');

      const offByBtn = rigReducer(running, { type: 'POWER_OFF' });
      expect(offByBtn.powerState).toBe('off');
      expect(offByBtn.screenPhase).toBe('off');
    });

    it('cleans up incompatible parts on motherboard swap, GPU removal, and drive removal', () => {
      // Working rig: LGA1700 + i5-12400F + DDR4 + M.2/SATA
      const withM2 = dispatchAll(createWorkingRigState(), [
        { type: 'INSTALL_STORAGE', storageId: 'ssd-m2-nv2-250', hasOs: false },
      ]);

      // Swap to H61 (LGA1155, DDR3, 0 M.2) -> ejects CPU, Intel RM1-incompatible? (SE-224-XTS supports LGA1155), DDR4 sticks, M.2 drive
      const swappedToH61 = rigReducer(withM2, {
        type: 'INSTALL_MOTHERBOARD',
        motherboardId: 'mb-asus-p8h61-m-lx3',
      });
      expect(swappedToH61.cpuId).toBeNull();
      expect(swappedToH61.ramSticks).toEqual([]);
      expect(swappedToH61.drives.length).toBe(2); // both SATA1 SSD and SATA2 HDD remain; M.2 ejected
      expect(swappedToH61.bootOrder).toEqual(['drive-1', 'drive-2']);
      expect(swappedToH61.lastNoticeRu).toContain('Несовместимые узлы сняты');

      // Remove GPU -> clears gpuPowerConnected and GPU monitor cable
      const gpuRemoved = rigReducer(createWorkingRigState(), {
        type: 'INSTALL_GPU',
        gpuId: null,
      });
      expect(gpuRemoved.cables.gpuPowerConnected).toBe(false);
      expect(gpuRemoved.cables.monitorCable).toEqual({ target: 'none', port: null });

      // Remove drives -> cleans bootOrder & pendingBootOrder
      const driveRemoved = dispatchAll(createWorkingRigState(), [
        { type: 'REMOVE_STORAGE', instanceId: 'drive-1' },
        { type: 'REMOVE_STORAGE', instanceId: 'drive-2' },
      ]);
      expect(driveRemoved.drives).toEqual([]);
      expect(driveRemoved.bootOrder).toEqual([]);
      expect(driveRemoved.bios.pendingBootOrder).toEqual([]);
    });
  });

  describe('5. All 37 Fault Scenarios, Randomized Builds, Hints & Repair Verification', () => {
    const repairFlows: Record<
      FaultId,
      {
        checkSymptom: (faultRig: RigState) => void;
        repair: (faultRig: RigState) => RigState;
      }
    > = {
      sata_no_power: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
          expect(getDetectedDriveIds(booted)).toEqual([]);
        },
        repair: (rig) =>
          rigReducer(rig, {
            type: 'TOGGLE_SATA_POWER',
            instanceId: rig.drives[0]!.instanceId,
            connected: true,
          }),
      },
      sata_no_data: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
          expect(getDetectedDriveIds(booted)).toEqual([]);
        },
        repair: (rig) =>
          rigReducer(rig, {
            type: 'TOGGLE_SATA_DATA',
            instanceId: rig.drives[0]!.instanceId,
            connected: true,
          }),
      },
      sata_both_disconnected: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
          expect(getDetectedDriveIds(booted)).toEqual([]);
          const halfFixed = rigReducer(rig, {
            type: 'TOGGLE_SATA_DATA',
            instanceId: rig.drives[0]!.instanceId,
            connected: true,
          });
          expect(isFaultConditionFixed(halfFixed)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            {
              type: 'TOGGLE_SATA_DATA',
              instanceId: rig.drives[0]!.instanceId,
              connected: true,
            },
            {
              type: 'TOGGLE_SATA_POWER',
              instanceId: rig.drives[0]!.instanceId,
              connected: true,
            },
          ]),
      },
      hdd_no_power: {
        checkSymptom: (rig) => {
          const osHdd = rig.drives.find((d) => d.hasOs)!;
          expect(getStorageById(osHdd.storageId)?.interface).toBe('SATA_35_HDD');
          expect(osHdd.sataPowerConnected).toBe(false);
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
          expect(getDetectedDriveIds(booted)).not.toContain(osHdd.instanceId);
        },
        repair: (rig) => {
          const osHdd = rig.drives.find((d) => d.hasOs)!;
          return rigReducer(rig, {
            type: 'TOGGLE_SATA_POWER',
            instanceId: osHdd.instanceId,
            connected: true,
          });
        },
      },
      hdd_no_data: {
        checkSymptom: (rig) => {
          const osHdd = rig.drives.find((d) => d.hasOs)!;
          expect(getStorageById(osHdd.storageId)?.interface).toBe('SATA_35_HDD');
          expect(osHdd.sataDataConnected).toBe(false);
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
          expect(getDetectedDriveIds(booted)).not.toContain(osHdd.instanceId);
        },
        repair: (rig) => {
          const osHdd = rig.drives.find((d) => d.hasOs)!;
          return rigReducer(rig, {
            type: 'TOGGLE_SATA_DATA',
            instanceId: osHdd.instanceId,
            connected: true,
          });
        },
      },
      monitor_on_mobo_with_dgpu: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) =>
          rigReducer(rig, {
            type: 'SET_MONITOR_CABLE',
            target: 'gpu',
            port: rig.monitor.inputSource,
          }),
      },
      igpu_no_dgpu_cable_unplugged: {
        checkSymptom: (rig) => {
          expect(rig.gpuId).toBeNull();
          expect(getCpuById(rig.cpuId)?.integratedGraphics).toBeTruthy();
          expect(rig.cables.monitorCable.target).toBe('none');
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) => {
          const mb = getMotherboardById(rig.motherboardId)!;
          const port = mb.onboardVideoOutputs.includes(rig.monitor.inputSource)
            ? rig.monitor.inputSource
            : mb.onboardVideoOutputs[0]!;
          return dispatchAll(rig, [
            { type: 'SET_MONITOR_CABLE', target: 'mobo', port },
            { type: 'SET_MONITOR_INPUT', inputSource: port },
          ]);
        },
      },
      igpu_no_dgpu_wrong_input: {
        checkSymptom: (rig) => {
          expect(rig.gpuId).toBeNull();
          expect(getCpuById(rig.cpuId)?.integratedGraphics).toBeTruthy();
          expect(rig.cables.monitorCable.target).toBe('mobo');
          expect(rig.monitor.inputSource).not.toBe(rig.cables.monitorCable.port);
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) =>
          rigReducer(rig, {
            type: 'SET_MONITOR_INPUT',
            inputSource: rig.cables.monitorCable.port!,
          }),
      },
      psu_switch_off: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('off');
          expect(on.postResult.errorCode).toBe('psu_switch_off');
          expect(on.lastNoticeRu).not.toContain('тумблер');
        },
        repair: (rig) => rigReducer(rig, { type: 'TOGGLE_PSU_SWITCH', on: true }),
      },
      ac_cord_unplugged: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('off');
          expect(on.postResult.hasStandbyPower).toBe(false);
          expect(on.postResult.errorCode).toBe('no_ac_power');
          expect(on.lastNoticeRu).not.toContain('220В');
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_AC_CORD', connected: true }),
      },
      psu_off_and_ac_unplugged: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('off');
          expect(on.postResult.hasStandbyPower).toBe(false);
          expect(on.postResult.errorCode).toBe('no_ac_power');
          const onlyAc = rigReducer(rig, { type: 'TOGGLE_AC_CORD', connected: true });
          expect(isFaultConditionFixed(onlyAc)).toBe(false);
          const stillOff = rigReducer(onlyAc, { type: 'POWER_ON' });
          expect(stillOff.powerState).toBe('off');
          expect(stillOff.postResult.errorCode).toBe('psu_switch_off');
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_AC_CORD', connected: true },
            { type: 'TOGGLE_PSU_SWITCH', on: true },
          ]),
      },
      missing_atx_24pin: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('off');
          expect(on.postResult.hasStandbyPower).toBe(false);
          expect(on.postResult.errorCode).toBe('missing_atx_24pin');
          expect(on.lastNoticeRu).not.toContain('ATX 24-pin');
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_ATX_24PIN', connected: true }),
      },
      missing_cpu_power: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ledStatus.cpu).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) => rigReducer(rig, { type: 'TOGGLE_EPS_CPU', connected: true }),
      },
      both_atx_and_eps_disconnected: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('off');
          expect(on.postResult.hasStandbyPower).toBe(false);
          expect(on.postResult.errorCode).toBe('missing_atx_24pin');
          const onlyAtx = dispatchAll(rig, [
            { type: 'TOGGLE_ATX_24PIN', connected: true },
            { type: 'POWER_ON' },
          ]);
          expect(onlyAtx.postResult.ledStatus.cpu).toBe(true);
          expect(onlyAtx.postResult.errorCode).toBe('missing_cpu_power');
          expect(getPostCardSnapshot(onlyAtx).code).toBe('00');
          expect(isFaultConditionFixed(onlyAtx)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_ATX_24PIN', connected: true },
            { type: 'TOGGLE_EPS_CPU', connected: true },
          ]),
      },
      missing_gpu_power: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ledStatus.vga).toBe(true);
          expect(on.postResult.errorCode).toBe('missing_gpu_power');
          expect(on.postResult.videoSignal.hasSignal).toBe(true);
          expect(on.screenPhase).toBe('post_error');
          expect(on.postResult.errorMessageRu).toContain(
            'PLEASE POWER DOWN AND CONNECT THE PCIe POWER CABLE(S) FOR THIS GRAPHICS CARD.',
          );
          expect(getPostCardSnapshot(on).code).toBe('d6');

          const mb = on.motherboardId
            ? getMotherboardById(on.motherboardId)
            : undefined;
          const onboardPort = mb?.onboardVideoOutputs[0];
          if (onboardPort) {
            const moboCable = dispatchAll(on, [
              { type: 'SET_MONITOR_CABLE', target: 'mobo', port: onboardPort },
              { type: 'SET_MONITOR_INPUT', inputSource: onboardPort },
            ]);
            expect(moboCable.screenPhase).toBe('no_signal');
          } else {
            const rejectedMobo = rigReducer(on, {
              type: 'SET_MONITOR_CABLE',
              target: 'mobo',
              port: 'HDMI',
            });
            expect(rejectedMobo.cables.monitorCable.target).toBe('gpu');
            expect(rejectedMobo.screenPhase).toBe('post_error');
          }

          const noCable = rigReducer(on, {
            type: 'SET_MONITOR_CABLE',
            target: 'none',
            port: null,
          });
          expect(noCable.screenPhase).toBe('no_signal');
        },
        repair: (rig) => rigReducer(rig, { type: 'TOGGLE_GPU_POWER', connected: true }),
      },
      gpu_unseated: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ledStatus.vga).toBe(true);
          expect(on.postResult.errorCode).toBe('gpu_unseated');
          expect(on.screenPhase).toBe('no_signal');
          expect(getPostCardSnapshot(on).code).toBe('d6');
        },
        repair: (rig) => rigReducer(rig, { type: 'TOGGLE_GPU_SEATED', seated: true }),
      },
      gpu_unseated_and_no_power: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ledStatus.vga).toBe(true);
          expect(on.postResult.errorCode).toBe('gpu_unseated');
          expect(on.screenPhase).toBe('no_signal');
          expect(getPostCardSnapshot(on).code).toBe('d6');
          const onlySeated = dispatchAll(rig, [
            { type: 'TOGGLE_GPU_SEATED', seated: true },
            { type: 'POWER_ON' },
          ]);
          expect(onlySeated.postResult.errorCode).toBe('missing_gpu_power');
          expect(onlySeated.screenPhase).toBe('post_error');
          expect(isFaultConditionFixed(onlySeated)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_GPU_SEATED', seated: true },
            { type: 'TOGGLE_GPU_POWER', connected: true },
          ]),
      },
      ram_unseated: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ledStatus.dram).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) => {
          const unseated = rig.ramSticks.find((s) => !s.seated)!;
          return rigReducer(rig, {
            type: 'TOGGLE_RAM_SEATED',
            slotIndex: unseated.slotIndex,
            seated: true,
          });
        },
      },
      missing_fpanel_power_sw: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('off');
          expect(on.postResult.hasStandbyPower).toBe(true);
          expect(on.postResult.errorCode).toBe('missing_fpanel_power_sw');
          expect(on.lastNoticeRu).not.toContain('PWR_SW');
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_FPANEL_POWER_SW', connected: true }),
      },
      cpu_fan_disconnected: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.screenPhase).toBe('post_error');
          expect(on.postResult.errorCode).toBe('cpu_fan_disconnected');
        },
        repair: (rig) => rigReducer(rig, { type: 'TOGGLE_CPU_FAN', connected: true }),
      },
      cpu_unseated: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ledStatus.cpu).toBe(true);
          expect(on.postResult.errorCode).toBe('cpu_unseated');
          expect(getPostCardSnapshot(on).code).toBe('00');
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
            { type: 'TOGGLE_CPU_SEATED', seated: true },
            { type: 'TOGGLE_COOLER_MOUNTED', mounted: true },
          ]),
      },
      cooler_unmounted: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.screenPhase).toBe('post_error');
          expect(on.postResult.errorCode).toBe('cooler_unmounted');
          expect(on.postResult.cpuTempC).toBe(99);
          expect(getPostCardSnapshot(on).code).toBe('F2');
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_COOLER_MOUNTED', mounted: true }),
      },
      missing_thermal_paste: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          expect(booted.postResult.cpuTempC).toBe(94);
          expect(booted.postResult.osIssues.map((i) => i.code)).toContain('cpu_overheat');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
            { type: 'TOGGLE_THERMAL_PASTE', applied: true },
            { type: 'TOGGLE_COOLER_MOUNTED', mounted: true },
          ]),
      },
      underpowered_cooler_overheat: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          expect(booted.postResult.cpuTempC).toBe(91);
          expect(booted.postResult.osIssues.map((i) => i.code)).toContain('cpu_overheat');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) => {
          const mb = getMotherboardById(rig.motherboardId)!;
          const cpu = getCpuById(rig.cpuId)!;
          const strongCooler = COOLERS.find(
            (c) =>
              checkCoolerCompatibility(c, mb, cpu).compatible &&
              c.maxTdpWatts >= cpu.tdpWatts,
          )!;
          return rigReducer(rig, {
            type: 'INSTALL_COOLER',
            coolerId: strongCooler.id,
          });
        },
      },
      cmos_battery_missing: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          expect(booted.postResult.rtcReset).toBe(true);
          expect(booted.postResult.osIssues.map((i) => i.code)).toContain('rtc_time_error');
          expect(getBiosMainData(booted).systemDateTimeRu).toContain('01.01.2000');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_CMOS_BATTERY', installed: true }),
      },
      ethernet_disconnected: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          expect(booted.postResult.osIssues.map((i) => i.code)).toContain('no_internet');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_ETHERNET', connected: true }),
      },
      usb_keyboard_disconnected: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          expect(booted.postResult.osIssues.map((i) => i.code)).toContain('no_keyboard');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_USB_KEYBOARD', connected: true }),
      },
      usb_mouse_disconnected: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          expect(booted.postResult.osIssues.map((i) => i.code)).toContain('no_mouse');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_USB_MOUSE', connected: true }),
      },
      usb_keyboard_and_mouse_disconnected: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          const codes = booted.postResult.osIssues.map((i) => i.code);
          expect(codes).toContain('no_keyboard');
          expect(codes).toContain('no_mouse');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_USB_KEYBOARD', connected: true },
            { type: 'TOGGLE_USB_MOUSE', connected: true },
          ]),
      },
      ethernet_and_usb_mouse_disconnected: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          const codes = booted.postResult.osIssues.map((i) => i.code);
          expect(codes).toContain('no_internet');
          expect(codes).toContain('no_mouse');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_ETHERNET', connected: true },
            { type: 'TOGGLE_USB_MOUSE', connected: true },
          ]),
      },
      ethernet_and_cmos_missing: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('os_desktop');
          const codes = booted.postResult.osIssues.map((i) => i.code);
          expect(codes).toContain('no_internet');
          expect(codes).toContain('rtc_time_error');
          expect(isFaultResolved(booted)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_ETHERNET', connected: true },
            { type: 'TOGGLE_CMOS_BATTERY', installed: true },
          ]),
      },
      wrong_boot_order: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'POWER_ON' },
            { type: 'ENTER_BIOS', activeTab: 'boot' },
            { type: 'MOVE_BIOS_BOOT_OPTION', index: 1, direction: 'up' },
            { type: 'BIOS_SAVE_AND_EXIT' },
          ]),
      },
      monitor_wrong_input: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) =>
          rigReducer(rig, {
            type: 'SET_MONITOR_INPUT',
            inputSource: rig.cables.monitorCable.port!,
          }),
      },
      monitor_off_and_wrong_input: {
        checkSymptom: (rig) => {
          expect(rig.gpuId).toBeTruthy();
          expect(rig.cables.monitorCable.target).toBe('gpu');
          expect(['HDMI', 'DisplayPort']).toContain(rig.cables.monitorCable.port);
          expect(rig.monitor.powerOn).toBe(false);
          expect(rig.monitor.inputSource).not.toBe(rig.cables.monitorCable.port);

          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('off');

          // Turning monitor ON alone still produces no_signal because input is mismatched
          const onlyPowerOn = rigReducer(on, { type: 'TOGGLE_MONITOR_POWER', powerOn: true });
          expect(onlyPowerOn.screenPhase).toBe('no_signal');
          expect(isFaultConditionFixed(onlyPowerOn)).toBe(false);

          // Switching input alone while monitor is OFF keeps screen off
          const onlyInputFixed = rigReducer(on, {
            type: 'SET_MONITOR_INPUT',
            inputSource: rig.cables.monitorCable.port!,
          });
          expect(onlyInputFixed.screenPhase).toBe('off');
          expect(isFaultConditionFixed(onlyInputFixed)).toBe(false);
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'TOGGLE_MONITOR_POWER', powerOn: true },
            {
              type: 'SET_MONITOR_INPUT',
              inputSource: rig.cables.monitorCable.port!,
            },
          ]),
      },
      monitor_power_off: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.powerState).toBe('on');
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('off');
        },
        repair: (rig) =>
          rigReducer(rig, { type: 'TOGGLE_MONITOR_POWER', powerOn: true }),
      },
      monitor_cable_disconnected: {
        checkSymptom: (rig) => {
          const on = rigReducer(rig, { type: 'POWER_ON' });
          expect(on.postResult.ok).toBe(true);
          expect(on.screenPhase).toBe('no_signal');
        },
        repair: (rig) => {
          const gpu = getGpuById(rig.gpuId);
          const mb = getMotherboardById(rig.motherboardId);
          const target = gpu ? 'gpu' : 'mobo';
          const ports: MonitorInput[] = gpu
            ? [...gpu.videoOutputs]
            : [...(mb?.onboardVideoOutputs ?? [])];
          const port = ports.includes(rig.monitor.inputSource)
            ? rig.monitor.inputSource
            : ports[0]!;
          return dispatchAll(rig, [
            { type: 'SET_MONITOR_CABLE', target, port },
            { type: 'SET_MONITOR_INPUT', inputSource: port },
          ]);
        },
      },
      no_os_installed: {
        checkSymptom: (rig) => {
          const booted = powerOnAndContinue(rig);
          expect(booted.screenPhase).toBe('boot_error');
        },
        repair: (rig) =>
          dispatchAll(rig, [
            { type: 'POWER_ON' },
            { type: 'ENTER_BOOT_MENU' },
            { type: 'SELECT_BOOT_MENU_DEVICE', deviceId: 'bootable_usb' },
            { type: 'OS_INSTALL_NEXT' },
            { type: 'OS_INSTALL_SET_LICENSE', accepted: true },
            { type: 'OS_INSTALL_NEXT' },
            { type: 'OS_INSTALL_SELECT_DRIVE', instanceId: 'drive-1' },
            { type: 'OS_INSTALL_FORMAT_DRIVE' },
            { type: 'OS_INSTALL_START' },
            { type: 'OS_INSTALL_NEXT' },
            { type: 'OS_INSTALL_FINISH_REBOOT' },
          ]),
      },
    };

    it('covers all 37 FaultId scenarios across randomized builds: symptom, Russian hint with theory, repair, and verified OS recovery', () => {
      expect(ALL_FAULT_IDS).toHaveLength(37);

      let seed = 424242;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      const seenMotherboards = new Set<string>();
      const seenSockets = new Set<string>();

      for (const faultId of ALL_FAULT_IDS) {
        const rig = generateFaultRig({ faultId, rng });
        expect(rig.mode).toBe('training');
        expect(rig.activeFaultId).toBe(faultId);
        expect(rig.isMysteryFault).toBe(false);
        expect(isFaultConditionFixed(rig)).toBe(false);
        expect(isFaultResolved(rig)).toBe(false);

        const mb = getMotherboardById(rig.motherboardId)!;
        seenMotherboards.add(mb.id);
        seenSockets.add(mb.socket);

        const hintBefore = getHint(rig);
        expect(hintBefore.titleRu.length).toBeGreaterThan(3);
        expect(hintBefore.symptomRu.length).toBeGreaterThan(5);
        expect(hintBefore.causeRu.length).toBeGreaterThan(5);
        expect(hintBefore.actionRu.length).toBeGreaterThan(5);
        expect(hintBefore.stepsRu.length).toBeGreaterThan(0);
        expect(hintBefore.theoryRu.length).toBeGreaterThan(20);
        expect(hintBefore.targetZone).toBeTruthy();

        const flow = repairFlows[faultId];
        flow.checkSymptom(rig);

        const repaired = flow.repair(rig);
        expect(isFaultConditionFixed(repaired)).toBe(true);

        let finalState = repaired;
        if (repaired.powerState === 'off') {
          const intermediateHint = getHint(repaired);
          expect(intermediateHint.titleRu).toContain('устранена');
          expect(intermediateHint.actionRu).toContain('Включить');
          finalState = powerOnAndContinue(repaired);
        } else if (repaired.screenPhase !== 'os_desktop') {
          const intermediateHint = getHint(repaired);
          expect(intermediateHint.titleRu).toContain('устранена');
          finalState =
            repaired.screenPhase === 'post_logo'
              ? rigReducer(repaired, { type: 'CONTINUE_BOOT' })
              : powerOnAndContinue(repaired);
        }

        expect(finalState.powerState).toBe('on');
        expect(finalState.screenPhase).toBe('os_desktop');
        expect(isFaultResolved(finalState)).toBe(true);

        const resolvedHint = getHint(finalState);
        expect(resolvedHint.titleRu).toContain('успешно устранена');
      }

      // Randomized builds actually vary across motherboards and sockets!
      expect(seenMotherboards.size).toBeGreaterThanOrEqual(8);
      expect(seenSockets.size).toBeGreaterThanOrEqual(5);
    });

    it('tracks isMysteryFault, hintUsedForCurrentFault, START_RANDOM_FAULT / pickRandomFaultId non-repetition, and random Free Build preset', () => {
      for (const excluded of ALL_FAULT_IDS) {
        const picked = pickRandomFaultId(excluded, () => 0);
        expect(picked).not.toBe(excluded);
        const generated = generateFaultRig({ excludeFaultId: excluded, rng: () => 0 });
        expect(generated.activeFaultId).not.toBe(excluded);
        expect(generated.isMysteryFault).toBe(true);
        expect(generated.hintUsedForCurrentFault).toBe(false);
      }

      const mystery = rigReducer(createWorkingRigState(), {
        type: 'START_FAULT_SCENARIO',
      });
      expect(mystery.isMysteryFault).toBe(true);
      expect(mystery.hintUsedForCurrentFault).toBe(false);

      const nextMystery = rigReducer(mystery, {
        type: 'START_RANDOM_FAULT',
        rng: () => 0,
      });
      expect(nextMystery.isMysteryFault).toBe(true);
      expect(nextMystery.activeFaultId).not.toBe(mystery.activeFaultId);

      const withHint = rigReducer(mystery, { type: 'TOGGLE_HINT', open: true });
      expect(withHint.hintUsedForCurrentFault).toBe(true);

      const randomPreset = rigReducer(createWorkingRigState(), {
        type: 'LOAD_PRESET',
        preset: 'random',
      });
      expect(randomPreset.mode).toBe('free');
      expect(randomPreset.activeFaultId).toBeNull();
      expect(randomPreset.isMysteryFault).toBe(false);
      expect(randomPreset.motherboardId).not.toBe('mb-msi-pro-b660m-a-d4');

      const freeNoCpuPower = rigReducer(createWorkingRigState(), {
        type: 'TOGGLE_EPS_CPU',
        connected: false,
      });
      const freeHint = getHint(freeNoCpuPower);
      expect(freeHint.targetZone).toBe('power_panel');
      expect(freeHint.causeRu).toContain('CPU_PWR');
    });
    it('computes accurate POST-card HEX codes and voltage rails across all hardware states', () => {
      const workingOff = createWorkingRigState();
      const offSnap = getPostCardSnapshot(workingOff);
      expect(offSnap.code).toBe('--');
      expect(offSnap.rails.sb3v3).toBe(true);
      expect(offSnap.rails.v12).toBe(false);

      const no24 = rigReducer(workingOff, { type: 'TOGGLE_ATX_24PIN', connected: false });
      expect(getPostCardSnapshot(no24).rails.sb3v3).toBe(false);

      const noEps = dispatchAll(workingOff, [
        { type: 'TOGGLE_EPS_CPU', connected: false },
        { type: 'POWER_ON' },
      ]);
      const epsSnap = getPostCardSnapshot(noEps);
      expect(epsSnap.code).toBe('00');
      expect(epsSnap.rails.rst).toBe(true);
      expect(epsSnap.rails.clk).toBe(false);

      const badRam = dispatchAll(workingOff, [
        { type: 'TOGGLE_RAM_SEATED', slotIndex: 1, seated: false },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(badRam).code).toBe('55');

      const badGpu = dispatchAll(workingOff, [
        { type: 'TOGGLE_GPU_SEATED', seated: false },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(badGpu).code).toBe('d6');

      const noFan = dispatchAll(workingOff, [
        { type: 'TOGGLE_CPU_FAN', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(noFan).code).toBe('F2');

      const unmounted = dispatchAll(workingOff, [
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(unmounted).code).toBe('F2');
      expect(
        getShortPostBeepLabelRu(
          unmounted.postResult.errorCode,
          unmounted.postResult.ok,
          unmounted.postResult.beepCodeRu,
        ),
      ).toBe('2 коротких');

      const unseatedCpu = dispatchAll(workingOff, [
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: false },
        { type: 'TOGGLE_CPU_SEATED', seated: false },
        { type: 'TOGGLE_COOLER_MOUNTED', mounted: true },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(unseatedCpu).code).toBe('00');

      const noKbd = dispatchAll(workingOff, [
        { type: 'TOGGLE_USB_KEYBOARD', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(noKbd).code).toBe('A2');
      expect(noKbd.postResult.osIssues.map((i) => i.code)).toContain('no_keyboard');

      const noMouse = dispatchAll(workingOff, [
        { type: 'TOGGLE_USB_MOUSE', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(getPostCardSnapshot(noMouse).code).toBe('A2');
      expect(noMouse.postResult.osIssues.map((i) => i.code)).toContain('no_mouse');
      expect(POST_CODE_REFERENCE.map((e) => e.code)).toEqual(
        expect.arrayContaining(['00', '55', 'd6', 'F2', 'A2', 'A0']),
      );
      const beepByCode = new Map(POST_CODE_REFERENCE.map((e) => [e.code, e.beepRu]));
      for (const entry of POST_CODE_REFERENCE) {
        expect(entry.beepRu.trim().length).toBeGreaterThan(0);
      }
      expect(beepByCode.get('--')).toBe('Тишина');
      expect(beepByCode.get('00')).toBe('Тишина');
      expect(beepByCode.get('55')).toContain('3 длинных');
      expect(beepByCode.get('d6')).toContain('1 длинный + 3 коротких');
      expect(beepByCode.get('F2')).toContain('2 коротких');
      expect(beepByCode.get('F2')).toContain('прерывистый');
      for (const okCode of ['A2', 'A9', 'Ab', 'AA', 'A0']) {
        expect(beepByCode.get(okCode)).toContain('1 короткий');
      }

      const postLogo = rigReducer(workingOff, { type: 'POWER_ON' });
      expect(getPostCardSnapshot(postLogo).code).toBe('A2');

      const bios = rigReducer(postLogo, { type: 'ENTER_BIOS' });
      expect(getPostCardSnapshot(bios).code).toBe('A9');

      const desktop = rigReducer(postLogo, { type: 'CONTINUE_BOOT' });
      expect(getPostCardSnapshot(desktop).code).toBe('A0');
    });

    it('emits zero coaching directives in Training Mode automatic outputs across all 37 FaultIds while keeping getHint actionable', () => {
      const coachingPattern =
        /Проверьте|Убедитесь|Сделайте|каталоге|в зоне|перейдите|Boot Priority|Boot Menu/i;

      let seed = 135791;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      for (const faultId of ALL_FAULT_IDS) {
        const rig = generateFaultRig({ faultId, rng });
        expect(rig.mode).toBe('training');
        expect(rig.lastNoticeRu ?? '').not.toMatch(coachingPattern);

        const afterPower = rigReducer(rig, { type: 'POWER_ON' });
        const afterContinue = rigReducer(afterPower, { type: 'CONTINUE_BOOT' });

        for (const state of [afterPower, afterContinue]) {
          expect(state.lastNoticeRu ?? '', `${faultId} lastNoticeRu`).not.toMatch(
            coachingPattern,
          );
          expect(
            state.postResult.videoSignal.reasonRu ?? '',
            `${faultId} videoSignal.reasonRu`,
          ).not.toMatch(coachingPattern);
          expect(
            state.postResult.errorMessageRu ?? '',
            `${faultId} postResult.errorMessageRu`,
          ).not.toMatch(coachingPattern);

          if (state.postResult.ok && state.postResult.videoSignal.hasSignal) {
            const bootEval = evaluateBootTarget(state);
            expect(
              bootEval.errorMessageRu ?? '',
              `${faultId} evaluateBootTarget.errorMessageRu`,
            ).not.toMatch(coachingPattern);
          }
        }

        const hint = getHint(rig);
        expect(hint.titleRu.length).toBeGreaterThan(3);
        expect(hint.symptomRu.length).toBeGreaterThan(5);
        expect(hint.causeRu.length).toBeGreaterThan(5);
        expect(hint.actionRu.length).toBeGreaterThan(5);
        expect(hint.stepsRu.length).toBeGreaterThan(0);
        expect(hint.theoryRu.length).toBeGreaterThan(20);
        expect(hint.targetZone).toBeTruthy();
      }
    });
  });
});
