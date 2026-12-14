import type { GpuSpec, MonitorInput, MotherboardSpec } from '../types/hardware';

export const MONITOR_MIN_YAW = 0;
export const MONITOR_MAX_YAW = 180;
const SNAP_THRESHOLD_DEG = 12;

export const MONITOR_VIDEO_INPUTS: readonly MonitorInput[] = [
  'VGA',
  'HDMI',
  'DisplayPort',
];

export const MONITOR_HEAD_GEOMETRY = {
  width: 4.64,
  height: 3.44,
  depth: 0.2,
  centerY: 0.34,
  topY: 2.06,
  bottomY: -1.38,
  screenWidth: 4.44,
  screenHeight: 2.86,
  screenCenterY: 0.52,
  chinHeight: 0.36,
  chinCenterY: -1.09,
  overlayWidth: 4.44,
  overlayHeight: 3.22,
  overlayCenterY: 0.34,
  bezelSide: 0.1,
  bezelTop: 0.11,
  bezelBottom: 0.11,
  rearHousingWidth: 2.96,
  rearHousingHeight: 2.2,
  rearHousingDepth: 0.18,
  rearHousingCenterY: 0.22,
} as const;

export const MONITOR_STAND_GEOMETRY = {
  deskY: -2.28,
  vesaSize: 0.72,
  vesaCenterY: 0.24,
  vesaPlateDepth: 0.04,
  collarWidth: 0.38,
  collarHeight: 0.5,
  collarDepth: 0.24,
  collarTopY: 0.36,
  collarBottomY: -0.14,
  neckWidth: 0.28,
  neckHeight: 2.12,
  neckDepth: 0.16,
  neckTopY: -0.06,
  neckBottomY: -2.18,
  baseWidth: 1.96,
  baseHeight: 0.16,
  baseDepth: 1.18,
  baseTopY: -2.12,
  baseBottomY: -2.28,
} as const;

export const MONITOR_CAMERA_FOV = 36;
export const MONITOR_CAMERA_TARGET_Y =
  (MONITOR_HEAD_GEOMETRY.topY + MONITOR_STAND_GEOMETRY.deskY) / 2;

export interface MonitorPortDescriptor {
  id: MonitorInput | 'iec_c14' | 'power_switch';
  kind: 'video' | 'power_inlet' | 'power_switch';
  label: string;
  shortLabel: string;
  specLabel: string;
  silkscreen: string;
  pinTestId: string;
  rearButtonTestId?: string;
  frontButtonTestId?: string;
}

export const MONITOR_PORT_DESCRIPTORS: readonly MonitorPortDescriptor[] = [
  {
    id: 'VGA',
    kind: 'video',
    label: 'VGA',
    shortLabel: 'VGA',
    specLabel: 'D-Sub 15-pin',
    silkscreen: 'VGA',
    pinTestId: 'monitor-3d-pin-VGA',
    rearButtonTestId: 'monitor-rear-input-VGA',
  },
  {
    id: 'HDMI',
    kind: 'video',
    label: 'HDMI',
    shortLabel: 'HDMI',
    specLabel: 'HDMI Digital',
    silkscreen: 'HDMI',
    pinTestId: 'monitor-3d-pin-HDMI',
    rearButtonTestId: 'monitor-rear-input-HDMI',
  },
  {
    id: 'DisplayPort',
    kind: 'video',
    label: 'DisplayPort',
    shortLabel: 'DP',
    specLabel: 'DisplayPort',
    silkscreen: 'DisplayPort',
    pinTestId: 'monitor-3d-pin-DisplayPort',
    rearButtonTestId: 'monitor-rear-input-DisplayPort',
  },
  {
    id: 'iec_c14',
    kind: 'power_inlet',
    label: '220V IEC C14',
    shortLabel: '220V IEC C14',
    specLabel: 'AC 220V Inlet',
    silkscreen: '220V IEC C14',
    pinTestId: 'monitor-3d-tag-iec-c14',
  },
  {
    id: 'power_switch',
    kind: 'power_switch',
    label: 'Тумблер питания (I / O)',
    shortLabel: 'I / O',
    specLabel: 'Выключатель питания (I / O)',
    silkscreen: 'I / O',
    pinTestId: 'monitor-3d-pin-power',
    rearButtonTestId: 'monitor-rear-power-btn',
    frontButtonTestId: 'monitor-bezel-power-btn',
  },
];

export function clampMonitorYaw(deg: number): number {
  if (!Number.isFinite(deg)) {
    return MONITOR_MIN_YAW;
  }
  if (deg < MONITOR_MIN_YAW) {
    return MONITOR_MIN_YAW;
  }
  if (deg > MONITOR_MAX_YAW) {
    return MONITOR_MAX_YAW;
  }
  return deg;
}

export function isMonitorRearVisible(deg: number): boolean {
  return clampMonitorYaw(deg) > 90;
}

export function snapMonitorYaw(deg: number): number {
  const clamped = clampMonitorYaw(deg);
  if (clamped <= SNAP_THRESHOLD_DEG) {
    return MONITOR_MIN_YAW;
  }
  if (clamped >= MONITOR_MAX_YAW - SNAP_THRESHOLD_DEG) {
    return MONITOR_MAX_YAW;
  }
  return clamped;
}

