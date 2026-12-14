import { describe, expect, it } from 'vitest';
import {
  createEmptyRigState,
  createWorkingRigState,
  getGpuById,
  getMotherboardById,
} from '../../src/data';
import {
  ALL_FAULT_IDS,
  generateFaultRig,
  rigReducer,
  type RigAction,
} from '../../src/engine';
import type { MonitorInput } from '../../src/types/hardware';
import type { FaultId, RigState } from '../../src/types/rig';
import {
  CASE_NODE_DESCRIPTORS,
  getCaseOverviewSummary,
  type InspectableCaseZoneId,
} from '../../src/utils/case3d';
import {
  CASE_CAMERA_PRESETS,
  clampOrbitAngles,
  deoverlapHotspots,
} from '../../src/utils/scene3dLayout';
import {
  clampMonitorYaw,
  isMonitorRearVisible,
  resolveMonitorCableSelection,
  snapMonitorYaw,
} from '../../src/utils/monitor3d';

function deterministicRng(seed = 0.37): () => number {
  let state = seed;
  return () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
}

function dispatchAll(initial: RigState, actions: RigAction[]): RigState {
  return actions.reduce((acc, action) => rigReducer(acc, action), initial);
}

describe('monitor3d helpers', () => {
  it.each([
    { input: 0, expected: 0 },
    { input: 45.5, expected: 45.5 },
    { input: 90, expected: 90 },
    { input: 180, expected: 180 },
    { input: -0.1, expected: 0 },
    { input: -120, expected: 0 },
    { input: 180.1, expected: 180 },
    { input: 360, expected: 180 },
    { input: Number.NaN, expected: 0 },
    { input: Number.POSITIVE_INFINITY, expected: 0 },
    { input: Number.NEGATIVE_INFINITY, expected: 0 },
  ])('clampMonitorYaw($input) -> $expected', ({ input, expected }) => {
    expect(clampMonitorYaw(input)).toBe(expected);
  });

  it.each([
    { deg: -10, expected: false },
    { deg: 0, expected: false },
    { deg: 45, expected: false },
    { deg: 90, expected: false },
    { deg: 90.1, expected: true },
    { deg: 135, expected: true },
    { deg: 180, expected: true },
    { deg: 220, expected: true },
    { deg: Number.NaN, expected: false },
  ])('isMonitorRearVisible($deg) -> $expected', ({ deg, expected }) => {
    expect(isMonitorRearVisible(deg)).toBe(expected);
  });

  it.each([
    { deg: -15, expected: 0 },
    { deg: 0, expected: 0 },
    { deg: 12, expected: 0 },
    { deg: 12.1, expected: 12.1 },
    { deg: 45, expected: 45 },
    { deg: 90, expected: 90 },
    { deg: 135, expected: 135 },
    { deg: 167.9, expected: 167.9 },
    { deg: 168, expected: 180 },
    { deg: 180, expected: 180 },
    { deg: 210, expected: 180 },
    { deg: Number.NaN, expected: 0 },
  ])('snapMonitorYaw($deg) -> $expected', ({ deg, expected }) => {
    expect(snapMonitorYaw(deg)).toBe(expected);
  });

  describe('resolveMonitorCableSelection', () => {
    const mbVgaDvi = getMotherboardById('mb-asus-h81m-k')!; // ['VGA', 'DVI-D']
    const mbDviHdmi = getMotherboardById('mb-gb-b450m-ds3h')!; // ['DVI-D', 'HDMI']
    const mbHdmiDp = getMotherboardById('mb-msi-b550-a-pro')!; // ['HDMI', 'DisplayPort']
    const gpuDviHdmi = getGpuById('gpu-gt-1030')!; // ['DVI-D', 'HDMI']
    const gpuHdmiDp = getGpuById('gpu-rx-6400')!; // ['HDMI', 'DisplayPort']
    const gpuDviHdmiDp = getGpuById('gpu-gtx-1050ti')!; // ['DVI-D', 'HDMI', 'DisplayPort']

    it('returns { target: "none", port: null } when nextTarget is "none"', () => {
      expect(
        resolveMonitorCableSelection('none', 'HDMI', 'DisplayPort', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'none', port: null });
    });

    it('excludes DVI-D and picks first supported non-DVI-D port when switching targets', () => {
      // Mobo has ['DVI-D', 'HDMI'], currentPort is 'VGA', monitorInput is 'DisplayPort' -> falls back to 'HDMI'
      expect(
        resolveMonitorCableSelection('mobo', 'VGA', 'DisplayPort', mbDviHdmi, gpuHdmiDp),
      ).toEqual({ target: 'mobo', port: 'HDMI' });

      // Mobo has ['VGA', 'DVI-D'], switching from GPU DisplayPort with monitorInput HDMI -> falls back to 'VGA'
      expect(
        resolveMonitorCableSelection('mobo', 'DisplayPort', 'HDMI', mbVgaDvi, gpuHdmiDp),
      ).toEqual({ target: 'mobo', port: 'VGA' });

      // GPU has ['DVI-D', 'HDMI'], switching from mobo VGA with monitorInput DisplayPort -> falls back to 'HDMI'
      expect(
        resolveMonitorCableSelection('gpu', 'VGA', 'DisplayPort', mbVgaDvi, gpuDviHdmi),
      ).toEqual({ target: 'gpu', port: 'HDMI' });

      // Even if DVI-D is somehow passed via an unsafe cast, DVI-D is never returned
      expect(
        resolveMonitorCableSelection(
          'gpu',
          'DVI-D' as unknown as MonitorInput,
          'DisplayPort',
          mbVgaDvi,
          gpuDviHdmiDp,
        ),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });
    });

    it('preserves valid currentPort on target and falls back to monitorInput when currentPort is null or unsupported', () => {
      // Preserves valid currentPort when switching from mobo -> gpu
      expect(
        resolveMonitorCableSelection('gpu', 'DisplayPort', 'HDMI', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });

      // Preserves valid currentPort when switching from gpu -> mobo
      expect(
        resolveMonitorCableSelection('mobo', 'HDMI', 'DisplayPort', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'mobo', port: 'HDMI' });

      // Falls back to monitorInput when currentPort is null and monitorInput is supported
      expect(
        resolveMonitorCableSelection('gpu', null, 'DisplayPort', mbVgaDvi, gpuDviHdmiDp),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });

      // Falls back to monitorInput when currentPort is unsupported by target
      expect(
        resolveMonitorCableSelection('gpu', 'VGA', 'DisplayPort', mbVgaDvi, gpuHdmiDp),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });
    });
  });
});

