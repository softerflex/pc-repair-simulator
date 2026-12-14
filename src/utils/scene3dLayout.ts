import type { StorageInterface, ZoomZoneId } from '../types/hardware';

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
    // Frames CPU socket, exposed IHS/paste, lifted cooler park spot, top AIO radiator, CPU_FAN & all DIMM slots
    position: [0.84, 1.18, 2.95],
    target: [-0.26, 0.98, -0.42],
    fov: 38,
    maxOrbitYaw: 0.35,
    maxOrbitPitch: 0.22,
  },
  power_panel: {
    // Frames CPU_PWR1 8-pin, ATX_PWR1 24-pin, JFP1/F_PANEL, BAT1 CR2032 holder & loose coin battery on PSU shroud
    position: [1.08, 0.24, 3.74],
    target: [0.14, 0.2, -0.58],
    fov: 40,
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
    // Full-height rear framing showing Rear I/O, USB, GPU outputs, PSU IEC C14/Switch AND workbench desk beside tower
    position: [-8.75, 0.42, 0.42],
    target: [-2.24, -0.18, -0.02],
    fov: 45,
    maxOrbitYaw: 0.32,
    maxOrbitPitch: 0.2,
  },
};

export interface CameraZoomBounds {
  minZoom: number;
  maxZoom: number;
  maxPanHorizontal: number;
  maxPanVertical: number;
}

/**
 * Per-zone camera zoom and pan bounds.
 * Allows smooth macro inspection up to 4.0x with full pan reach across
 * top Rear I/O, middle GPU bracket, bottom PSU IEC C14 / I-O switch, and loose desk cables.
 */
export const CASE_CAMERA_ZOOM_BOUNDS: Record<ZoomZoneId, CameraZoomBounds> = {
  overview: {
    minZoom: 1.0,
    maxZoom: 4.0,
    maxPanHorizontal: 2.1,
    maxPanVertical: 2.0,
  },
  cpu_ram: {
    minZoom: 1.0,
    maxZoom: 4.0,
    maxPanHorizontal: 1.25,
    maxPanVertical: 1.15,
  },
  power_panel: {
    minZoom: 1.0,
    maxZoom: 4.0,
    maxPanHorizontal: 1.35,
    maxPanVertical: 1.45,
  },
  gpu_pcie: {
    minZoom: 1.0,
    maxZoom: 4.0,
    maxPanHorizontal: 1.35,
    maxPanVertical: 1.1,
  },
  storage: {
    minZoom: 1.0,
    maxZoom: 4.0,
    maxPanHorizontal: 1.35,
    maxPanVertical: 1.3,
  },
  psu_io: {
    minZoom: 1.0,
    maxZoom: 4.0,
    maxPanHorizontal: 1.95,
    maxPanVertical: 2.38,
  },
};

export function clampCameraZoom(zoom: number, zone: ZoomZoneId): number {
  const bounds = CASE_CAMERA_ZOOM_BOUNDS[zone];
  if (!Number.isFinite(zoom)) {
    return bounds.minZoom;
  }
  return Math.max(bounds.minZoom, Math.min(bounds.maxZoom, zoom));
}

export function computeZoomStep(
  currentZoom: number,
  deltaY: number,
  zone: ZoomZoneId,
): number {
  const safeCurrent = clampCameraZoom(currentZoom, zone);
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return safeCurrent;
  }
  const clampedDelta = Math.max(-240, Math.min(240, deltaY));
  const factor = Math.exp(-clampedDelta * 0.0018);
  return clampCameraZoom(safeCurrent * factor, zone);
}

export function computeCameraDistanceForZoom(
  baseDistance: number,
  zoom: number,
  zone: ZoomZoneId,
): number {
  const safeDist =
    Number.isFinite(baseDistance) && baseDistance > 0.25 ? baseDistance : 1;
  const safeZoom = clampCameraZoom(zoom, zone);
  return safeDist / safeZoom;
}