export function computeMonitorCameraDistance(
  aspect: number,
  fovDeg: number,
  rearVisible: boolean,
): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const safeFovDeg =
    Number.isFinite(fovDeg) && fovDeg > 5 && fovDeg < 150
      ? fovDeg
      : MONITOR_CAMERA_FOV;
  const fovRad = (safeFovDeg * Math.PI) / 180;
  const tanHalfFov = Math.tan(fovRad / 2);

  const fitHeight = rearVisible ? 5.1 : 4.65;
  const fitWidth = rearVisible ? 5.75 : 5.05;

  return Math.max(
    fitHeight / 2 / tanHalfFov,
    fitWidth / 2 / (tanHalfFov * Math.max(0.55, safeAspect)),
  );
}

export function computeMonitorOverlayPerspectivePx(
  viewportHeight: number,
  fovDeg: number,
): number {
  const safeHeight =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1;
  const safeFovDeg =
    Number.isFinite(fovDeg) && fovDeg > 5 && fovDeg < 150
      ? fovDeg
      : MONITOR_CAMERA_FOV;
  const fovRad = (safeFovDeg * Math.PI) / 180;
  return safeHeight / 2 / Math.tan(fovRad / 2);
}

export interface MonitorFaceMetrics {
  yawDeg: number;
  rearVisible: boolean;
  opacity: number;
  face: 'front' | 'rear';
}

export function getMonitorFaceMetrics(deg: number): MonitorFaceMetrics {
  const yawDeg = clampMonitorYaw(deg);
  const rearVisible = isMonitorRearVisible(yawDeg);
  let opacity = 1;
  if (yawDeg >= 86 || rearVisible) {
    opacity = 0;
  } else if (yawDeg > 70) {
    opacity = Math.max(0, Math.min(1, 1 - (yawDeg - 70) / 16));
  }
  return {
    yawDeg,
    rearVisible,
    opacity,
    face: rearVisible ? 'rear' : 'front',
  };
}

export interface MonitorOverlayRectInput {
  viewportWidth: number;
  viewportHeight: number;
  cameraDistance: number;
  cameraTargetY?: number;
  fovDeg?: number;
  yawDeg: number;
}

export interface MonitorOverlayRect {
  left: number;
  top: number;
  width: number;
  height: number;
  perspPx: number;
  opacity: number;
  visible: boolean;
  transform: string;
}

export function computeMonitorOverlayRect({
  viewportWidth,
  viewportHeight,
  cameraDistance,
  cameraTargetY = MONITOR_CAMERA_TARGET_Y,
  fovDeg = MONITOR_CAMERA_FOV,
  yawDeg,
}: MonitorOverlayRectInput): MonitorOverlayRect {
  const safeW =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1;
  const safeH =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1;
  const safeDist =
    Number.isFinite(cameraDistance) &&
    cameraDistance > MONITOR_HEAD_GEOMETRY.depth
      ? cameraDistance
      : computeMonitorCameraDistance(
          safeW / safeH,
          fovDeg,
          isMonitorRearVisible(yawDeg),
        );

  const metrics = getMonitorFaceMetrics(yawDeg);
  const perspPx = computeMonitorOverlayPerspectivePx(safeH, fovDeg);
  const dz = safeDist - MONITOR_HEAD_GEOMETRY.depth / 2;
  const scale = perspPx / dz;

  const width = MONITOR_HEAD_GEOMETRY.overlayWidth * scale;
  const height = MONITOR_HEAD_GEOMETRY.overlayHeight * scale;
  const centerX = safeW * 0.5;
  const centerY =
    safeH * 0.5 -
    (MONITOR_HEAD_GEOMETRY.overlayCenterY - cameraTargetY) * scale;

  const roundedYaw = Math.round(metrics.yawDeg * 100) / 100;
  const transform =
    roundedYaw === 0
      ? 'none'
      : `perspective(${perspPx.toFixed(2)}px) rotateY(${roundedYaw}deg)`;

  return {
    left: centerX - width / 2,
    top: centerY - height / 2,
    width,
    height,
    perspPx,
    opacity: metrics.opacity,
    visible: !metrics.rearVisible,
    transform,
  };
}

export function resolveMonitorCableSelection(
  nextTarget: 'none' | 'mobo' | 'gpu',
  currentPort: MonitorInput | null,
  monitorInput: MonitorInput,
  mb: MotherboardSpec | null,
  gpu: GpuSpec | null,
): { target: 'none' | 'mobo' | 'gpu'; port: MonitorInput | null } {
  if (nextTarget === 'none') {
    return { target: 'none', port: null };
  }

  const rawPorts =
    nextTarget === 'gpu'
      ? (gpu?.videoOutputs ?? [])
      : (mb?.onboardVideoOutputs ?? []);

  const availablePorts = rawPorts.filter(
    (port): port is MonitorInput => port !== 'DVI-D',
  );

  const port: MonitorInput =
    currentPort && availablePorts.includes(currentPort)
      ? currentPort
      : availablePorts.includes(monitorInput)
        ? monitorInput
        : (availablePorts[0] ?? currentPort ?? monitorInput);

  return { target: nextTarget, port };
}