describe('case3d helpers', () => {
  const EXPECTED_ZONES: Record<InspectableCaseZoneId, string> = {
    cpu_ram: 'case-node-cpu-ram',
    power_panel: 'case-node-power-panel',
    gpu_pcie: 'case-node-gpu-pcie',
    storage: 'case-node-storage',
    psu_io: 'case-node-psu-io',
  };

  it('CASE_NODE_DESCRIPTORS covers all 5 inspectable zones with expected case-node-* testIds', () => {
    const keys = Object.keys(CASE_NODE_DESCRIPTORS).sort();
    expect(keys).toEqual(Object.keys(EXPECTED_ZONES).sort());

    for (const [zone, expectedTestId] of Object.entries(EXPECTED_ZONES) as Array<
      [InspectableCaseZoneId, string]
    >) {
      const desc = CASE_NODE_DESCRIPTORS[zone];
      expect(desc.zone).toBe(zone);
      expect(desc.testId).toBe(expectedTestId);
      expect(desc.titleRu.length).toBeGreaterThan(0);
      expect(desc.ariaLabelRu.length).toBeGreaterThan(0);
    }
  });

  it('getCaseOverviewSummary reports presence-only fields accurately on empty vs working presets', () => {
    const emptySummary = getCaseOverviewSummary(createEmptyRigState());
    expect(emptySummary).toEqual({
      motherboardName: null,
      motherboardSocket: null,
      motherboardMemoryType: null,
      cpuName: null,
      coolerName: null,
      ramCount: 0,
      ramTotalGb: 0,
      ramSlotCount: 0,
      occupiedRamSlots: [],
      gpuName: null,
      gpuVramGb: null,
      drives: [],
      psuName: null,
      psuWattage: null,
      hasStandbyPower: false,
      cpuFanSpinning: false,
      gpuFansSpinning: false,
    });

    const workingOff = createWorkingRigState();
    const workingOffSummary = getCaseOverviewSummary(workingOff);
    expect(workingOffSummary.motherboardName).toBe('MSI PRO B660M-A DDR4');
    expect(workingOffSummary.motherboardSocket).toBe('LGA1700');
    expect(workingOffSummary.motherboardMemoryType).toBe('DDR4');
    expect(workingOffSummary.cpuName).toContain('i5-12400F');
    expect(workingOffSummary.coolerName).toContain('SE-224-XTS');
    expect(workingOffSummary.ramCount).toBe(2);
    expect(workingOffSummary.ramTotalGb).toBe(16);
    expect(workingOffSummary.ramSlotCount).toBe(4);
    expect(workingOffSummary.occupiedRamSlots).toEqual([1, 3]);
    expect(workingOffSummary.gpuName).toContain('RTX 3060');
    expect(workingOffSummary.gpuVramGb).toBe(12);
    expect(workingOffSummary.psuName).toContain('600W');
    expect(workingOffSummary.psuWattage).toBe(600);
    expect(workingOffSummary.hasStandbyPower).toBe(true);
    expect(workingOffSummary.cpuFanSpinning).toBe(false);
    expect(workingOffSummary.gpuFansSpinning).toBe(false);
    expect(workingOffSummary.drives).toEqual([
      {
        instanceId: 'drive-1',
        slotLabel: 'SATA1',
        name: 'Crucial MX500 500GB 2.5" SATA SSD',
        interfaceLabel: '2.5" SSD',
        capacityGb: 500,
      },
    ]);

    const multiDrive = dispatchAll(workingOff, [
      { type: 'INSTALL_STORAGE', storageId: 'ssd-m2-nv2-250', hasOs: false },
      { type: 'INSTALL_STORAGE', storageId: 'hdd-sata-wdblue-1000', hasOs: false },
    ]);
    expect(getCaseOverviewSummary(multiDrive).drives.map((d) => d.interfaceLabel)).toEqual([
      '2.5" SSD',
      'M.2 NVMe',
      '3.5" HDD',
    ]);

    const workingOn = rigReducer(workingOff, { type: 'POWER_ON' });
    const workingOnSummary = getCaseOverviewSummary(workingOn);
    expect(workingOnSummary.cpuFanSpinning).toBe(true);
    expect(workingOnSummary.gpuFansSpinning).toBe(true);
  });

  describe('spoiler-free invariants across faulted seating, power, and cable states', () => {
    const FORBIDDEN_SUMMARY_KEYS = [
      'seated',
      'gpuSeated',
      'latchClosed',
      'psuSwitchOn',
      'acCordConnected',
      'atx24Pin',
      'epsCpuPower',
      'frontPanelPowerSw',
      'gpuPowerConnected',
      'sataDataConnected',
      'sataPowerConnected',
      'hasOs',
      'activeFaultId',
      'errorCode',
    ];

    function assertNoForbiddenKeys(summary: ReturnType<typeof getCaseOverviewSummary>): void {
      for (const key of FORBIDDEN_SUMMARY_KEYS) {
        expect(summary).not.toHaveProperty(key);
        for (const drive of summary.drives) {
          expect(drive).not.toHaveProperty(key);
        }
      }
    }

    it('preserves full ramTotalGb and occupiedRamSlots even when RAM sticks are unseated', () => {
      const base = createWorkingRigState();
      const baseSummary = getCaseOverviewSummary(base);

      const oneUnseated = rigReducer(base, {
        type: 'TOGGLE_RAM_SEATED',
        slotIndex: 1,
        seated: false,
      });
      const allUnseated = rigReducer(oneUnseated, {
        type: 'TOGGLE_RAM_SEATED',
        slotIndex: 3,
        seated: false,
      });

      expect(getCaseOverviewSummary(oneUnseated)).toEqual(baseSummary);
      expect(getCaseOverviewSummary(allUnseated)).toEqual(baseSummary);
      expect(getCaseOverviewSummary(allUnseated).ramTotalGb).toBe(16);
      expect(getCaseOverviewSummary(allUnseated).occupiedRamSlots).toEqual([1, 3]);
    });

    it.each<FaultId>([
      'ram_unseated',
      'gpu_unseated',
      'sata_no_data',
      'sata_no_power',
      'missing_fpanel_power_sw',
      'missing_cpu_power',
      'missing_gpu_power',
      'cpu_fan_disconnected',
      'psu_switch_off',
      'ac_cord_unplugged',
      'missing_atx_24pin',
    ])('exposes no spoiler fields on %s and keeps hardware presence intact', (faultId) => {
      const faultRig = generateFaultRig({ faultId, rng: deterministicRng(0.42) });
      const summary = getCaseOverviewSummary(faultRig);
      assertNoForbiddenKeys(summary);

      expect(summary.ramCount).toBe(faultRig.ramSticks.length);
      expect(summary.ramTotalGb).toBeGreaterThan(0);
      expect(summary.occupiedRamSlots).toEqual(
        Array.from(new Set(faultRig.ramSticks.map((s) => s.slotIndex))).sort(
          (a, b) => a - b,
        ),
      );
      expect(summary.drives.length).toBe(faultRig.drives.length);
    });

    it('matches working overview summary exactly for hidden seating/cable faults when powered off', () => {
      const workingOff = createWorkingRigState();
      const workingSummary = getCaseOverviewSummary(workingOff);

      const hiddenOffFaultStates: Array<[string, RigState]> = [
        [
          'ram_unseated',
          rigReducer(workingOff, { type: 'TOGGLE_RAM_SEATED', slotIndex: 1, seated: false }),
        ],
        ['gpu_unseated', rigReducer(workingOff, { type: 'TOGGLE_GPU_SEATED', seated: false })],
        [
          'sata_data_disconnected',
          rigReducer(workingOff, {
            type: 'TOGGLE_SATA_DATA',
            instanceId: 'drive-1',
            connected: false,
          }),
        ],
        [
          'sata_power_disconnected',
          rigReducer(workingOff, {
            type: 'TOGGLE_SATA_POWER',
            instanceId: 'drive-1',
            connected: false,
          }),
        ],
        [
          'front_panel_disconnected',
          rigReducer(workingOff, { type: 'TOGGLE_FPANEL_POWER_SW', connected: false }),
        ],
        [
          'eps_8pin_unplugged',
          rigReducer(workingOff, { type: 'TOGGLE_EPS_CPU', connected: false }),
        ],
        [
          'pcie_power_unplugged',
          rigReducer(workingOff, { type: 'TOGGLE_GPU_POWER', connected: false }),
        ],
      ];

      for (const [, state] of hiddenOffFaultStates) {
        expect(getCaseOverviewSummary(state)).toEqual(workingSummary);
      }

      // SATA cable faults remain identical to working overview even after POWER_ON
      const workingOnSummary = getCaseOverviewSummary(
        rigReducer(workingOff, { type: 'POWER_ON' }),
      );
      const sataDataOffOn = dispatchAll(workingOff, [
        { type: 'TOGGLE_SATA_DATA', instanceId: 'drive-1', connected: false },
        { type: 'POWER_ON' },
      ]);
      const sataPowerOffOn = dispatchAll(workingOff, [
        { type: 'TOGGLE_SATA_POWER', instanceId: 'drive-1', connected: false },
        { type: 'POWER_ON' },
      ]);
      expect(getCaseOverviewSummary(sataDataOffOn)).toEqual(workingOnSummary);
      expect(getCaseOverviewSummary(sataPowerOffOn)).toEqual(workingOnSummary);
    });

    it('keeps hardware presence intact when standby-breaking faults cut 5VSB without exposing cable booleans', () => {
      const workingOff = createWorkingRigState();
      const workingSummary = getCaseOverviewSummary(workingOff);

      for (const action of [
        { type: 'TOGGLE_PSU_SWITCH', on: false },
        { type: 'TOGGLE_AC_CORD', connected: false },
        { type: 'TOGGLE_ATX_24PIN', connected: false },
      ] as RigAction[]) {
        const faulted = rigReducer(workingOff, action);
        const summary = getCaseOverviewSummary(faulted);
        assertNoForbiddenKeys(summary);
        expect(summary).toEqual({
          ...workingSummary,
          hasStandbyPower: false,
        });
      }
    });

    it('never exposes forbidden spoiler fields across all 17 fault scenarios', () => {
      const rng = deterministicRng(0.19);
      for (const faultId of ALL_FAULT_IDS) {
        const rig = generateFaultRig({ faultId, rng });
        assertNoForbiddenKeys(getCaseOverviewSummary(rig));
      }
    });
  });
});