export function clampCameraPan(
  panH: number,
  panV: number,
  zoom: number,
  zone: ZoomZoneId,
): { panH: number; panV: number } {
  const bounds = CASE_CAMERA_ZOOM_BOUNDS[zone];
  const safeZoom = clampCameraZoom(zoom, zone);
  const safeH = Number.isFinite(panH) ? panH : 0;
  const safeV = Number.isFinite(panV) ? panV : 0;

  // Automatically ease pan back to center when zoomed out to 1.0x
  if (safeZoom <= bounds.minZoom + 0.01) {
    return { panH: 0, panV: 0 };
  }

  const panRamp = Math.min(
    1.35,
    Math.max(0.25, (bounds.maxZoom - bounds.minZoom) * 0.45),
  );
  const panScale = Math.min(1, Math.max(0, (safeZoom - bounds.minZoom) / panRamp));
  const limitH = bounds.maxPanHorizontal * panScale;
  const limitV = bounds.maxPanVertical * panScale;

  return {
    panH: Math.max(-limitH, Math.min(limitH, safeH)),
    panV: Math.max(-limitV, Math.min(limitV, safeV)),
  };
}

/**
 * Computes next pan offsets when zooming with the mouse wheel so zooming IN
 * glides smoothly toward the port under the cursor, and zooming OUT smoothly
 * re-centers to the default framing.
 */
export function computeZoomPanOnWheel(params: {
  panH: number;
  panV: number;
  prevZoom: number;
  nextZoom: number;
  ndcX: number;
  ndcY: number;
  baseDistance: number;
  fovDeg: number;
  aspect: number;
  zone: ZoomZoneId;
}): { panH: number; panV: number } {
  const {
    panH,
    panV,
    prevZoom,
    nextZoom,
    ndcX,
    ndcY,
    baseDistance,
    fovDeg,
    aspect,
    zone,
  } = params;
  const safePrev = clampCameraZoom(prevZoom, zone);
  const safeNext = clampCameraZoom(nextZoom, zone);
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1.3;
  const safeFov = Number.isFinite(fovDeg) && fovDeg > 10 && fovDeg < 120 ? fovDeg : 42;
  const safeDist = Number.isFinite(baseDistance) && baseDistance > 0.2 ? baseDistance : 5;
  const safeNdcX = Number.isFinite(ndcX) ? Math.max(-1, Math.min(1, ndcX)) : 0;
  const safeNdcY = Number.isFinite(ndcY) ? Math.max(-1, Math.min(1, ndcY)) : 0;

  if (safeNext <= safePrev) {
    return clampCameraPan(panH, panV, safeNext, zone);
  }

  const halfH = safeDist * Math.tan(((safeFov * Math.PI) / 180) / 2);
  const halfW = halfH * safeAspect;
  const invDelta = 1 / safePrev - 1 / safeNext;

  return clampCameraPan(
    panH + safeNdcX * halfW * invDelta,
    panV + safeNdcY * halfH * invDelta,
    safeNext,
    zone,
  );
}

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

/** Vertical world Y coordinates for the 4 front drive-cage shelves (0 = top, 2 = 2nd from bottom, 3 = bottom). */
export const STORAGE_BAY_Y_COORDS = [0.96, 0.4, -0.16, -0.72] as const;

/**
 * Assigns each SATA drive in `drives` to a distinct shelf index in `[0..3]`:
 * - When both `SATA_25_SSD` and `SATA_35_HDD` are present:
 *   SSDs fill top shelves first (`[0, 1, 3, 2]`) and 3.5" HDDs start on bay `2`
 *   (2nd shelf from bottom: `[2, 3, 1, 0]`), leaving shelf `1` cleanly open between
 *   the classic 1 SSD + 1 HDD pair so cables and pins never bunch.
 * - When all SATA drives share one form factor (e.g. 2 SSDs or 2 HDDs):
 *   drives space across `[0, 2, 1, 3]` so 2 drives never crowd adjacent shelves.
 */
export function assignSataDriveBayIndices(
  drives: ReadonlyArray<{ interface: StorageInterface }>,
): number[] {
  if (drives.length === 0) {
    return [];
  }

  const hasSsd = drives.some((d) => d.interface === 'SATA_25_SSD');
  const hasHdd = drives.some((d) => d.interface === 'SATA_35_HDD');
  const isMixed = hasSsd && hasHdd;

  const ssdOrder = [0, 1, 3, 2];
  const hddOrder = [2, 3, 1, 0];
  const sameTypeOrder = [0, 2, 1, 3];
  const used = new Set<number>();

  return drives.map((drive, idx) => {
    const order = isMixed
      ? drive.interface === 'SATA_35_HDD'
        ? hddOrder
        : ssdOrder
      : sameTypeOrder;
    const chosen = order.find((bay) => !used.has(bay));
    if (chosen !== undefined) {
      used.add(chosen);
      return chosen;
    }
    return idx % STORAGE_BAY_Y_COORDS.length;
  });
}
