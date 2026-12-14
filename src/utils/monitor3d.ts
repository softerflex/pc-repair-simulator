import type { GpuSpec, MonitorInput, MotherboardSpec } from '../types/hardware';

export const MONITOR_MIN_YAW = 0;
export const MONITOR_MAX_YAW = 180;
const SNAP_THRESHOLD_DEG = 22;

export const MONITOR_VIDEO_INPUTS: readonly MonitorInput[] = [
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
  rearHousingWidth: 3.28,
  rearHousingHeight: 2.16,
  rearHousingDepth: 0.18,
  rearHousingCenterY: 0.2,
} as const;

export const MONITOR_STAND_GEOMETRY = {
  deskY: -2.28,
  vesaSize: 0.66,
  vesaCenterY: 0.28,
  vesaPlateDepth: 0.04,
  collarWidth: 0.34,
  collarHeight: 0.48,
  collarDepth: 0.22,
  collarTopY: 0.36,
  collarBottomY: -0.12,
  neckWidth: 0.26,
  neckHeight: 2.12,
  neckDepth: 0.15,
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
export const MONITOR_REAR_CAMERA_TARGET_Y = -0.16;
/** Exact turntable-local Z plane of the recessed front HTML screen + chin overlay cavity. */
export const MONITOR_OVERLAY_LOCAL_Z = MONITOR_HEAD_GEOMETRY.depth / 2 - 0.004;

export interface MonitorPortDescriptor {
  id: MonitorInput | 'iec_c14';
  kind: 'video' | 'power_inlet';
  label: string;
  shortLabel: string;
  specLabel: string;
  silkscreen: string;
  pinTestId: string;
  rearButtonTestId?: string;
}

export const MONITOR_PORT_DESCRIPTORS: readonly MonitorPortDescriptor[] = [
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
    specLabel: 'Кабель питания 220В',
    silkscreen: '220V IEC C14',
    pinTestId: 'monitor-3d-ac-cord',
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

/**
 * Normalizes any continuous drag yaw into (-180, 180], so dragging left OR right
 * from 0° smoothly turns the monitor around to the rear (180°), and dragging either
 * direction from the rear smoothly returns to the front screen (0°).
 */
export function normalizeMonitorYaw(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (Math.abs(wrapped + 180) < 1e-9) {
    return 180;
  }
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

export function isMonitorRearVisible(deg: number): boolean {
  return Math.abs(normalizeMonitorYaw(deg)) > 90;
}

export function snapMonitorYaw(deg: number): number {
  const normalized = normalizeMonitorYaw(deg);
  const absYaw = Math.abs(normalized);
  if (absYaw <= SNAP_THRESHOLD_DEG) {
    return MONITOR_MIN_YAW;
  }
  if (MONITOR_MAX_YAW - absYaw <= SNAP_THRESHOLD_DEG) {
    return MONITOR_MAX_YAW;
  }
  return normalized;
}

/**
 * Smoothstep zoom factor [0..1] that smoothly glides the camera IN CLOSE to the
 * rear I/O and AC power bay as the user rotates past 92° toward 180°.
 */
export function getMonitorRearZoomFactor(yawDeg: number): number {
  const absYaw = Math.abs(normalizeMonitorYaw(yawDeg));
  const raw = (absYaw - 92) / 68;
  const clamped = Math.max(0, Math.min(1, raw));
  return clamped * clamped * (3 - 2 * clamped);
}

export function computeMonitorCameraTargetY(yawOrRear: number | boolean): number {
  const zoom =
    typeof yawOrRear === 'number'
      ? getMonitorRearZoomFactor(yawOrRear)
      : yawOrRear
        ? 1
        : 0;
  return (
    MONITOR_CAMERA_TARGET_Y +
    (MONITOR_REAR_CAMERA_TARGET_Y - MONITOR_CAMERA_TARGET_Y) * zoom
  );
}

export function computeMonitorCameraDistance(
  aspect: number,
  fovDeg: number,
  rearOrYaw: boolean | number,
): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const safeFovDeg =
    Number.isFinite(fovDeg) && fovDeg > 5 && fovDeg < 150
      ? fovDeg
      : MONITOR_CAMERA_FOV;
  const fovRad = (safeFovDeg * Math.PI) / 180;
  const tanHalfFov = Math.tan(fovRad / 2);

  const zoom =
    typeof rearOrYaw === 'number'
      ? getMonitorRearZoomFactor(rearOrYaw)
      : rearOrYaw
        ? 1
        : 0;

  // Front view frames full 24" display + stand boldly inside enlarged viewport; rear view zooms IN close onto port & AC bay!
  const fitHeight = 4.42 + (2.16 - 4.42) * zoom;
  const fitWidth = 4.82 + (3.54 - 4.82) * zoom;
  const rearPortPlaneOffset = 0.29 * zoom;

  const baseDist =
    Math.max(
      fitHeight / 2 / tanHalfFov,
      fitWidth / 2 / (tanHalfFov * Math.max(0.55, safeAspect)),
    ) + rearPortPlaneOffset;

  // On oblique front angles (e.g. ±30°..±65°), pull back proportionally to sin(|yaw|) so the
  // forward-swinging near bezel corner stays strictly inside the viewport with zero clipping.
  // Strictly 0 at 0° and 180° so flat front & zoomed rear distances remain identical.
  let obliquePullback = 0;
  if (typeof rearOrYaw === 'number') {
    const absYawRad =
      (Math.abs(normalizeMonitorYaw(rearOrYaw)) * Math.PI) / 180;
    const sinYaw = Math.sin(absYawRad);
    obliquePullback =
      (1 - zoom) * ((MONITOR_HEAD_GEOMETRY.width / 2) * sinYaw * 1.12);
  }

  return baseDist + obliquePullback;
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
  const yawDeg = normalizeMonitorYaw(deg);
  const absYaw = Math.abs(yawDeg);
  const rearVisible = absYaw > 90;
  let opacity = 1;
  if (absYaw >= 86 || rearVisible) {
    opacity = 0;
  } else if (absYaw > 70) {
    opacity = Math.max(0, Math.min(1, 1 - (absYaw - 70) / 16));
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

export interface MonitorScreenPoint {
  x: number;
  y: number;
}

export interface MonitorOverlayCorners {
  topLeft: MonitorScreenPoint;
  topRight: MonitorScreenPoint;
  bottomRight: MonitorScreenPoint;
  bottomLeft: MonitorScreenPoint;
}

export interface MonitorOverlayRect {
  left: number;
  top: number;
  width: number;
  height: number;
  perspPx: number;
  opacity: number;
  visible: boolean;
  transformOrigin: string;
  transform: string;
  corners: MonitorOverlayCorners;
}

function formatCssMatrixNumber(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-10) {
    return '0';
  }
  return value.toFixed(8);
}

/**
 * Projects the exact 4 3D corners of the monitor front screen+chin overlay cavity
 * (`z = MONITOR_OVERLAY_LOCAL_Z`) through the exact Three.js turntable Y rotation
 * and PerspectiveCamera pinhole projection.
 */
export function computeMonitorOverlayCorners({
  viewportWidth,
  viewportHeight,
  cameraDistance,
  cameraTargetY = MONITOR_CAMERA_TARGET_Y,
  fovDeg = MONITOR_CAMERA_FOV,
  yawDeg,
}: MonitorOverlayRectInput): MonitorOverlayCorners {
  const safeW =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1;
  const safeH =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1;
  const safeDist =
    Number.isFinite(cameraDistance) &&
    cameraDistance > MONITOR_HEAD_GEOMETRY.depth
      ? cameraDistance
      : computeMonitorCameraDistance(safeW / safeH, fovDeg, yawDeg);

  const metrics = getMonitorFaceMetrics(yawDeg);
  const perspPx = computeMonitorOverlayPerspectivePx(safeH, fovDeg);
  const yawRad = (metrics.yawDeg * Math.PI) / 180;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  const halfW = MONITOR_HEAD_GEOMETRY.overlayWidth / 2;
  const topY =
    MONITOR_HEAD_GEOMETRY.overlayCenterY +
    MONITOR_HEAD_GEOMETRY.overlayHeight / 2;
  const botY =
    MONITOR_HEAD_GEOMETRY.overlayCenterY -
    MONITOR_HEAD_GEOMETRY.overlayHeight / 2;
  const lz = MONITOR_OVERLAY_LOCAL_Z;

  const projectLocal = (lx: number, ly: number): MonitorScreenPoint => {
    // Matches Three.js Object3D.rotation.y = yawRad exactly
    const wx = lx * cosY + lz * sinY;
    const wy = ly;
    const wz = -lx * sinY + lz * cosY;
    const depth = Math.max(0.05, safeDist - wz);
    return {
      x: safeW * 0.5 + (wx / depth) * perspPx,
      y: safeH * 0.5 - ((wy - cameraTargetY) / depth) * perspPx,
    };
  };

  return {
    topLeft: projectLocal(-halfW, topY),
    topRight: projectLocal(halfW, topY),
    bottomRight: projectLocal(halfW, botY),
    bottomLeft: projectLocal(-halfW, botY),
  };
}

/**
 * Paul Heckbert exact closed-form 8-DOF planar homography mapping local quad
 * `[0, srcW] × [0, srcH]` (with `transform-origin: 0 0`) onto the 4 exact destination points
 * `[(x0,y0), (x1,y1), (x2,y2), (x3,y3)]`, emitted as column-major CSS `matrix3d(...)`.
 */
function computeQuadHomographyMatrix3d(
  srcW: number,
  srcH: number,
  q0: MonitorScreenPoint,
  q1: MonitorScreenPoint,
  q2: MonitorScreenPoint,
  q3: MonitorScreenPoint,
): string {
  if (srcW <= 1e-6 || srcH <= 1e-6) {
    return 'none';
  }
  const x0 = q0.x;
  const y0 = q0.y;
  const x1 = q1.x;
  const y1 = q1.y;
  const x2 = q2.x;
  const y2 = q2.y;
  const x3 = q3.x;
  const y3 = q3.y;

  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;

  const det = dx1 * dy2 - dx2 * dy1;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) {
    return 'none';
  }

  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const h = (dx1 * dy3 - dx3 * dy1) / det;

  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;

  // Scale source coordinates from [0, srcW] x [0, srcH] to unit square [0, 1]^2
  const A = a / srcW;
  const B = b / srcH;
  const C = c;
  const D = d / srcW;
  const E = e / srcH;
  const F = f;
  const G = g / srcW;
  const H = h / srcH;

  // Column-major 4x4 CSS matrix3d:
  // col1=[A, D, 0, G], col2=[B, E, 0, H], col3=[0, 0, 1, 0], col4=[C, F, 0, 1]
  return `matrix3d(${[
    A,
    D,
    0,
    G,
    B,
    E,
    0,
    H,
    0,
    0,
    1,
    0,
    C,
    F,
    0,
    1,
  ]
    .map(formatCssMatrixNumber)
    .join(', ')})`;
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
      : computeMonitorCameraDistance(safeW / safeH, fovDeg, yawDeg);

  const metrics = getMonitorFaceMetrics(yawDeg);
  const perspPx = computeMonitorOverlayPerspectivePx(safeH, fovDeg);

  // Freeze the HTML overlay's CSS layout box strictly to the yaw = 0° reference framing so
  // BIOS / POST / OS UI NEVER reflows, wraps buttons, or shifts text while rotating in 3D!
  const baseDist = computeMonitorCameraDistance(safeW / safeH, fovDeg, 0);
  const baseDz = baseDist - MONITOR_OVERLAY_LOCAL_Z;
  const baseScale = perspPx / baseDz;

  const width = MONITOR_HEAD_GEOMETRY.overlayWidth * baseScale;
  const height = MONITOR_HEAD_GEOMETRY.overlayHeight * baseScale;
  const centerX = safeW * 0.5;
  const centerY =
    safeH * 0.5 -
    (MONITOR_HEAD_GEOMETRY.overlayCenterY - MONITOR_CAMERA_TARGET_Y) *
      baseScale;
  const left = centerX - width / 2;
  const top = centerY - height / 2;

  const corners = computeMonitorOverlayCorners({
    viewportWidth: safeW,
    viewportHeight: safeH,
    cameraDistance: safeDist,
    cameraTargetY,
    fovDeg,
    yawDeg,
  });

  const roundedYaw = Math.round(metrics.yawDeg * 100) / 100;
  const isAtBasePose =
    roundedYaw === 0 &&
    Math.abs(safeDist - baseDist) < 1e-4 &&
    Math.abs(cameraTargetY - MONITOR_CAMERA_TARGET_Y) < 1e-4;
  let transform = 'none';
  if (!isAtBasePose && !metrics.rearVisible) {
    transform = computeQuadHomographyMatrix3d(
      width,
      height,
      { x: corners.topLeft.x - left, y: corners.topLeft.y - top },
      { x: corners.topRight.x - left, y: corners.topRight.y - top },
      { x: corners.bottomRight.x - left, y: corners.bottomRight.y - top },
      { x: corners.bottomLeft.x - left, y: corners.bottomLeft.y - top },
    );
  }

  return {
    left,
    top,
    width,
    height,
    perspPx,
    opacity: metrics.opacity,
    visible: !metrics.rearVisible,
    transformOrigin: '0 0',
    transform,
    corners,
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
    (port): port is MonitorInput => port === 'HDMI' || port === 'DisplayPort',
  );

  const port: MonitorInput =
    currentPort && availablePorts.includes(currentPort)
      ? currentPort
      : availablePorts.includes(monitorInput)
        ? monitorInput
        : (availablePorts[0] ?? currentPort ?? monitorInput);

  return { target: nextTarget, port };
}
