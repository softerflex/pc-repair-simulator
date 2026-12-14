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
    position: [0.96, 1.24, 2.52],
    target: [-0.12, 1.02, -0.42],
    fov: 37,
    maxOrbitYaw: 0.35,
    maxOrbitPitch: 0.22,
  },
  power_panel: {
    position: [1.08, 0.38, 3.52],
    target: [0.22, 0.35, -0.58],
    fov: 39,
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
    // Closer, brighter framing of SATA drive bays (7-pin Data + 15-pin Power), motherboard SATA1..4 & M.2 NVMe
    position: [0.18, 0.22, 3.68],
    target: [0.96, 0.14, -0.16],
    fov: 39,
    maxOrbitYaw: 0.34,
    maxOrbitPitch: 0.22,
  },
  psu_io: {
    // Tighter full-height rear framing for Rear I/O, USB, GPU outputs, PSU IEC C14 & Rocker Switch
    position: [-8.18, -0.04, 0.52],
    target: [-2.24, -0.04, -0.02],
    fov: 43,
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

export const DEFAULT_DEOVERLAP_MAX_ITERATIONS = 48;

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
  maxIterations = DEFAULT_DEOVERLAP_MAX_ITERATIONS,
): ResolvedHotspotPosition[] {
  if (inputs.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return inputs.map((item) => ({ id: item.id, x: item.x, y: item.y }));
  }

  const safeMaxIterations =
    Number.isFinite(maxIterations) && maxIterations > 0
      ? Math.floor(maxIterations)
      : DEFAULT_DEOVERLAP_MAX_ITERATIONS;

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

  const availableWidth = Math.max(0, viewportWidth - pad.left - pad.right);
  const availableHeight = Math.max(0, viewportHeight - pad.top - pad.bottom);
  const midX = (pad.left + viewportWidth - pad.right) / 2;
  const midY = (pad.top + viewportHeight - pad.bottom) / 2;

  const trySeparateAxis = (
    a: (typeof boxes)[number],
    b: (typeof boxes)[number],
    axis: 'x' | 'y',
    overlap: number,
  ): {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    hitWall: boolean;
    movedDist: number;
  } => {
    const delta = axis === 'y' ? b.y - a.y : b.x - a.x;
    const mid = axis === 'y' ? midY : midX;
    const posA = axis === 'y' ? a.y : a.x;
    const dir =
      Math.abs(delta) >= 0.5 ? (delta >= 0 ? 1 : -1) : posA <= mid ? 1 : -1;
    const halfShift = overlap / 2 + 0.5;

    let ax = a.x;
    let ay = a.y;
    let bx = b.x;
    let by = b.y;

    if (axis === 'y') {
      ay -= dir * halfShift;
      by += dir * halfShift;
    } else {
      ax -= dir * halfShift;
      bx += dir * halfShift;
    }

    let ca = clampRect(ax, ay, a.w, a.h);
    let cb = clampRect(bx, by, b.w, b.h);

    const aWasClamped =
      axis === 'y' ? Math.abs(ca.y - ay) > 0.05 : Math.abs(ca.x - ax) > 0.05;
    const bWasClamped =
      axis === 'y' ? Math.abs(cb.y - by) > 0.05 : Math.abs(cb.x - bx) > 0.05;

    // If one box hit a viewport bound, transfer remaining push to the opposite box
    if (aWasClamped && !bWasClamped) {
      const lost = axis === 'y' ? Math.abs(ca.y - ay) : Math.abs(ca.x - ax);
      if (axis === 'y') {
        cb = clampRect(cb.x, cb.y + dir * lost, b.w, b.h);
      } else {
        cb = clampRect(cb.x + dir * lost, cb.y, b.w, b.h);
      }
    } else if (bWasClamped && !aWasClamped) {
      const lost = axis === 'y' ? Math.abs(cb.y - by) : Math.abs(cb.x - bx);
      if (axis === 'y') {
        ca = clampRect(ca.x, ca.y - dir * lost, a.w, a.h);
      } else {
        ca = clampRect(ca.x - dir * lost, ca.y, a.w, a.h);
      }
    }

    const movedDist =
      Math.hypot(ca.x - a.x, ca.y - a.y) + Math.hypot(cb.x - b.x, cb.y - b.y);
    return {
      ax: ca.x,
      ay: ca.y,
      bx: cb.x,
      by: cb.y,
      hitWall: aWasClamped || bWasClamped,
      movedDist,
    };
  };

  // Iterative pairwise separation (up to 48 iterations so crowded zones converge cleanly)
  for (let iter = 0; iter < safeMaxIterations; iter += 1) {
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
          const prevAx = a.x;
          const prevAy = a.y;
          const prevBx = b.x;
          const prevBy = b.y;

          const primaryAxis: 'x' | 'y' = overlapY <= overlapX ? 'y' : 'x';
          const fallbackAxis: 'x' | 'y' = primaryAxis === 'y' ? 'x' : 'y';
          const primaryOverlap = primaryAxis === 'y' ? overlapY : overlapX;
          const fallbackOverlap = fallbackAxis === 'y' ? overlapY : overlapX;
          const fallbackFitsViewport =
            fallbackAxis === 'x'
              ? minDistX <= availableWidth
              : minDistY <= availableHeight;

          let chosen = trySeparateAxis(a, b, primaryAxis, primaryOverlap);

          // If either box hits a viewport edge on the primary axis (e.g. a crowded vertical
          // column pinned against top/bottom), spread along the perpendicular axis into open space
          if (chosen.hitWall && fallbackFitsViewport) {
            const alt = trySeparateAxis(a, b, fallbackAxis, fallbackOverlap);
            if (!alt.hitWall || alt.movedDist > chosen.movedDist + 0.5) {
              chosen = alt;
            }
          }

          a.x = chosen.ax;
          a.y = chosen.ay;
          b.x = chosen.bx;
          b.y = chosen.by;

          if (
            Math.abs(a.x - prevAx) >= 0.05 ||
            Math.abs(a.y - prevAy) >= 0.05 ||
            Math.abs(b.x - prevBx) >= 0.05 ||
            Math.abs(b.y - prevBy) >= 0.05
          ) {
            moved = true;
          }
        }
      }
    }
    if (!moved) {
      break;
    }
  }

  // Deterministic cleanup pass: if any crowded pair remained trapped in a multi-box
  // oscillation after pairwise relaxation, relocate only the colliding box to the
  // closest collision-free position inside the padded viewport.
  const hasOverlapWith = (
    idx: number,
    cx: number,
    cy: number,
    requiredGap: number,
    ignoreSet?: Set<number>,
  ): boolean => {
    const target = boxes[idx];
    const rx = Math.round(cx);
    const ry = Math.round(cy);
    for (let k = 0; k < boxes.length; k += 1) {
      if (k === idx || ignoreSet?.has(k)) continue;
      const other = boxes[k];
      const minDistX = (target.w + other.w) / 2 + requiredGap;
      const minDistY = (target.h + other.h) / 2 + requiredGap;
      if (
        Math.abs(rx - Math.round(other.x)) < minDistX &&
        Math.abs(ry - Math.round(other.y)) < minDistY
      ) {
        return true;
      }
    }
    return false;
  };

  const collidingIndices: number[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const minDistX = (a.w + b.w) / 2 + Math.min(gap, 1);
      const minDistY = (a.h + b.h) / 2 + Math.min(gap, 1);
      if (
        Math.abs(Math.round(a.x) - Math.round(b.x)) < minDistX &&
        Math.abs(Math.round(a.y) - Math.round(b.y)) < minDistY
      ) {
        if (!collidingIndices.includes(j)) {
          collidingIndices.push(j);
        }
      }
    }
  }

  if (collidingIndices.length > 0) {
    const unresolved = new Set<number>(collidingIndices);
    for (const idx of collidingIndices) {
      unresolved.delete(idx);
      const box = boxes[idx];
      const orig = inputs[idx];
      const halfW = box.w / 2;
      const halfH = box.h / 2;
      const minX = Math.min(viewportWidth / 2, pad.left + halfW);
      const maxX = Math.max(viewportWidth / 2, viewportWidth - pad.right - halfW);
      const minY = Math.min(viewportHeight / 2, pad.top + halfH);
      const maxY = Math.max(viewportHeight / 2, viewportHeight - pad.bottom - halfH);

      const candidates: Array<{ x: number; y: number }> = [
        { x: box.x, y: box.y },
      ];

      for (let k = 0; k < boxes.length; k += 1) {
        if (k === idx || unresolved.has(k)) continue;
        const other = boxes[k];
        const stepX = (box.w + other.w) / 2 + gap;
        const stepY = (box.h + other.h) / 2 + gap;
        candidates.push(
          { x: other.x + stepX, y: box.y },
          { x: other.x - stepX, y: box.y },
          { x: other.x + stepX, y: other.y },
          { x: other.x - stepX, y: other.y },
          { x: box.x, y: other.y + stepY },
          { x: box.x, y: other.y - stepY },
          { x: other.x, y: other.y + stepY },
          { x: other.x, y: other.y - stepY },
        );
      }

      const step = 18;
      for (let gy = minY; gy <= maxY + 0.5; gy += step) {
        const cy = Math.min(maxY, gy);
        for (let gx = minX; gx <= maxX + 0.5; gx += step) {
          const cx = Math.min(maxX, gx);
          candidates.push({ x: cx, y: cy });
        }
      }

      let bestPos: { x: number; y: number } | null = null;
      let bestDist = Number.POSITIVE_INFINITY;

      for (const reqGap of [gap, Math.min(gap, 2), 0]) {
        for (const cand of candidates) {
          const clamped = clampRect(cand.x, cand.y, box.w, box.h);
          if (!hasOverlapWith(idx, clamped.x, clamped.y, reqGap, unresolved)) {
            const dist = Math.hypot(clamped.x - orig.x, clamped.y - orig.y);
            if (dist < bestDist) {
              bestDist = dist;
              bestPos = clamped;
            }
          }
        }
        if (bestPos) break;
      }

      if (bestPos) {
        box.x = bestPos.x;
        box.y = bestPos.y;
      }
    }
  }

  return boxes.map((b) => ({
    id: b.id,
    x: Math.round(b.x),
    y: Math.round(b.y),
  }));
}
