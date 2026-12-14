import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  playFaultResolvedSound,
  playPowerSafetyErrorSound,
} from '../../src/utils/postAudio';
import {
  GPUS,
  MOTHERBOARDS,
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
  CASE_CAMERA_ZOOM_BOUNDS,
  DEFAULT_DEOVERLAP_MAX_ITERATIONS,
  STORAGE_BAY_Y_COORDS,
  assignSataDriveBayIndices,
  clampCameraPan,
  clampCameraZoom,
  clampOrbitAngles,
  computeCameraDistanceForZoom,
  computeZoomPanOnWheel,
  computeZoomStep,
  deoverlapHotspots,
} from '../../src/utils/scene3dLayout';
import {
  MONITOR_CAMERA_FOV,
  MONITOR_CAMERA_TARGET_Y,
  MONITOR_HEAD_GEOMETRY,
  MONITOR_OVERLAY_LOCAL_Z,
  MONITOR_PORT_DESCRIPTORS,
  MONITOR_REAR_CAMERA_TARGET_Y,
  MONITOR_STAND_GEOMETRY,
  clampMonitorYaw,
  computeMonitorCameraDistance,
  computeMonitorCameraTargetY,
  computeMonitorOverlayCorners,
  computeMonitorOverlayPerspectivePx,
  computeMonitorOverlayRect,
  getMonitorFaceMetrics,
  getMonitorRearZoomFactor,
  isMonitorRearVisible,
  normalizeMonitorYaw,
  resolveMonitorCableSelection,
  snapMonitorYaw,
} from '../../src/utils/monitor3d';
import {
  GPU_PORT_LABELS,
  MONITOR_PORT_LABELS,
  MOTHERBOARD_PORT_LABELS,
  PSU_PORT_LABELS,
  R2_PORT_LABEL_INVENTORY,
  REAR_IO_INDIVIDUAL_PORT_LABELS,
  REAR_IO_PORT_LABELS,
  STORAGE_PORT_LABELS,
  formatVideoPortLabel,
  getDimmSlotNames,
  getGpuVideoOutputLabels,
  getGpuVideoOutputsSummary,
  getJfp1PinoutLegend,
  getMonitorRearLabels,
  getRearIoIndividualPortLabels,
  getRearIoPortSummary,
  getSataPortNames,
  getStorageDrivePinLabels,
} from '../../src/utils/portLabels';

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
    { input: 0, expected: 0 },
    { input: 45, expected: 45 },
    { input: -45, expected: -45 },
    { input: 180, expected: 180 },
    { input: -180, expected: 180 },
    { input: 225, expected: -135 },
    { input: -225, expected: 135 },
    { input: 360, expected: 0 },
    { input: Number.NaN, expected: 0 },
  ])('normalizeMonitorYaw($input) -> $expected', ({ input, expected }) => {
    expect(normalizeMonitorYaw(input)).toBeCloseTo(expected, 6);
  });

  it.each([
    { deg: -10, expected: false },
    { deg: -90, expected: false },
    { deg: -90.1, expected: true },
    { deg: -180, expected: true },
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
    { deg: -22, expected: 0 },
    { deg: -23, expected: -23 },
    { deg: 0, expected: 0 },
    { deg: 22, expected: 0 },
    { deg: 22.5, expected: 22.5 },
    { deg: 45, expected: 45 },
    { deg: 90, expected: 90 },
    { deg: 135, expected: 135 },
    { deg: 157.5, expected: 157.5 },
    { deg: 158, expected: 180 },
    { deg: -158, expected: 180 },
    { deg: 180, expected: 180 },
    { deg: 210, expected: -150 },
    { deg: Number.NaN, expected: 0 },
  ])('snapMonitorYaw($deg) -> $expected', ({ deg, expected }) => {
    expect(snapMonitorYaw(deg)).toBe(expected);
  });

  describe('resolveMonitorCableSelection', () => {
    const mbHdmiDp = getMotherboardById('mb-msi-b550-a-pro')!; // ['HDMI', 'DisplayPort']
    const mbOnlyHdmi = { ...mbHdmiDp, onboardVideoOutputs: ['HDMI' as const] };
    const mbOnlyDp = { ...mbHdmiDp, onboardVideoOutputs: ['DisplayPort' as const] };
    const gpuHdmiDp = getGpuById('gpu-rx-6400')!; // ['HDMI', 'DisplayPort']
    const gpuOnlyHdmi = { ...gpuHdmiDp, videoOutputs: ['HDMI' as const] };

    it('returns { target: "none", port: null } when nextTarget is "none"', () => {
      expect(
        resolveMonitorCableSelection('none', 'HDMI', 'DisplayPort', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'none', port: null });
    });

    it('picks first supported HDMI/DisplayPort when switching targets with unsupported currentPort', () => {
      expect(
        resolveMonitorCableSelection('mobo', 'DisplayPort', 'DisplayPort', mbOnlyHdmi, gpuHdmiDp),
      ).toEqual({ target: 'mobo', port: 'HDMI' });

      expect(
        resolveMonitorCableSelection('mobo', 'HDMI', 'HDMI', mbOnlyDp, gpuHdmiDp),
      ).toEqual({ target: 'mobo', port: 'DisplayPort' });

      expect(
        resolveMonitorCableSelection('gpu', 'DisplayPort', 'DisplayPort', mbHdmiDp, gpuOnlyHdmi),
      ).toEqual({ target: 'gpu', port: 'HDMI' });

      // Invalid/legacy port passed via unsafe cast is never returned
      expect(
        resolveMonitorCableSelection(
          'gpu',
          'VGA' as unknown as MonitorInput,
          'DisplayPort',
          mbHdmiDp,
          gpuHdmiDp,
        ),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });
    });

    it('preserves valid currentPort on target and falls back to monitorInput when currentPort is null or unsupported', () => {
      expect(
        resolveMonitorCableSelection('gpu', 'DisplayPort', 'HDMI', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });

      expect(
        resolveMonitorCableSelection('mobo', 'HDMI', 'DisplayPort', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'mobo', port: 'HDMI' });

      expect(
        resolveMonitorCableSelection('gpu', null, 'DisplayPort', mbHdmiDp, gpuHdmiDp),
      ).toEqual({ target: 'gpu', port: 'DisplayPort' });

      expect(
        resolveMonitorCableSelection('gpu', 'DisplayPort', 'HDMI', mbHdmiDp, gpuOnlyHdmi),
      ).toEqual({ target: 'gpu', port: 'HDMI' });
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
      {
        instanceId: 'drive-2',
        slotLabel: 'SATA2',
        name: 'WD Blue 1TB 7200 RPM 3.5" SATA HDD',
        interfaceLabel: '3.5" HDD',
        capacityGb: 1000,
      },
    ]);

    const multiDrive = dispatchAll(workingOff, [
      { type: 'INSTALL_STORAGE', storageId: 'ssd-m2-nv2-250', hasOs: false },
    ]);
    expect(getCaseOverviewSummary(multiDrive).drives.map((d) => d.interfaceLabel)).toEqual([
      '2.5" SSD',
      '3.5" HDD',
      'M.2 NVMe',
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
      'cmosBatteryInstalled',
      'cpuSeated',
      'thermalPasteApplied',
      'coolerMounted',
      'ethernetConnected',
      'osIssues',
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

    it('never exposes forbidden spoiler fields across all 37 fault scenarios', () => {
      expect(ALL_FAULT_IDS).toHaveLength(37);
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

  it('clamps mouse-wheel camera zoom up to 4.0x, scales camera distance, and computes zoom-toward-cursor pan bounds cleanly', () => {
    for (const zone of ['overview', 'cpu_ram', 'power_panel', 'gpu_pcie', 'storage', 'psu_io'] as const) {
      expect(CASE_CAMERA_ZOOM_BOUNDS[zone].minZoom).toBe(1.0);
      expect(CASE_CAMERA_ZOOM_BOUNDS[zone].maxZoom).toBe(4.0);
    }

    expect(clampCameraZoom(0.2, 'psu_io')).toBe(1.0);
    expect(clampCameraZoom(4.0, 'psu_io')).toBe(4.0);
    expect(clampCameraZoom(9.9, 'psu_io')).toBe(4.0);
    expect(clampCameraZoom(Number.NaN, 'psu_io')).toBe(1.0);

    // Wheel up (negative deltaY) zooms in; wheel down (positive deltaY) zooms out
    const zoomedIn = computeZoomStep(1.0, -120, 'psu_io');
    expect(zoomedIn).toBeGreaterThan(1.0);
    const zoomedOut = computeZoomStep(zoomedIn, 120, 'psu_io');
    expect(zoomedOut).toBeCloseTo(1.0, 2);
    expect(computeZoomStep(1.5, 0, 'psu_io')).toBe(1.5);

    // Repeated wheel-up ticks smoothly reach 4.0x
    let cur = 1.0;
    for (let i = 0; i < 12; i += 1) {
      cur = computeZoomStep(cur, -120, 'psu_io');
    }
    expect(cur).toBe(4.0);

    // Camera distance shrinks proportionally as zoom increases
    const d1 = computeCameraDistanceForZoom(6.6, 1.0, 'psu_io');
    const d4 = computeCameraDistanceForZoom(6.6, 4.0, 'psu_io');
    expect(d4).toBeCloseTo(d1 / 4, 5);

    // Pan automatically re-centers at 1.0x and clamps inside bounds at 4.0x
    expect(clampCameraPan(1.5, -1.5, 1.0, 'psu_io')).toEqual({ panH: 0, panV: 0 });
    const clampedMax = clampCameraPan(99, -99, 4.0, 'psu_io');
    expect(clampedMax.panH).toBeCloseTo(CASE_CAMERA_ZOOM_BOUNDS.psu_io.maxPanHorizontal, 5);
    expect(clampedMax.panV).toBeCloseTo(-CASE_CAMERA_ZOOM_BOUNDS.psu_io.maxPanVertical, 5);

    // Zooming in toward upper-right quadrant shifts panH > 0 and panV > 0; zooming out shrinks pan back to 0
    const panIn = computeZoomPanOnWheel({
      panH: 0,
      panV: 0,
      prevZoom: 1.0,
      nextZoom: 1.8,
      ndcX: 0.6,
      ndcY: 0.5,
      baseDistance: 6.6,
      fovDeg: 45,
      aspect: 1.3,
      zone: 'psu_io',
    });
    expect(panIn.panH).toBeGreaterThan(0);
    expect(panIn.panV).toBeGreaterThan(0);

    const panOut = computeZoomPanOnWheel({
      panH: panIn.panH,
      panV: panIn.panV,
      prevZoom: 1.8,
      nextZoom: 1.0,
      ndcX: 0.6,
      ndcY: 0.5,
      baseDistance: 6.6,
      fovDeg: 45,
      aspect: 1.3,
      zone: 'psu_io',
    });
    expect(panOut).toEqual({ panH: 0, panV: 0 });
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

  it('converges on densely crowded pin + port-tag inputs within the 48-iteration cap with zero overlap and full containment', () => {
    expect(DEFAULT_DEOVERLAP_MAX_ITERATIONS).toBe(48);

    // Simulate a crowded close-up zone (e.g., 10 pins + passive port tags clustered tightly)
    const denseCluster = [
      { id: 'pin-1', x: 220, y: 210, width: 148, height: 34 },
      { id: 'pin-2', x: 222, y: 212, width: 148, height: 34 },
      { id: 'pin-3', x: 224, y: 214, width: 148, height: 34 },
      { id: 'pin-4', x: 226, y: 216, width: 148, height: 34 },
      { id: 'pin-5', x: 218, y: 218, width: 148, height: 34 },
      { id: 'pin-6', x: 225, y: 220, width: 148, height: 34 },
      { id: 'tag-1', x: 220, y: 215, width: 164, height: 24 },
      { id: 'tag-2', x: 223, y: 217, width: 164, height: 24 },
      { id: 'tag-3', x: 221, y: 213, width: 132, height: 24 },
      { id: 'tag-4', x: 219, y: 211, width: 132, height: 24 },
    ];

    const viewportW = 540;
    const viewportH = 496;
    const pad = { top: 44, right: 10, bottom: 10, left: 10 };
    const gap = 6;

    const firstRun = deoverlapHotspots(denseCluster, viewportW, viewportH, pad, gap);
    const secondRun = deoverlapHotspots(denseCluster, viewportW, viewportH, pad, gap);
    expect(firstRun).toEqual(secondRun);
    expect(firstRun).toHaveLength(denseCluster.length);

    const byId = new Map(firstRun.map((pos) => [pos.id, pos]));
    for (const item of denseCluster) {
      const pos = byId.get(item.id)!;
      expect(pos.x - item.width / 2).toBeGreaterThanOrEqual(pad.left - 1);
      expect(pos.x + item.width / 2).toBeLessThanOrEqual(viewportW - pad.right + 1);
      expect(pos.y - item.height / 2).toBeGreaterThanOrEqual(pad.top - 1);
      expect(pos.y + item.height / 2).toBeLessThanOrEqual(viewportH - pad.bottom + 1);
    }

    for (let i = 0; i < denseCluster.length; i += 1) {
      for (let j = i + 1; j < denseCluster.length; j += 1) {
        const a = denseCluster[i];
        const b = denseCluster[j];
        const posA = byId.get(a.id)!;
        const posB = byId.get(b.id)!;
        const overlapX = (a.width + b.width) / 2 - Math.abs(posA.x - posB.x);
        const overlapY = (a.height + b.height) / 2 - Math.abs(posA.y - posB.y);
        expect(overlapX > 1 && overlapY > 1).toBe(false);
      }
    }
  });
});

describe('monitor3d WebGL geometry, projection & port descriptor contracts (M1)', () => {
  it('enforces zero-gap vertical attachment across head, collar, neck, base, and desk plane', () => {
    const head = MONITOR_HEAD_GEOMETRY;
    const stand = MONITOR_STAND_GEOMETRY;

    // Zero-gap attachment invariants from SPEC.md
    expect(stand.collarTopY).toBeGreaterThanOrEqual(head.bottomY - 0.01);
    expect(stand.neckTopY).toBeGreaterThanOrEqual(stand.collarBottomY - 0.01);
    expect(stand.baseTopY).toBeGreaterThanOrEqual(stand.neckBottomY - 0.01);
    expect(stand.baseBottomY).toBe(stand.deskY);

    // Internal bounding consistency of head and stand segments
    expect(head.topY - head.bottomY).toBeCloseTo(head.height, 6);
    expect((head.topY + head.bottomY) / 2).toBeCloseTo(head.centerY, 6);
    expect(head.screenCenterY + head.screenHeight / 2).toBeLessThanOrEqual(head.topY);
    expect(head.chinCenterY - head.chinHeight / 2).toBeGreaterThanOrEqual(head.bottomY);

    expect(stand.collarTopY - stand.collarBottomY).toBeCloseTo(stand.collarHeight, 6);
    expect(stand.neckTopY - stand.neckBottomY).toBeCloseTo(stand.neckHeight, 6);
    expect(stand.baseTopY - stand.baseBottomY).toBeCloseTo(stand.baseHeight, 6);
    expect(MONITOR_CAMERA_TARGET_Y).toBeCloseTo((head.topY + stand.deskY) / 2, 6);
  });

  it.each([
    { label: 'desktop 16:9 front', aspect: 16 / 9, fov: 36, rear: false },
    { label: 'desktop 16:9 rear', aspect: 16 / 9, fov: 36, rear: true },
    { label: 'desktop stage 720x496 front', aspect: 720 / 496, fov: 36, rear: false },
    { label: 'desktop stage 720x320 rear', aspect: 720 / 320, fov: 36, rear: true },
    { label: 'tablet 4:3 front', aspect: 4 / 3, fov: 36, rear: false },
    { label: 'tablet 4:3 rear', aspect: 4 / 3, fov: 36, rear: true },
    { label: 'mobile 390x440 front', aspect: 390 / 440, fov: 36, rear: false },
    { label: 'mobile 390x440 rear', aspect: 390 / 440, fov: 36, rear: true },
    { label: 'ultra-narrow clamped front', aspect: 0.4, fov: 36, rear: false },
  ])(
    'computeMonitorCameraDistance zooms IN closer for rear port view across $label',
    ({ aspect, fov, rear }) => {
      const dist = computeMonitorCameraDistance(aspect, fov, rear);
      expect(Number.isFinite(dist)).toBe(true);
      expect(dist).toBeGreaterThan(2.5);

      // Rear view smoothly zooms IN closer than front view so rear ports are large & crisp!
      const frontDist = computeMonitorCameraDistance(aspect, fov, false);
      if (rear) {
        expect(dist).toBeLessThan(frontDist);
      }
    },
  );

  it('smoothly interpolates rear zoom factor and camera targetY between front 0° and rear 180°', () => {
    expect(getMonitorRearZoomFactor(0)).toBe(0);
    expect(getMonitorRearZoomFactor(90)).toBe(0);
    expect(getMonitorRearZoomFactor(126)).toBeGreaterThan(0);
    expect(getMonitorRearZoomFactor(126)).toBeLessThan(1);
    expect(getMonitorRearZoomFactor(180)).toBe(1);
    expect(getMonitorRearZoomFactor(-180)).toBe(1);

    expect(computeMonitorCameraTargetY(0)).toBeCloseTo(MONITOR_CAMERA_TARGET_Y, 6);
    expect(computeMonitorCameraTargetY(180)).toBeCloseTo(MONITOR_REAR_CAMERA_TARGET_Y, 6);

    const distFront = computeMonitorCameraDistance(1.8, MONITOR_CAMERA_FOV, 0);
    const distMid = computeMonitorCameraDistance(1.8, MONITOR_CAMERA_FOV, 130);
    const distRear = computeMonitorCameraDistance(1.8, MONITOR_CAMERA_FOV, 180);
    expect(distMid).toBeLessThan(distFront);
    expect(distRear).toBeLessThan(distMid);
  });

  it('handles camera distance edge cases and clamps ultra-narrow aspect at 0.55', () => {
    expect(computeMonitorCameraDistance(0.3, 36, false)).toBeCloseTo(
      computeMonitorCameraDistance(0.55, 36, false),
      6,
    );
    expect(computeMonitorCameraDistance(Number.NaN, Number.NaN, false)).toBeCloseTo(
      computeMonitorCameraDistance(1, MONITOR_CAMERA_FOV, false),
      6,
    );
    expect(computeMonitorCameraDistance(1.4, 36, false)).toBeLessThan(
      computeMonitorCameraDistance(0.6, 36, false),
    );
  });

  it('computes perspective px proportional to viewport height and handles invalid inputs', () => {
    const p496 = computeMonitorOverlayPerspectivePx(496, 36);
    const p248 = computeMonitorOverlayPerspectivePx(248, 36);
    expect(p496).toBeCloseTo(248 / Math.tan((18 * Math.PI) / 180), 6);
    expect(p496 / p248).toBeCloseTo(2, 6);

    const fallback = computeMonitorOverlayPerspectivePx(-10, 200);
    expect(fallback).toBeCloseTo(
      computeMonitorOverlayPerspectivePx(1, MONITOR_CAMERA_FOV),
      6,
    );
  });

  describe('computeMonitorOverlayRect across viewports and front/rear yaw poses', () => {
    const viewports = [
      { name: 'desktop', width: 720, height: 496 },
      { name: 'tablet', width: 520, height: 430 },
      { name: 'mobile', width: 370, height: 440 },
    ] as const;

    it.each(viewports)(
      'fits front overlay inside $name viewport ($width x $height) at 0° and tracks 45°/78°/90°/180° poses',
      ({ width, height }) => {
        const frontDist = computeMonitorCameraDistance(
          width / height,
          MONITOR_CAMERA_FOV,
          false,
        );
        const frontRect = computeMonitorOverlayRect({
          viewportWidth: width,
          viewportHeight: height,
          cameraDistance: frontDist,
          yawDeg: 0,
        });

        expect(frontRect.visible).toBe(true);
        expect(frontRect.opacity).toBe(1);
        expect(frontRect.transform).toBe('none');
        expect(frontRect.left).toBeGreaterThanOrEqual(0);
        expect(frontRect.top).toBeGreaterThanOrEqual(0);
        expect(frontRect.left + frontRect.width).toBeLessThanOrEqual(width);
        expect(frontRect.top + frontRect.height).toBeLessThanOrEqual(height);
        expect(frontRect.width / frontRect.height).toBeCloseTo(
          MONITOR_HEAD_GEOMETRY.overlayWidth / MONITOR_HEAD_GEOMETRY.overlayHeight,
          4,
        );

        const yaw45Dist = computeMonitorCameraDistance(
          width / height,
          MONITOR_CAMERA_FOV,
          45,
        );
        expect(yaw45Dist).toBeGreaterThan(frontDist);
        expect(
          computeMonitorCameraDistance(width / height, MONITOR_CAMERA_FOV, 0),
        ).toBeCloseTo(frontDist, 6);
        expect(
          computeMonitorCameraDistance(width / height, MONITOR_CAMERA_FOV, 180),
        ).toBeCloseTo(
          computeMonitorCameraDistance(width / height, MONITOR_CAMERA_FOV, true),
          6,
        );

        const yaw45 = computeMonitorOverlayRect({
          viewportWidth: width,
          viewportHeight: height,
          cameraDistance: yaw45Dist,
          yawDeg: 45,
        });
        expect(yaw45.visible).toBe(true);
        expect(yaw45.opacity).toBe(1);
        expect(yaw45.transformOrigin).toBe('0 0');
        expect(yaw45.transform).toMatch(/^matrix3d\(/);

        const yaw78 = computeMonitorOverlayRect({
          viewportWidth: width,
          viewportHeight: height,
          cameraDistance: frontDist,
          yawDeg: 78,
        });
        expect(yaw78.visible).toBe(true);
        expect(yaw78.opacity).toBeGreaterThan(0);
        expect(yaw78.opacity).toBeLessThan(1);

        const yaw86 = computeMonitorOverlayRect({
          viewportWidth: width,
          viewportHeight: height,
          cameraDistance: frontDist,
          yawDeg: 86,
        });
        expect(yaw86.visible).toBe(true);
        expect(yaw86.opacity).toBe(0);

        const rearDist = computeMonitorCameraDistance(
          width / height,
          MONITOR_CAMERA_FOV,
          true,
        );
        for (const rearYaw of [91, 135, 180]) {
          const rearRect = computeMonitorOverlayRect({
            viewportWidth: width,
            viewportHeight: height,
            cameraDistance: rearDist,
            yawDeg: rearYaw,
          });
          expect(rearRect.visible).toBe(false);
          expect(rearRect.opacity).toBe(0);
        }
      },
    );

    it('locks matrix3d(...) homography corners to exact Three.js PerspectiveCamera projection (< 0.05px) and keeps all 4 corners inside viewport at 0°, +30°, +45°, -45°, 60°', () => {
      const halfW = MONITOR_HEAD_GEOMETRY.overlayWidth / 2;
      const topY =
        MONITOR_HEAD_GEOMETRY.overlayCenterY +
        MONITOR_HEAD_GEOMETRY.overlayHeight / 2;
      const botY =
        MONITOR_HEAD_GEOMETRY.overlayCenterY -
        MONITOR_HEAD_GEOMETRY.overlayHeight / 2;
      const local3DCorners = [
        new THREE.Vector3(-halfW, topY, MONITOR_OVERLAY_LOCAL_Z),
        new THREE.Vector3(halfW, topY, MONITOR_OVERLAY_LOCAL_Z),
        new THREE.Vector3(halfW, botY, MONITOR_OVERLAY_LOCAL_Z),
        new THREE.Vector3(-halfW, botY, MONITOR_OVERLAY_LOCAL_Z),
      ];

      for (const { width, height } of viewports) {
        const refDist0 = computeMonitorCameraDistance(
          width / height,
          MONITOR_CAMERA_FOV,
          0,
        );
        const refRect0 = computeMonitorOverlayRect({
          viewportWidth: width,
          viewportHeight: height,
          cameraDistance: refDist0,
          cameraTargetY: computeMonitorCameraTargetY(0),
          fovDeg: MONITOR_CAMERA_FOV,
          yawDeg: 0,
        });

        for (const yawDeg of [0, 15, 30, 45, -45, 60]) {
          const dist = computeMonitorCameraDistance(
            width / height,
            MONITOR_CAMERA_FOV,
            yawDeg,
          );
          const targetY = computeMonitorCameraTargetY(yawDeg);
          const rect = computeMonitorOverlayRect({
            viewportWidth: width,
            viewportHeight: height,
            cameraDistance: dist,
            cameraTargetY: targetY,
            fovDeg: MONITOR_CAMERA_FOV,
            yawDeg,
          });
          // Strict zero-reflow invariant: HTML layout box stays 100% frozen at yaw=0° reference
          expect(rect.width).toBe(refRect0.width);
          expect(rect.height).toBe(refRect0.height);
          expect(rect.left).toBe(refRect0.left);
          expect(rect.top).toBe(refRect0.top);
          const corners = computeMonitorOverlayCorners({
            viewportWidth: width,
            viewportHeight: height,
            cameraDistance: dist,
            cameraTargetY: targetY,
            fovDeg: MONITOR_CAMERA_FOV,
            yawDeg,
          });

          // Exact Three.js PerspectiveCamera + Turntable Group projection
          const camera = new THREE.PerspectiveCamera(
            MONITOR_CAMERA_FOV,
            width / height,
            0.1,
            50,
          );
          camera.position.set(0, targetY, dist);
          camera.lookAt(0, targetY, 0);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();

          const turntable = new THREE.Group();
          turntable.rotation.y = THREE.MathUtils.degToRad(yawDeg);
          turntable.updateMatrixWorld(true);

          const threeProjected = local3DCorners.map((pt) => {
            const p = pt.clone().applyMatrix4(turntable.matrixWorld).project(camera);
            return {
              x: (p.x * 0.5 + 0.5) * width,
              y: (-p.y * 0.5 + 0.5) * height,
            };
          });

          const analyticCorners = [
            corners.topLeft,
            corners.topRight,
            corners.bottomRight,
            corners.bottomLeft,
          ];

          // Verify computeMonitorOverlayCorners matches Three.js AND stays strictly inside viewport
          for (let i = 0; i < 4; i += 1) {
            const err = Math.hypot(
              analyticCorners[i].x - threeProjected[i].x,
              analyticCorners[i].y - threeProjected[i].y,
            );
            expect(err).toBeLessThan(0.05);
            expect(analyticCorners[i].x).toBeGreaterThanOrEqual(0);
            expect(analyticCorners[i].x).toBeLessThanOrEqual(width);
            expect(analyticCorners[i].y).toBeGreaterThanOrEqual(0);
            expect(analyticCorners[i].y).toBeLessThanOrEqual(height);
          }

          // Apply CSS transform (with transform-origin: 0 0 around (rect.left, rect.top)) to the 4 local quad corners
          const localQuad: Array<[number, number]> = [
            [0, 0],
            [rect.width, 0],
            [rect.width, rect.height],
            [0, rect.height],
          ];
          if (yawDeg === 0) {
            expect(rect.transform).toBe('none');
            for (let i = 0; i < 4; i += 1) {
              const mx = rect.left + localQuad[i][0];
              const my = rect.top + localQuad[i][1];
              expect(
                Math.hypot(mx - threeProjected[i].x, my - threeProjected[i].y),
              ).toBeLessThan(0.05);
            }
          } else {
            const match = rect.transform.match(/^matrix3d\((.+)\)$/);
            expect(match).not.toBeNull();
            const m = match![1].split(',').map((s) => Number(s.trim()));
            expect(m).toHaveLength(16);
            // Column-major 4x4 CSS matrix3d: col1=m[0..3], col2=m[4..7], col3=m[8..11], col4=m[12..15]
            for (let i = 0; i < 4; i += 1) {
              const [u, v] = localQuad[i];
              const xPrime = m[0] * u + m[4] * v + m[12];
              const yPrime = m[1] * u + m[5] * v + m[13];
              const wPrime = m[3] * u + m[7] * v + m[15];
              const screenX = rect.left + xPrime / wPrime;
              const screenY = rect.top + yPrime / wPrime;
              expect(
                Math.hypot(screenX - threeProjected[i].x, screenY - threeProjected[i].y),
              ).toBeLessThan(0.05);
            }
          }
        }
      }
    });

    it('falls back safely when cameraDistance is <= head depth or non-finite', () => {
      const rect = computeMonitorOverlayRect({
        viewportWidth: 600,
        viewportHeight: 400,
        cameraDistance: 0.05,
        yawDeg: 0,
      });
      expect(Number.isFinite(rect.width)).toBe(true);
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.width).toBeLessThanOrEqual(600);
      expect(getMonitorFaceMetrics(90).face).toBe('front');
      expect(getMonitorFaceMetrics(90.1).face).toBe('rear');
    });
  });

  it('exposes complete MONITOR_PORT_DESCRIPTORS for HDMI, DisplayPort, and pluggable 220V IEC C14 (no rocker switch)', () => {
    expect(MONITOR_PORT_DESCRIPTORS).toHaveLength(3);
    expect(getMonitorRearLabels()).toBe(MONITOR_PORT_DESCRIPTORS);

    const byId = new Map(MONITOR_PORT_DESCRIPTORS.map((d) => [d.id, d]));
    expect(byId.size).toBe(3);
    expect(new Set(MONITOR_PORT_DESCRIPTORS.map((d) => d.pinTestId)).size).toBe(3);
    expect(byId.get('HDMI')).toMatchObject({
      kind: 'video',
      silkscreen: 'HDMI',
      pinTestId: 'monitor-3d-pin-HDMI',
      rearButtonTestId: 'monitor-rear-input-HDMI',
    });
    expect(byId.get('DisplayPort')).toMatchObject({
      kind: 'video',
      shortLabel: 'DP',
      silkscreen: 'DisplayPort',
      pinTestId: 'monitor-3d-pin-DisplayPort',
      rearButtonTestId: 'monitor-rear-input-DisplayPort',
    });
    expect(byId.get('iec_c14')).toMatchObject({
      kind: 'power_inlet',
      label: '220V IEC C14',
      silkscreen: '220V IEC C14',
      pinTestId: 'monitor-3d-ac-cord',
    });
  });

  it('assigns clean non-crowded SATA drive shelves (SSD top shelf 0, 3.5" HDD 2nd shelf from bottom = bay 2)', () => {
    expect(STORAGE_BAY_Y_COORDS).toEqual([0.96, 0.4, -0.16, -0.72]);
    expect(assignSataDriveBayIndices([])).toEqual([]);
    // Classic 1 SSD + 1 HDD: SSD on top shelf 0, HDD on 2nd shelf from bottom (2), leaving shelf 1 open
    expect(
      assignSataDriveBayIndices([
        { interface: 'SATA_25_SSD' },
        { interface: 'SATA_35_HDD' },
      ]),
    ).toEqual([0, 2]);
    expect(
      assignSataDriveBayIndices([
        { interface: 'SATA_35_HDD' },
        { interface: 'SATA_25_SSD' },
      ]),
    ).toEqual([2, 0]);
    // Same-type pairs space across [0, 2] instead of crowding adjacent shelves
    expect(
      assignSataDriveBayIndices([
        { interface: 'SATA_25_SSD' },
        { interface: 'SATA_25_SSD' },
      ]),
    ).toEqual([0, 2]);
    expect(
      assignSataDriveBayIndices([
        { interface: 'SATA_35_HDD' },
        { interface: 'SATA_35_HDD' },
      ]),
    ).toEqual([0, 2]);
    // 4 mixed drives fill all 4 unique shelves cleanly with zero collision
    const fourMixed = assignSataDriveBayIndices([
      { interface: 'SATA_25_SSD' },
      { interface: 'SATA_35_HDD' },
      { interface: 'SATA_25_SSD' },
      { interface: 'SATA_35_HDD' },
    ]);
    expect(fourMixed).toEqual([0, 2, 1, 3]);
    expect(new Set(fourMixed).size).toBe(4);
  });
});

describe('portLabels R2 inventory, pure helpers & zero-spoiler invariants (M1)', () => {
  it('covers the full R2 physical label inventory across all 6 hardware areas with unique IDs', () => {
    expect(new Set(R2_PORT_LABEL_INVENTORY.map((entry) => entry.id)).size).toBe(
      R2_PORT_LABEL_INVENTORY.length,
    );

    const areas = new Set(R2_PORT_LABEL_INVENTORY.map((entry) => entry.area));
    expect(areas).toEqual(
      new Set(['motherboard', 'rear_io', 'gpu', 'storage', 'psu', 'monitor']),
    );

    // Motherboard
    expect(MOTHERBOARD_PORT_LABELS.atx24Pin.label).toBe('ATX_PWR1 24-pin');
    expect(MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.label).toBe('CPU_PWR1 8-pin');
    expect(MOTHERBOARD_PORT_LABELS.cpuFan4Pin.label).toBe('CPU_FAN 4-pin');
    expect(MOTHERBOARD_PORT_LABELS.jfp1.label).toBe('JFP1 / F_PANEL');
    expect(MOTHERBOARD_PORT_LABELS.jfp1.pinout).toEqual([
      'PWR_SW',
      'RESET_SW',
      'PWR_LED',
      'HDD_LED',
    ]);
    expect(MOTHERBOARD_PORT_LABELS.dimm.silkscreen).toBe('DIMM');
    expect(MOTHERBOARD_PORT_LABELS.pcieX16.silkscreen).toBe('PCIe x16');
    expect(MOTHERBOARD_PORT_LABELS.m2.silkscreen).toBe('M.2');
    expect(MOTHERBOARD_PORT_LABELS.sata.silkscreen).toBe('SATA');

    // Rear I/O (HDMI + DisplayPort only)
    expect(REAR_IO_PORT_LABELS.videoHeader.pinout).toEqual(['HDMI', 'DP']);
    expect(REAR_IO_PORT_LABELS.usbKeyboard.silkscreen).toBe('USB Клав.');
    expect(REAR_IO_PORT_LABELS.usbMouse.silkscreen).toBe('USB Мышь');
    expect(REAR_IO_PORT_LABELS.usbFlash.silkscreen).toBe('USB Флешка');
    expect(REAR_IO_PORT_LABELS.hdmi.silkscreen).toBe('HDMI');
    expect(REAR_IO_PORT_LABELS.displayPort.silkscreen).toBe('DP');
    expect(REAR_IO_PORT_LABELS.lanRj45.silkscreen).toBe('LAN RJ-45');
    expect(REAR_IO_PORT_LABELS.audio35mm.silkscreen).toBe('Audio 3.5mm');
    expect(getRearIoIndividualPortLabels()).toBe(REAR_IO_INDIVIDUAL_PORT_LABELS);
    expect(REAR_IO_INDIVIDUAL_PORT_LABELS.map((e) => e.silkscreen)).toEqual([
      'HDMI',
      'DP',
      'USB Клав.',
      'USB Мышь',
      'USB Флешка',
      'LAN RJ-45',
      'Audio 3.5mm',
    ]);

    // GPU
    expect(GPU_PORT_LABELS.pcie6Plus2.label).toBe('PCIe 6+2 pin');
    expect(GPU_PORT_LABELS.pcieX16Seat.silkscreen).toBe('PCIe x16');
    expect(GPU_PORT_LABELS.videoOutputs.pinout).toEqual(['HDMI', 'DP']);

    // Storage
    expect(STORAGE_PORT_LABELS.sataData.label).toBe('7-pin SATA Data');
    expect(STORAGE_PORT_LABELS.sataPower.label).toBe('15-pin SATA Power');

    // PSU
    expect(PSU_PORT_LABELS.iecC14.label).toBe('220V IEC C14');
    expect(PSU_PORT_LABELS.rockerSwitch.silkscreen).toBe('I / O');
    expect(PSU_PORT_LABELS.rockerSwitch.pinout).toEqual(['I', 'O']);

    // Monitor (HDMI + DisplayPort + pluggable 220V IEC C14 cord only; no rocker/bezel power button)
    expect(MONITOR_PORT_LABELS.hdmi.silkscreen).toBe('HDMI');
    expect(MONITOR_PORT_LABELS.displayPort.silkscreen).toBe('DisplayPort');
    expect(MONITOR_PORT_LABELS.iecC14.silkscreen).toBe('220V IEC C14');
    expect(MONITOR_PORT_LABELS.iecC14.interactive).toBe(true);
    expect(MONITOR_PORT_LABELS.iecC14.testId).toBe('monitor-3d-ac-cord');
  });

  it('formats video ports, DIMM slot names, SATA port names, and JFP1 legend accurately', () => {
    expect(formatVideoPortLabel('DisplayPort')).toBe('DP');
    expect(formatVideoPortLabel('DisplayPort', false)).toBe('DisplayPort');
    expect(formatVideoPortLabel('HDMI')).toBe('HDMI');

    expect(getDimmSlotNames(2)).toEqual(['DIMM_A1', 'DIMM_B1']);
    expect(getDimmSlotNames(4)).toEqual(['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2']);

    expect(getSataPortNames()).toEqual(['SATA1', 'SATA2', 'SATA3', 'SATA4']);
    expect(getSataPortNames(2)).toEqual(['SATA1', 'SATA2']);
    expect(getSataPortNames(0)).toEqual(['SATA1']);
    expect(getSataPortNames(12)).toEqual([
      'SATA1',
      'SATA2',
      'SATA3',
      'SATA4',
      'SATA5',
      'SATA6',
      'SATA7',
      'SATA8',
    ]);
    expect(getSataPortNames(Number.NaN)).toEqual(['SATA1', 'SATA2', 'SATA3', 'SATA4']);

    expect(getJfp1PinoutLegend()).toEqual({
      title: 'JFP1 / F_PANEL',
      pins: ['PWR_SW', 'RESET_SW', 'PWR_LED', 'HDD_LED'],
      summary: 'PWR_SW · RESET_SW · PWR_LED · HDD_LED',
    });
  });

  it('computes Rear I/O, GPU video output, and Storage pin labels across real catalog specs', () => {
    const mbH81 = getMotherboardById('mb-asus-h81m-k')!;
    expect(getRearIoPortSummary(mbH81)).toEqual({
      videoLabels: ['HDMI', 'DP'],
      videoText: 'Rear I/O: HDMI · DP',
      usbLabels: ['USB Клав.', 'USB Мышь', 'USB Флешка'],
      usbText: 'USB: Клав. · Мышь · Флешка',
      summaryText: 'Rear I/O: HDMI · DP · USB: Клав. · Мышь · Флешка',
    });

    const mbHdmiDp = getMotherboardById('mb-msi-b550-a-pro')!;
    expect(getRearIoPortSummary(mbHdmiDp).videoLabels).toEqual(['HDMI', 'DP']);

    const mbNoVideo = getMotherboardById('mb-gb-970a-ds3p')!;
    expect(getRearIoPortSummary(mbNoVideo).videoText).toBe('Rear I/O: нет видео');
    expect(getRearIoPortSummary(null).videoText).toBe('Rear I/O: нет видео');

    const gpuHdmiDp = getGpuById('gpu-rx-6400')!;
    expect(getGpuVideoOutputLabels(gpuHdmiDp)).toEqual(['HDMI', 'DP']);
    expect(getGpuVideoOutputLabels(gpuHdmiDp, { compact: false })).toEqual([
      'HDMI',
      'DisplayPort',
    ]);
    expect(getGpuVideoOutputsSummary(gpuHdmiDp)).toBe('Видеовыходы GPU: HDMI · DP');
    expect(getGpuVideoOutputLabels(null)).toEqual([]);
    expect(getGpuVideoOutputsSummary(null)).toBe('Видеовыходы GPU: нет');

    expect(getStorageDrivePinLabels('SATA1')).toEqual({
      dataLabel: 'SATA1 · Data',
      dataSublabel: '7-pin SATA Data',
      dataAriaLabel:
        'Кабель 7-pin SATA Data для SATA1 — нажмите для подключения или снятия',
      powerLabel: 'SATA1 · Power',
      powerSublabel: '15-pin SATA Power',
      powerAriaLabel:
        'Кабель 15-pin SATA Power для SATA1 — нажмите для подключения или снятия',
    });
  });

  it('maintains strict zero-spoiler invariants across all port labels and catalog summaries', () => {
    const FORBIDDEN_SPOILER_PATTERNS = [
      /неисправ/i,
      /ошибк/i,
      /полом/i,
      /отключ/i,
      /не защёлкнут/i,
      /перекос/i,
      /подсказ/i,
      /заменит/i,
      /\bfault\b/i,
      /\berror\b/i,
      /\bbroken\b/i,
      /\bunseated\b/i,
      /\bspoiler\b/i,
      /\bmissing\b/i,
    ];

    const textsToCheck: string[] = [];
    for (const entry of R2_PORT_LABEL_INVENTORY) {
      textsToCheck.push(entry.label, entry.silkscreen);
      if (entry.sublabel) textsToCheck.push(entry.sublabel);
      if (entry.pinout) textsToCheck.push(...entry.pinout);
    }
    for (const desc of MONITOR_PORT_DESCRIPTORS) {
      textsToCheck.push(desc.label, desc.shortLabel, desc.specLabel, desc.silkscreen);
    }
    for (const mb of MOTHERBOARDS) {
      const rear = getRearIoPortSummary(mb);
      textsToCheck.push(rear.videoText, rear.usbText, rear.summaryText);
    }
    for (const gpu of GPUS) {
      textsToCheck.push(getGpuVideoOutputsSummary(gpu));
    }
    const sata1 = getStorageDrivePinLabels('SATA1');
    textsToCheck.push(
      sata1.dataLabel,
      sata1.dataSublabel,
      sata1.powerLabel,
      sata1.powerSublabel,
    );

    for (const text of textsToCheck) {
      for (const pattern of FORBIDDEN_SPOILER_PATTERNS) {
        expect(text).not.toMatch(pattern);
      }
    }
  });
});

describe('Web Audio feedback cues (victory chime & power-safety error buzz)', () => {
  it('plays ascending 3-tone victory chime and descending 2-tone safety error buzz safely', () => {
    const played: Array<{ type: string; freq: number }> = [];
    class FakeAudioContext {
      currentTime = 1.0;
      state: AudioContextState = 'running';
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator() {
        const osc = {
          type: 'sine',
          frequency: {
            setValueAtTime: (freq: number) => {
              played.push({ type: osc.type, freq });
            },
          },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        return osc;
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }

    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: { AudioContext: FakeAudioContext },
    });

    try {
      // Disabled calls must be silent no-ops
      playFaultResolvedSound(false);
      playPowerSafetyErrorSound(false);
      expect(played).toHaveLength(0);

      // Victory chime: 3 ascending warm triangle notes
      playFaultResolvedSound(true);
      expect(played).toHaveLength(3);
      expect(played.map((p) => p.type)).toEqual(['triangle', 'triangle', 'triangle']);
      expect(played[0]!.freq).toBeLessThan(played[1]!.freq);
      expect(played[1]!.freq).toBeLessThan(played[2]!.freq);

      // Power-safety warning: 2 distinct descending error tones
      played.length = 0;
      playPowerSafetyErrorSound(true);
      expect(played).toHaveLength(2);
      expect(played.map((p) => p.type)).toEqual(['sawtooth', 'sawtooth']);
      expect(played[0]!.freq).toBeGreaterThan(played[1]!.freq);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: prevWindow,
      });
    }
  });
});
