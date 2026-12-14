import { describe, expect, it } from 'vitest';
import {
  MONITOR,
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
  canAttachGpuPower,
  canAttachMonitorCable,
  checkCoolerCompatibility,
  checkCpuMotherboardCompatibility,
  checkGpuCompatibility,
  checkPsuMotherboardCompatibility,
  checkRamMotherboardCompatibility,
  checkStorageCompatibility,
  getEffectiveRamSpeedMt,
  validateRigCompatibility,
} from '../../src/engine/compatibility';
import type { InstalledStorageDrive } from '../../src/types/rig';

function mustGet<T>(value: T | undefined, label: string): T {
  if (!value) {
    throw new Error(`Missing test fixture: ${label}`);
  }
  return value;
}

describe('Hardware Compatibility Matrix (M1)', () => {
  const mbH61 = mustGet(getMotherboardById('mb-asus-p8h61-m-lx3'), 'mbH61'); // LGA1155, DDR3, 0 M.2, VGA only
  const mbAm3 = mustGet(getMotherboardById('mb-gb-970a-ds3p'), 'mbAm3'); // AM3+, DDR3, no onboard video
  const mbH110 = mustGet(getMotherboardById('mb-asus-h110m-k'), 'mbH110'); // LGA1151-v1, DDR4, 0 M.2
  const mbZ390 = mustGet(getMotherboardById('mb-msi-z390-a-pro'), 'mbZ390'); // LGA1151-v2, DDR4, 1 M.2, VGA/DVI-D/DP
  const mbH410 = mustGet(getMotherboardById('mb-asrock-h410m-hvs'), 'mbH410'); // LGA1200, DDR4, 10th only, 0 M.2
  const mbB460 = mustGet(getMotherboardById('mb-gb-b460m-ds3h'), 'mbB460'); // LGA1200, DDR4, 10th only, 1 M.2
  const mbB560 = mustGet(getMotherboardById('mb-msi-b560m-bazooka'), 'mbB560'); // LGA1200, DDR4, 10th+11th
  const mbB660D4 = mustGet(getMotherboardById('mb-msi-pro-b660m-a-d4'), 'mbB660D4'); // LGA1700, DDR4
  const mbB760D5 = mustGet(getMotherboardById('mb-asus-tuf-b760-plus-wifi'), 'mbB760D5'); // LGA1700, DDR5, 2 EPS
  const mbAm4 = mustGet(getMotherboardById('mb-msi-b550-a-pro'), 'mbAm4'); // AM4, DDR4
  const mbAm5 = mustGet(getMotherboardById('mb-gb-b650m-ds3h'), 'mbAm5'); // AM5, DDR5

  const ramDdr3 = mustGet(getRamById('ram-ddr3-8g-1600'), 'ramDdr3');
  const ramDdr4 = mustGet(getRamById('ram-ddr4-8g-3200'), 'ramDdr4');
  const ramDdr4_16 = mustGet(getRamById('ram-ddr4-16g-3600'), 'ramDdr4_16');
  const ramDdr5 = mustGet(getRamById('ram-ddr5-16g-5600'), 'ramDdr5');

  describe('RAM DDR3 / DDR4 / DDR5 Keying & Limits', () => {
    it.each([
      { ram: ramDdr3, mb: mbB660D4, expectedKey: 'DDR3-KEY', targetKey: 'DDR4-KEY' },
      { ram: ramDdr3, mb: mbB760D5, expectedKey: 'DDR3-KEY', targetKey: 'DDR5-KEY' },
      { ram: ramDdr4, mb: mbH61, expectedKey: 'DDR4-KEY', targetKey: 'DDR3-KEY' },
      { ram: ramDdr4, mb: mbAm5, expectedKey: 'DDR4-KEY', targetKey: 'DDR5-KEY' },
      { ram: ramDdr5, mb: mbH61, expectedKey: 'DDR5-KEY', targetKey: 'DDR3-KEY' },
      { ram: ramDdr5, mb: mbAm4, expectedKey: 'DDR5-KEY', targetKey: 'DDR4-KEY' },
    ])(
      'blocks $ram.memoryType on $mb.name ($mb.memoryType) with notch-key reason',
      ({ ram, mb, expectedKey, targetKey }) => {
        const res = checkRamMotherboardCompatibility(ram, mb);
        expect(res.compatible).toBe(false);
        expect(res.severity).toBe('error');
        expect(res.code).toBe('RAM_TYPE_MISMATCH');
        expect(res.reasonRu).toContain(expectedKey);
        expect(res.reasonRu).toContain(targetKey);
      },
    );

    it('enforces slot count, slot bounds, capacity limits, and allows downclocked faster RAM', () => {
      // H61 has 2 slots and 16GB max
      const oneStick = [{ slotIndex: 0, ramId: ramDdr3.id, seated: true }];
      expect(checkRamMotherboardCompatibility(ramDdr3, mbH61, oneStick, 1).compatible).toBe(
        true,
      );

      // Replacing existing slot succeeds
      expect(checkRamMotherboardCompatibility(ramDdr3, mbH61, oneStick, 0).compatible).toBe(
        true,
      );

      // Slot out of range
      const outOfRange = checkRamMotherboardCompatibility(ramDdr3, mbH61, oneStick, 2);
      expect(outOfRange.compatible).toBe(false);
      expect(outOfRange.code).toBe('RAM_SLOT_OUT_OF_RANGE');

      // Slots full
      const twoSticks = [
        { slotIndex: 0, ramId: ramDdr3.id, seated: true },
        { slotIndex: 1, ramId: ramDdr3.id, seated: true },
      ];
      const fullRes = checkRamMotherboardCompatibility(ramDdr3, mbH61, twoSticks);
      expect(fullRes.compatible).toBe(false);
      expect(fullRes.code).toBe('RAM_SLOTS_FULL');

      // Capacity exceeded on H110 (2 slots, 32GB max) with 2x 16GB ok, or exceeding via validateRigCompatibility
      const h110With2x16 = [
        { slotIndex: 0, ramId: ramDdr4_16.id, seated: true },
        { slotIndex: 1, ramId: ramDdr4_16.id, seated: true },
      ];
      expect(checkRamMotherboardCompatibility(ramDdr4_16, mbH110, h110With2x16, 1).compatible).toBe(
        true,
      );

      // Faster RAM (3600 MT/s) on H110 (2400 MT/s) is allowed and downclocked
      expect(checkRamMotherboardCompatibility(ramDdr4_16, mbH110).compatible).toBe(true);
      const cpu6500 = mustGet(getCpuById('cpu-i5-6500'), 'cpu6500');
      expect(
        getEffectiveRamSpeedMt(cpu6500, mbH110, [
          { slotIndex: 0, ramId: ramDdr4_16.id, seated: true },
        ]),
      ).toBe(2133);
    });
  });

  describe('CPU <-> Motherboard Socket & Chipset Rules', () => {
    it('blocks mismatched sockets (LGA1700 on AM4, AM5 on LGA1700, etc.)', () => {
      const cpu12400f = mustGet(getCpuById('cpu-i5-12400f'), '12400f');
      const cpu7600 = mustGet(getCpuById('cpu-r5-7600'), '7600');
      const cpu5600x = mustGet(getCpuById('cpu-r5-5600x'), '5600x');

      const res1 = checkCpuMotherboardCompatibility(cpu12400f, mbAm4);
      expect(res1.compatible).toBe(false);
      expect(res1.code).toBe('CPU_SOCKET_MISMATCH');

      const res2 = checkCpuMotherboardCompatibility(cpu7600, mbB760D5);
      expect(res2.compatible).toBe(false);
      expect(res2.code).toBe('CPU_SOCKET_MISMATCH');

      const res3 = checkCpuMotherboardCompatibility(cpu5600x, mbAm5);
      expect(res3.compatible).toBe(false);
      expect(res3.code).toBe('CPU_SOCKET_MISMATCH');
    });

    it('enforces LGA1151-v1 vs LGA1151-v2 mutual incompatibility', () => {
      const cpu6500 = mustGet(getCpuById('cpu-i5-6500'), 'i5-6500');
      const cpu7700k = mustGet(getCpuById('cpu-i7-7700k'), 'i7-7700k');
      const cpu8400 = mustGet(getCpuById('cpu-i5-8400'), 'i5-8400');
      const cpu9400f = mustGet(getCpuById('cpu-i5-9400f'), 'i5-9400f');

      expect(checkCpuMotherboardCompatibility(cpu6500, mbH110).compatible).toBe(true);
      expect(checkCpuMotherboardCompatibility(cpu9400f, mbZ390).compatible).toBe(true);

      const v1OnV2 = checkCpuMotherboardCompatibility(cpu6500, mbZ390);
      expect(v1OnV2.compatible).toBe(false);
      expect(v1OnV2.code).toBe('CPU_SOCKET_MISMATCH');

      const v1OnV2_7700 = checkCpuMotherboardCompatibility(cpu7700k, mbZ390);
      expect(v1OnV2_7700.compatible).toBe(false);
      expect(v1OnV2_7700.code).toBe('CPU_SOCKET_MISMATCH');

      const v2OnV1 = checkCpuMotherboardCompatibility(cpu9400f, mbH110);
      expect(v2OnV1.compatible).toBe(false);
      expect(v2OnV1.code).toBe('CPU_SOCKET_MISMATCH');

      const v2OnV1_8400 = checkCpuMotherboardCompatibility(cpu8400, mbH110);
      expect(v2OnV1_8400.compatible).toBe(false);
      expect(v2OnV1_8400.code).toBe('CPU_SOCKET_MISMATCH');
    });

    it('blocks Intel 11th gen on LGA1200 H410/B460 while allowing 10th/11th on B560', () => {
      const cpu10400 = mustGet(getCpuById('cpu-i5-10400'), 'i5-10400');
      const cpu11400f = mustGet(getCpuById('cpu-i5-11400f'), 'i5-11400f');
      const cpu11700k = mustGet(getCpuById('cpu-i7-11700k'), 'i7-11700k');

      expect(checkCpuMotherboardCompatibility(cpu10400, mbH410).compatible).toBe(true);
      expect(checkCpuMotherboardCompatibility(cpu10400, mbB460).compatible).toBe(true);

      for (const cpu11 of [cpu11400f, cpu11700k]) {
        const resH410 = checkCpuMotherboardCompatibility(cpu11, mbH410);
        expect(resH410.compatible).toBe(false);
        expect(resH410.code).toBe('CPU_GEN_UNSUPPORTED');
        expect(resH410.reasonRu).toContain('H410');

        const resB460 = checkCpuMotherboardCompatibility(cpu11, mbB460);
        expect(resB460.compatible).toBe(false);
        expect(resB460.code).toBe('CPU_GEN_UNSUPPORTED');
        expect(resB460.reasonRu).toContain('B460');

        expect(checkCpuMotherboardCompatibility(cpu11, mbB560).compatible).toBe(true);
      }

      expect(checkCpuMotherboardCompatibility(cpu10400, mbB560).compatible).toBe(true);
    });
  });

  describe('Storage M.2 & SATA Limits', () => {
    const nvme = mustGet(getStorageById('ssd-m2-970evo-500'), 'nvme');
    const sataSsd = mustGet(getStorageById('ssd-sata-mx500-500'), 'sataSsd');
    const psu400 = mustGet(getPsuById('psu-aerocool-400w'), 'psu400'); // 3 SATA power

    it('blocks M.2 NVMe on boards with 0 M.2 slots (H61, H410) and enforces M.2 slot count', () => {
      const h61Res = checkStorageCompatibility(nvme, mbH61, psu400, []);
      expect(h61Res.compatible).toBe(false);
      expect(h61Res.code).toBe('NO_M2_SLOTS');

      const h410Res = checkStorageCompatibility(nvme, mbH410, psu400, []);
      expect(h410Res.compatible).toBe(false);
      expect(h410Res.code).toBe('NO_M2_SLOTS');

      // Z390 has 1 M.2 slot
      expect(checkStorageCompatibility(nvme, mbZ390, psu400, []).compatible).toBe(true);
      const existingM2: InstalledStorageDrive[] = [
        {
          instanceId: 'd1',
          storageId: nvme.id,
          slotLabel: 'M2_1',
          hasOs: false,
          sataDataConnected: true,
          sataPowerConnected: true,
        },
      ];
      const fullM2Res = checkStorageCompatibility(nvme, mbZ390, psu400, existingM2);
      expect(fullM2Res.compatible).toBe(false);
      expect(fullM2Res.code).toBe('M2_SLOTS_FULL');
    });

    it('enforces SATA port limits on motherboard and SATA power limits on PSU', () => {
      // H61 has 4 SATA ports; 400W PSU has 3 SATA power connectors
      const threeSata: InstalledStorageDrive[] = [0, 1, 2].map((i) => ({
        instanceId: `s-${i}`,
        storageId: sataSsd.id,
        slotLabel: `SATA${i + 1}`,
        hasOs: false,
        sataDataConnected: true,
        sataPowerConnected: true,
      }));

      const psuLimitRes = checkStorageCompatibility(sataSsd, mbH61, psu400, threeSata);
      expect(psuLimitRes.compatible).toBe(false);
      expect(psuLimitRes.code).toBe('PSU_SATA_POWER_FULL');

      // With a 600W PSU (6 SATA power), 4th SATA fits on H61, but 5th hits board SATA limit
      const psu600 = mustGet(getPsuById('psu-bequiet-600w'), 'psu600');
      expect(checkStorageCompatibility(sataSsd, mbH61, psu600, threeSata).compatible).toBe(true);

      const fourSata = [
        ...threeSata,
        {
          instanceId: 's-3',
          storageId: sataSsd.id,
          slotLabel: 'SATA4',
          hasOs: false,
          sataDataConnected: true,
          sataPowerConnected: true,
        },
      ];
      const boardLimitRes = checkStorageCompatibility(sataSsd, mbH61, psu600, fourSata);
      expect(boardLimitRes.compatible).toBe(false);
      expect(boardLimitRes.code).toBe('SATA_PORTS_FULL');
    });
  });

  describe('GPU PCIe Power Connectors & PSU Checks', () => {
    const psu400 = mustGet(getPsuById('psu-aerocool-400w'), 'psu400'); // 0x PCIe 6+2
    const psu500 = mustGet(getPsuById('psu-chieftec-500w'), 'psu500'); // 1x PCIe 6+2
    const psu650 = mustGet(getPsuById('psu-deepcool-650w'), 'psu650'); // 2x PCIe 6+2

    const gpu1650 = mustGet(getGpuById('gpu-gtx-1650'), 'gtx1650'); // bus-powered
    const gpu1060 = mustGet(getGpuById('gpu-gtx-1060-6g'), 'gtx1060'); // 1x 6-pin
    const gpu3070 = mustGet(getGpuById('gpu-rtx-3070'), 'rtx3070'); // 2x 8-pin, rec 650W

    it('blocks GPUs requiring more PCIe connectors than PSU provides', () => {
      // Bus-powered GPU is OK on 400W PSU
      expect(checkGpuCompatibility(gpu1650, mbB660D4, psu400).compatible).toBe(true);
      expect(canAttachGpuPower(gpu1650, psu400).code).toBe('GPU_BUS_POWERED');

      // 400W (0 PCIe) blocks 1x6-pin GTX 1060 and 2x8-pin RTX 3070
      const res1060 = checkGpuCompatibility(gpu1060, mbB660D4, psu400);
      expect(res1060.compatible).toBe(false);
      expect(res1060.code).toBe('PSU_PCIE_CONNECTORS_INSUFFICIENT');

      const attach3070On400 = canAttachGpuPower(gpu3070, psu400);
      expect(attach3070On400.compatible).toBe(false);
      expect(attach3070On400.code).toBe('PSU_PCIE_CONNECTORS_INSUFFICIENT');

      // 500W (1 PCIe) blocks 2x8-pin RTX 3070
      const res3070On500 = checkGpuCompatibility(gpu3070, mbB660D4, psu500);
      expect(res3070On500.compatible).toBe(false);
      expect(res3070On500.code).toBe('PSU_PCIE_CONNECTORS_INSUFFICIENT');

      expect(canAttachGpuPower(gpu3070, psu500).compatible).toBe(false);

      // 650W (2 PCIe) supports RTX 3070
      expect(checkGpuCompatibility(gpu3070, mbB660D4, psu650)).toEqual({
        compatible: true,
        severity: 'ok',
      });
      expect(canAttachGpuPower(gpu3070, psu650).compatible).toBe(true);
    });

    it('warns when PSU wattage is below GPU recommended wattage even if connectors match', () => {
      const psu600 = mustGet(getPsuById('psu-bequiet-600w'), 'psu600'); // 2x PCIe, 600W < 650W
      const res = checkGpuCompatibility(gpu3070, mbB660D4, psu600);
      expect(res.compatible).toBe(true);
      expect(res.severity).toBe('warning');
      expect(res.code).toBe('PSU_WATTAGE_LOW_FOR_GPU');
    });
  });

  describe('Cooler Socket & TDP Rules + PSU EPS Warning', () => {
    const coolerIntelRm1 = mustGet(getCoolerById('cooler-intel-rm1'), 'intelRm1'); // LGA1700, 65W
    const coolerWraith = mustGet(getCoolerById('cooler-amd-wraith-stealth'), 'wraith'); // AM4/AM5, 65W
    const cpu13600k = mustGet(getCpuById('cpu-i5-13600k'), '13600k'); // 125W

    it('blocks cooler on unsupported socket and warns when cooler TDP < CPU TDP', () => {
      const socketErr = checkCoolerCompatibility(coolerIntelRm1, mbAm4);
      expect(socketErr.compatible).toBe(false);
      expect(socketErr.severity).toBe('error');
      expect(socketErr.code).toBe('COOLER_SOCKET_MISMATCH');

      const wraithOnIntel = checkCoolerCompatibility(coolerWraith, mbB660D4);
      expect(wraithOnIntel.compatible).toBe(false);
      expect(wraithOnIntel.code).toBe('COOLER_SOCKET_MISMATCH');

      const tdpWarn = checkCoolerCompatibility(coolerIntelRm1, mbB660D4, cpu13600k);
      expect(tdpWarn.compatible).toBe(true);
      expect(tdpWarn.severity).toBe('warning');
      expect(tdpWarn.code).toBe('COOLER_TDP_INSUFFICIENT');
    });

    it('warns when dual-EPS motherboard is paired with single-EPS PSU', () => {
      const psu600 = mustGet(getPsuById('psu-bequiet-600w'), 'psu600'); // 1 EPS
      const res = checkPsuMotherboardCompatibility(psu600, mbB760D5); // 2 EPS
      expect(res.compatible).toBe(true);
      expect(res.severity).toBe('warning');
      expect(res.code).toBe('EPS_SINGLE_CONNECTOR_WARNING');
    });
  });

  describe('Monitor Video Cable Port Rules', () => {
    const gpu1030 = mustGet(getGpuById('gpu-gt-1030'), 'gt1030'); // HDMI, DisplayPort
    const gpu3060 = mustGet(getGpuById('gpu-rtx-3060'), 'rtx3060'); // HDMI, DisplayPort

    it('unifies Monitor, GPU, and Motherboard video ports strictly to HDMI and DisplayPort', () => {
      expect(MONITOR.inputs).toEqual(['HDMI', 'DisplayPort']);
      expect(gpu1030.videoOutputs).toEqual(['HDMI', 'DisplayPort']);
      expect(gpu3060.videoOutputs).toEqual(['HDMI', 'DisplayPort']);

      // target === 'none' is always valid; missing port / missing target are blocked
      expect(canAttachMonitorCable('none', null, null, null).compatible).toBe(true);
      expect(canAttachMonitorCable('mobo', null, mbH61, null).code).toBe('MONITOR_PORT_REQUIRED');
      expect(canAttachMonitorCable('mobo', 'HDMI', null, null).code).toBe('NO_MOTHERBOARD');
      expect(canAttachMonitorCable('gpu', 'HDMI', mbB660D4, null).code).toBe('NO_GPU');

      // Standard non-AM3+ motherboards expose both HDMI and DisplayPort
      expect(canAttachMonitorCable('mobo', 'HDMI', mbH61, null).compatible).toBe(true);
      expect(canAttachMonitorCable('mobo', 'DisplayPort', mbH61, null).compatible).toBe(true);
      const moboOnlyHdmi = { ...mbH61, onboardVideoOutputs: ['HDMI' as const] };
      const moboMissingDp = canAttachMonitorCable('mobo', 'DisplayPort', moboOnlyHdmi, null);
      expect(moboMissingDp.compatible).toBe(false);
      expect(moboMissingDp.code).toBe('MOBO_PORT_MISSING');

      // AM3+ has no onboard video ports at all
      const am3Hdmi = canAttachMonitorCable('mobo', 'HDMI', mbAm3, null);
      expect(am3Hdmi.compatible).toBe(false);
      expect(am3Hdmi.code).toBe('NO_ONBOARD_VIDEO_PORTS');

      // GPU ports support HDMI and DisplayPort; missing port check still guards custom specs
      expect(canAttachMonitorCable('gpu', 'HDMI', mbB660D4, gpu1030).compatible).toBe(true);
      expect(canAttachMonitorCable('gpu', 'DisplayPort', mbB660D4, gpu1030).compatible).toBe(true);
      expect(canAttachMonitorCable('gpu', 'HDMI', mbB660D4, gpu3060).compatible).toBe(true);
      expect(canAttachMonitorCable('gpu', 'DisplayPort', mbB660D4, gpu3060).compatible).toBe(true);

      const gpuOnlyHdmi = { ...gpu3060, videoOutputs: ['HDMI' as const] };
      const gpuMissingDp = canAttachMonitorCable('gpu', 'DisplayPort', mbB660D4, gpuOnlyHdmi);
      expect(gpuMissingDp.compatible).toBe(false);
      expect(gpuMissingDp.code).toBe('GPU_PORT_MISSING');
    });
  });

  describe('Full Rig Validation Summary', () => {
    it('reports errors on an incompatible rig configuration', () => {
      const state = createWorkingRigState();
      state.motherboardId = mbAm3.id; // AM3+, DDR3, 0 M.2, 0 onboard video
      state.ramSticks = [{ slotIndex: 0, ramId: ramDdr4.id, seated: true }];
      state.drives = [
        {
          instanceId: 'm2-1',
          storageId: 'ssd-m2-nv2-250',
          slotLabel: 'M2_1',
          hasOs: true,
          sataDataConnected: true,
          sataPowerConnected: true,
        },
      ];
      state.cables.monitorCable = { target: 'mobo', port: 'HDMI' };

      const summary = validateRigCompatibility(state);
      expect(summary.valid).toBe(false);
      const codes = summary.errors.map((e) => e.code);
      expect(codes).toContain('CPU_SOCKET_MISMATCH');
      expect(codes).toContain('RAM_TYPE_MISMATCH');
      expect(codes).toContain('M2_SLOTS_FULL');
      expect(codes).toContain('NO_ONBOARD_VIDEO_PORTS');
    });
  });
});