describe('scene3dLayout helpers', () => {
  it('defines curated 3D camera presets for overview and all 5 close-up zones (with rear orbit for psu_io)', () => {
    const zones = [
      'overview',
      'cpu_ram',
      'power_panel',
      'gpu_pcie',
      'storage',
      'psu_io',
    ] as const;

    for (const zone of zones) {
      const preset = CASE_CAMERA_PRESETS[zone];
      expect(preset.fov).toBeGreaterThanOrEqual(30);
      expect(preset.fov).toBeLessThanOrEqual(55);
      expect(preset.maxOrbitYaw).toBeGreaterThan(0);
      expect(preset.maxOrbitPitch).toBeGreaterThan(0);
    }

    // psu_io genuinely orbits to the exterior rear (-X) face far enough to frame full tower height
    expect(CASE_CAMERA_PRESETS.psu_io.position[0]).toBeLessThanOrEqual(-8);
    expect(CASE_CAMERA_PRESETS.overview.position[2]).toBeGreaterThan(6);
    // overview orbit yaw stays strictly bounded so camera never peeks behind the -X steel rear wall
    expect(CASE_CAMERA_PRESETS.overview.maxOrbitYaw).toBeLessThanOrEqual(0.3);
  });

  it('clamps orbit angles within zone bounds and handles non-finite inputs', () => {
    const overviewMax = CASE_CAMERA_PRESETS.overview;
    expect(clampOrbitAngles(5, -5, 'overview')).toEqual({
      yaw: overviewMax.maxOrbitYaw,
      pitch: -overviewMax.maxOrbitPitch,
    });
    expect(
      clampOrbitAngles(Number.NaN, Number.POSITIVE_INFINITY, 'cpu_ram'),
    ).toEqual({ yaw: 0, pitch: 0 });
  });

  it('separates colliding 3D projected hotspots and clamps every pin inside viewport padding', () => {
    expect(deoverlapHotspots([], 600, 400)).toEqual([]);

    const crowded = [
      { id: 'a', x: 10, y: 5, width: 120, height: 36 },
      { id: 'b', x: 12, y: 8, width: 120, height: 36 },
      { id: 'c', x: 14, y: 12, width: 120, height: 36 },
      { id: 'd', x: 350, y: 340, width: 120, height: 36 },
      { id: 'e', x: 355, y: 342, width: 120, height: 36 },
    ];
    const pad = { top: 44, right: 10, bottom: 10, left: 10 };
    const resolved = deoverlapHotspots(crowded, 370, 350, pad, 6);
    expect(resolved).toHaveLength(crowded.length);

    const byId = new Map(resolved.map((r) => [r.id, r]));
    for (const orig of crowded) {
      const pos = byId.get(orig.id)!;
      expect(pos.x - orig.width / 2).toBeGreaterThanOrEqual(pad.left - 1);
      expect(pos.x + orig.width / 2).toBeLessThanOrEqual(370 - pad.right + 1);
      expect(pos.y - orig.height / 2).toBeGreaterThanOrEqual(pad.top - 1);
      expect(pos.y + orig.height / 2).toBeLessThanOrEqual(350 - pad.bottom + 1);
    }

    for (let i = 0; i < crowded.length; i += 1) {
      for (let j = i + 1; j < crowded.length; j += 1) {
        const a = byId.get(crowded[i].id)!;
        const b = byId.get(crowded[j].id)!;
        const ox =
          (crowded[i].width + crowded[j].width) / 2 - Math.abs(a.x - b.x);
        const oy =
          (crowded[i].height + crowded[j].height) / 2 - Math.abs(a.y - b.y);
        expect(ox > 1 && oy > 1).toBe(false);
      }
    }
  });
});
