import type { ZoomZoneId } from '../types/hardware';

export interface CameraPreset {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  maxOrbitYaw: number;
  maxOrbitPitch: number;
}

/**
 * Curated 3D camera viewpoints for the open-side PC tower and each close-up assembly.
 * Case coordinates:
 * - Open left side faces +Z
 * - Rear I/O & PSU back wall at x = -2.24
 * - Front drive bays & bezel at x = +2.24
 * - Bottom feet at y = -2.35, top panel at y = +2.24
 */
export const CASE_CAMERA_PRESETS: Record<ZoomZoneId, CameraPreset> = {
  overview: {
    position: [0.68, 0.14, 7.85],
    target: [0.02, -0.08, -0.05],
    fov: 38,
    // Keep overview orbit strictly on the open +Z side so it never peeks behind the -X rear panel
    maxOrbitYaw: 0.26,
    maxOrbitPitch: 0.22,
  },
  cpu_ram: {
    position: [1.04, 1.32, 2.46],
    target: [-0.14, 1.02, -0.42],
    fov: 37,
    maxOrbitYaw: 0.35,
    maxOrbitPitch: 0.22,
  },
  power_panel: {
    position: [1.18, 0.38, 3.72],
    target: [0.22, 0.34, -0.58],
    fov: 38,
    maxOrbitYaw: 0.34,
    maxOrbitPitch: 0.22,
  },
  gpu_pcie: {
    // Lower front-right angle reveals both the PCIe x16 gold edge fingers/latch AND the 6+2 power socket
    position: [1.26, -0.08, 2.52],
    target: [-0.46, -0.14, -0.18],
    fov: 38,
    maxOrbitYaw: 0.38,
    maxOrbitPitch: 0.28,
  },
  storage: {
    // Frames all 4 SATA drive cage bays AND the lower-right motherboard M.2 NVMe slot cleanly
    position: [-0.24, 0.16, 4.18],
    target: [0.92, 0.08, -0.14],
    fov: 40,
    maxOrbitYaw: 0.34,
    maxOrbitPitch: 0.22,
  },
  psu_io: {
    // Full-height rear view framing top Rear I/O, USB, GPU outputs, PSU IEC C14 & Rocker Switch cleanly
    position: [-8.75, -0.02, 0.72],
    target: [-2.24, -0.06, -0.02],
    fov: 42,
    maxOrbitYaw: 0.32,
    maxOrbitPitch: 0.2,
  },
};

export function clampOrbitAngles(
  yaw: number,
  pitch: number,
  zone: ZoomZoneId,
): { yaw: number; pitch: number } {
  const preset = CASE_CAMERA_PRESETS[zone];
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const safePitch = Number.isFinite(pitch) ? pitch : 0;
  return {
    yaw: Math.max(-preset.maxOrbitYaw, Math.min(preset.maxOrbitYaw, safeYaw)),
    pitch: Math.max(
      -preset.maxOrbitPitch,
      Math.min(preset.maxOrbitPitch, safePitch),
    ),
  };
}

export interface ProjectedHotspotInput {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResolvedHotspotPosition {
  id: string;
  x: number;
  y: number;
}

/**
 * Deterministic 2D label de-overlap solver.
 * Nudges any colliding projected HUD pins vertically/horizontally while strictly
 * keeping every pin inside the visible canvas viewport bounds.
 */
export function deoverlapHotspots(
  inputs: ProjectedHotspotInput[],
  viewportWidth: number,
  viewportHeight: number,
  padding: number | { top: number; right: number; bottom: number; left: number } = 8,
  gap = 6,
): ResolvedHotspotPosition[] {
  if (inputs.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return inputs.map((item) => ({ id: item.id, x: item.x, y: item.y }));
  }

  const pad =
    typeof padding === 'number'
      ? { top: padding, right: padding, bottom: padding, left: padding }
      : padding;

  const clampRect = (
    cx: number,
    cy: number,
    w: number,
    h: number,
  ): { x: number; y: number } => {
    const halfW = w / 2;
    const halfH = h / 2;
    const minX = Math.min(viewportWidth / 2, pad.left + halfW);
    const maxX = Math.max(viewportWidth / 2, viewportWidth - pad.right - halfW);
    const minY = Math.min(viewportHeight / 2, pad.top + halfH);
    const maxY = Math.max(viewportHeight / 2, viewportHeight - pad.bottom - halfH);
    return {
      x: Math.max(minX, Math.min(maxX, cx)),
      y: Math.max(minY, Math.min(maxY, cy)),
    };
  };

  const boxes = inputs.map((item) => {
    const clamped = clampRect(item.x, item.y, item.width, item.height);
    return {
      id: item.id,
      x: clamped.x,
      y: clamped.y,
      w: item.width,
      h: item.height,
    };
  });

  // Iterative pairwise separation (converges cleanly for 5-12 hotspots)
  for (let iter = 0; iter < 24; iter += 1) {
    let moved = false;
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDistX = (a.w + b.w) / 2 + gap;
        const minDistY = (a.h + b.h) / 2 + gap;
        const overlapX = minDistX - Math.abs(dx);
        const overlapY = minDistY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          // Prefer pushing along whichever axis needs smaller displacement
          if (overlapY <= overlapX) {
            const dirY = dy >= 0 ? 1 : -1;
            const shift = overlapY / 2 + 0.5;
            a.y -= dirY * shift;
            b.y += dirY * shift;
          } else {
            const dirX = dx >= 0 ? 1 : -1;
            const shift = overlapX / 2 + 0.5;
            a.x -= dirX * shift;
            b.x += dirX * shift;
          }

          const ca = clampRect(a.x, a.y, a.w, a.h);
          a.x = ca.x;
          a.y = ca.y;
          const cb = clampRect(b.x, b.y, b.w, b.h);
          b.x = cb.x;
          b.y = cb.y;
        }
      }
    }
    if (!moved) {
      break;
    }
  }

  return boxes.map((b) => ({
    id: b.id,
    x: Math.round(b.x),
    y: Math.round(b.y),
  }));
}
