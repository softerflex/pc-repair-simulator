import type { GpuSpec, MonitorInput, MotherboardSpec } from '../types/hardware';

export const MONITOR_MIN_YAW = 0;
export const MONITOR_MAX_YAW = 180;
const SNAP_THRESHOLD_DEG = 12;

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
