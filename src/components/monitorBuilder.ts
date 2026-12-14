import * as THREE from 'three';
import { isFaultResolved, type RigAction } from '../engine';
import type { MonitorInput } from '../types/hardware';
import type { RigState } from '../types/rig';
import {
  MONITOR_HEAD_GEOMETRY,
  MONITOR_PORT_DESCRIPTORS,
  MONITOR_STAND_GEOMETRY,
} from '../utils/monitor3d';
import { MONITOR_PORT_LABELS } from '../utils/portLabels';

export interface MonitorRearAnchor {
  id: MonitorInput | 'iec_c14';
  kind: 'video' | 'power_inlet';
  testId: string;
  label: string;
  sublabel?: string;
  ariaLabel: string;
  localPos: THREE.Vector3;
  interactive: boolean;
}

export interface BuiltMonitorScene {
  root: THREE.Group;
  turntable: THREE.Group;
  screenMesh: THREE.Mesh;
  screenCanvas: HTMLCanvasElement | null;
  screenCtx: CanvasRenderingContext2D | null;
  screenTexture: THREE.CanvasTexture | null;
  bezelLedMat: THREE.MeshStandardMaterial;
  iecRimMat: THREE.MeshStandardMaterial;
  iecLedMat: THREE.MeshStandardMaterial;
  acCordGroup: THREE.Group;
  cableGroup: THREE.Group;
  portSocketPositions: Record<MonitorInput, THREE.Vector3>;
  portRingMats: Record<MonitorInput, THREE.MeshStandardMaterial>;
  rearAnchors: MonitorRearAnchor[];
  interactiveMeshes: THREE.Object3D[];
  updateDynamicState: (state: RigState, animate?: boolean) => void;
  stepAnimations: (dtSec: number) => boolean;
  hasActiveAnimations: () => boolean;
  setHoveredHitId: (hitId: string | null, state: RigState) => void;
  dispose: () => void;
}

const monitorStaticTextureCache = new Map<string, THREE.CanvasTexture>();

function createCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function getCachedCanvasTexture(
  cacheKey: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const existing = monitorStaticTextureCache.get(cacheKey);
  if (existing) {
    return existing;
  }
  const created = createCanvasTexture(width, height, draw);
  if (created) {
    monitorStaticTextureCache.set(cacheKey, created);
  }
  return created;
}

/** High-DPI authentic 3-slot female IEC C13 connector face for the unplugged monitor power plug */
function createIecC13FaceTexture(): THREE.CanvasTexture | null {
  return getCachedCanvasTexture('monitor:iec-c13-face:512x384', 512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#181d25';
    ctx.fillRect(0, 0, w, h);

    // Outer beveled trapezoidal IEC C13 female housing rim
    ctx.fillStyle = '#090c10';
    ctx.beginPath();
    ctx.moveTo(82, 26);
    ctx.lineTo(w - 82, 26);
    ctx.lineTo(w - 28, 96);
    ctx.lineTo(w - 28, h - 26);
    ctx.lineTo(28, h - 26);
    ctx.lineTo(28, 96);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 10;
    ctx.stroke();

    // Three unmistakable recessed IEC C13 female pin slots with inner gleaming brass contact clips
    const slots: Array<[number, number]> = [
      [w * 0.28, h * 0.62], // Neutral (left)
      [w * 0.5, h * 0.34], // Earth (top center)
      [w * 0.72, h * 0.62], // Live (right)
    ];
    for (const [sx, sy] of slots) {
      ctx.fillStyle = '#020408';
      ctx.fillRect(sx - 24, sy - 58, 48, 116);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 5;
      ctx.strokeRect(sx - 24, sy - 58, 48, 116);
      // Inner gleaming brass contact edges inside each slot
      ctx.fillStyle = '#f5be36';
      ctx.fillRect(sx - 12, sy - 38, 7, 76);
      ctx.fillRect(sx + 5, sy - 38, 7, 76);
    }
  });
}

/** High-DPI matte badge label printed on the unplugged 220V IEC C13 monitor power plug */
function createPowerPlugBadgeTexture(): THREE.CanvasTexture | null {
  return getCachedCanvasTexture('monitor:iec-c13-badge:512x320', 512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#1d222b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // Top amber accent strip
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(18, 18, w - 36, 30);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 116px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('220V', w / 2, h * 0.5);

    ctx.fillStyle = '#fde68a';
    ctx.font = '700 48px Consolas, monospace';
    ctx.fillText('IEC C13', w / 2, h * 0.8);
  });
}

/** High-DPI recessed dark HDMI/DP contact pin texture */
function createDigitalPortInteriorTexture(
  kind: 'HDMI' | 'DisplayPort',
): THREE.CanvasTexture | null {
  return getCachedCanvasTexture(`monitor:port-interior:${kind}:512x192`, 512, 192, (ctx, w, h) => {
    ctx.fillStyle = '#070a0f';
    ctx.fillRect(0, 0, w, h);

    // Inner contact wafer bar
    const barY = kind === 'HDMI' ? 80 : 96;
    const barH = 34;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(42, barY, w - 84, barH);

    // Gleaming gold contact teeth across wafer
    const pinCount = 10;
    const spacing = (w - 124) / pinCount;
    ctx.fillStyle = '#f8c33c';
    for (let i = 0; i < pinCount; i += 1) {
      const px = 66 + i * spacing;
      ctx.fillRect(px, barY + 5, spacing * 0.58, barH - 10);
    }

    // Top metallic shell bevel highlight
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  });
}

/** High-DPI (2048×1344) matte ultra-sharp technical silkscreen on the monitor's rear housing */
function createRearSilkscreenTexture(
  housingWidth: number,
  housingHeight: number,
  housingCenterY: number,
  portCoords: Record<MonitorInput, { x: number; y: number }>,
  iecCoord: { x: number; y: number },
): THREE.CanvasTexture | null {
  const cacheKey = `monitor:rear-silkscreen:${housingWidth.toFixed(3)}:${housingHeight.toFixed(3)}:${housingCenterY.toFixed(3)}:${portCoords.HDMI.x},${portCoords.HDMI.y}:${portCoords.DisplayPort.x},${portCoords.DisplayPort.y}:${iecCoord.x},${iecCoord.y}`;
  return getCachedCanvasTexture(cacheKey, 2048, 1344, (ctx, w, h) => {
    // Deep matte graphite-slate enclosure for maximum contrast with razor-sharp white typography
    ctx.fillStyle = '#222831';
    ctx.fillRect(0, 0, w, h);

    // Molded bevel border
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    // Subtle divider lines separating Left Video Bay | Center VESA | Right Power Bay
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.37, 136);
    ctx.lineTo(w * 0.37, h - 60);
    ctx.moveTo(w * 0.63, 136);
    ctx.lineTo(w * 0.63, h - 60);
    ctx.stroke();

    // Crisp bold top model & VESA header markings
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 40px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('DISPLAY 24" IPS FHD', 54, 78);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 32px Consolas, monospace';
    ctx.fillText('VESA 100×100', w / 2, 78);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 30px Consolas, monospace';
    ctx.fillText('AC 220V ~ 50/60Hz', w - 54, 78);

    // Helper mapping turntable local (x, y) to texture pixels on the -Z rear plane (local +X is viewer LEFT!)
    const toPx = (lx: number, ly: number) => ({
      cx: (0.5 - lx / housingWidth) * w,
      cy: (0.5 - (ly - housingCenterY) / housingHeight) * h,
    });

    // Helper drawing an ultra-crisp dark engraved silkscreen callout plate directly on the housing
    const drawCallout = (
      title: string,
      sub: string,
      x: number,
      y: number,
      align: 'left' | 'right',
      accentColor: string,
      targetEdgeX: number,
    ) => {
      ctx.save();
      const maxBoxW = Math.max(210, Math.abs(targetEdgeX - x) - 24);
      let titleSize = 38;
      ctx.font = `800 ${titleSize}px "Segoe UI", Consolas, sans-serif`;
      while (ctx.measureText(title).width + 44 > maxBoxW && titleSize > 26) {
        titleSize -= 2;
        ctx.font = `800 ${titleSize}px "Segoe UI", Consolas, sans-serif`;
      }
      const titleW = ctx.measureText(title).width;
      ctx.font = '700 24px Consolas, monospace';
      const subW = ctx.measureText(sub).width;
      const boxW = Math.min(maxBoxW, Math.max(titleW, subW) + 40);
      const boxH = 104;
      const boxX = align === 'left' ? x : x - boxW;
      const boxY = y - boxH / 2;

      // Deep matte black engraved plate with bright border & bold accent bar
      ctx.fillStyle = '#0d1218';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.58)';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      ctx.fillStyle = accentColor;
      ctx.fillRect(align === 'left' ? boxX : boxX + boxW - 10, boxY, 10, boxH);

      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      const textX = align === 'left' ? boxX + 20 : boxX + boxW - 20;
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${titleSize}px "Segoe UI", Consolas, sans-serif`;
      ctx.fillText(title, textX, y - 18);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 24px Consolas, monospace';
      ctx.fillText(sub, textX, y + 24);

      // Crisp horizontal guide tick connecting silkscreen callout directly to the 3D port bay edge
      const lineStartX = align === 'left' ? boxX + boxW + 6 : boxX - 6;
      if (
        (align === 'left' && targetEdgeX > lineStartX + 6) ||
        (align === 'right' && targetEdgeX < lineStartX - 6)
      ) {
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(lineStartX, y);
        ctx.lineTo(targetEdgeX, y);
        ctx.stroke();

        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.arc(targetEdgeX, y, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    // ==================== LEFT BAY: VIDEO INPUTS (HDMI & DisplayPort ONLY) ====================
    ctx.textAlign = 'left';
    ctx.fillStyle = '#bae6fd';
    ctx.font = '800 34px Consolas, monospace';
    ctx.fillText('ВИДЕОВХОДЫ (VIDEO IN)', 44, 412);

    // Port plate outer left edge on texture (local x = 0.70 + 0.30 = 1.00)
    const videoPlateLeftEdgePx = toPx(1.02, 0).cx;

    const videoLabels: Array<{
      port: MonitorInput;
      title: string;
      sub: string;
      accent: string;
    }> = [
      {
        port: 'HDMI',
        title: MONITOR_PORT_LABELS.hdmi.silkscreen,
        sub: 'HDMI · Цифровой',
        accent: '#f59e0b',
      },
      {
        port: 'DisplayPort',
        title: 'DisplayPort',
        sub: 'DP · Цифровой',
        accent: '#38bdf8',
      },
    ];

    for (const item of videoLabels) {
      const p = toPx(portCoords[item.port].x, portCoords[item.port].y);
      drawCallout(
        item.title,
        item.sub,
        42,
        p.cy,
        'left',
        item.accent,
        videoPlateLeftEdgePx,
      );
    }

    // ==================== RIGHT BAY: PLUGGABLE 220V IEC C14 AC POWER ONLY ====================
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 34px Consolas, monospace';
    ctx.fillText('ПИТАНИЕ (AC 220V)', w - 44, 412);

    const powerPlateRightEdgePx = toPx(-1.04, 0).cx;
    const iecPx = toPx(iecCoord.x, iecCoord.y);

    drawCallout(
      '220V IEC C14',
      'Питание ~220В',
      w - 42,
      iecPx.cy,
      'right',
      '#f59e0b',
      powerPlateRightEdgePx,
    );
  });
}

/** Creates an authentic trapezoidal HDMI metal port shell geometry extruded along -Z */
function createTrapezoidShellGeometry(
  topW: number,
  botW: number,
  h: number,
  depth: number,
  notchBottomLeft = false,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hwTop = topW / 2;
  const hwBot = botW / 2;
  const hh = h / 2;

  if (notchBottomLeft) {
    // Classic DisplayPort rectangle with single bottom-left 45° chamfered corner
    const notch = h * 0.36;
    shape.moveTo(-hwTop, hh);
    shape.lineTo(hwTop, hh);
    shape.lineTo(hwTop, -hh);
    shape.lineTo(-hwTop + notch, -hh);
    shape.lineTo(-hwTop, -hh + notch);
    shape.closePath();
  } else {
    // Classic HDMI symmetric trapezoid (wider top, chamfered lower corners)
    const stepY = -hh * 0.25;
    shape.moveTo(-hwTop, hh);
    shape.lineTo(hwTop, hh);
    shape.lineTo(hwTop, stepY);
    shape.lineTo(hwBot, -hh);
    shape.lineTo(-hwBot, -hh);
    shape.lineTo(-hwTop, stepY);
    shape.closePath();
  }

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  // Center along Z so extrusion spans [-depth/2, +depth/2]
  geom.translate(0, 0, -depth / 2);
  return geom;
}

/** Creates an authentic octagonal IEC C14 220V power inlet surround */
function createOctagonGeometry(
  w: number,
  h: number,
  chamfer: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const c = Math.min(chamfer, hw * 0.5, hh * 0.5);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, hh);
  shape.lineTo(hw - c, hh);
  shape.lineTo(hw, hh - c);
  shape.lineTo(hw, -hh);
  shape.lineTo(-hw, -hh);
  shape.lineTo(-hw, hh - c);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
  });
  geom.translate(0, 0, -depth / 2);
  return geom;
}

function drawScreenMirrorCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: RigState,
): void {
  const { screenPhase, monitor, postResult, installedOsConfig } = state;
  const hideSpoilers = state.mode === 'training' && !isFaultResolved(state);

  if (screenPhase === 'off') {
    ctx.fillStyle = monitor.powerOn ? '#090d13' : '#05070a';
    ctx.fillRect(0, 0, w, h);
    if (monitor.powerOn || !hideSpoilers) {
      ctx.fillStyle = monitor.powerOn ? '#d99626' : '#4b5563';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2 - 14, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 16px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        monitor.powerOn ? 'STANDBY' : 'POWER OFF',
        w / 2,
        h / 2 + 16,
      );
    }
    return;
  }

  if (screenPhase === 'no_signal') {
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#11161f';
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = 2;
    ctx.fillRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4);
    ctx.strokeRect(w * 0.18, h * 0.3, w * 0.64, h * 0.4);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 22px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NO SIGNAL', w / 2, h * 0.46);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 15px Consolas, monospace';
    ctx.fillText(`INPUT: ${monitor.inputSource}`, w / 2, h * 0.58);
    return;
  }

  if (screenPhase === 'post_error' || screenPhase === 'boot_error') {
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(127, 29, 29, 0.35)';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.fillRect(28, 64, w - 56, h - 128);
    ctx.strokeRect(28, 64, w - 56, h - 128);
    ctx.fillStyle = '#fca5a5';
    ctx.font = '700 22px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      screenPhase === 'boot_error'
        ? 'BOOT FAILURE'
        : postResult.errorCode === 'missing_gpu_power'
          ? 'GPU POWER'
          : 'POST ERROR',
      46,
      110,
    );
    ctx.fillStyle = '#f8fafc';
    ctx.font = '500 14px Consolas, monospace';
    ctx.fillText(
      (postResult.errorMessageRu ?? 'System check stopped').slice(0, 44),
      46,
      152,
    );
    return;
  }

  if (screenPhase === 'bios') {
    ctx.fillStyle = '#0c1b33';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#173057';
    ctx.fillRect(0, 0, w, 38);
    ctx.fillStyle = '#122645';
    ctx.fillRect(0, 38, w, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('UEFI BIOS UTILITY', 18, 25);
    ctx.strokeStyle = '#284673';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 82, w / 2 - 26, h - 118);
    ctx.strokeRect(w / 2 + 8, 82, w / 2 - 26, h - 118);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 13px Consolas, monospace';
    ctx.fillText('MAIN / MONITOR / BOOT', 28, 108);
    ctx.fillText('SYSTEM STATUS', w / 2 + 20, 108);
    return;
  }

  if (screenPhase === 'os_installer') {
    ctx.fillStyle = '#f6f4ef';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1b365d';
    ctx.fillRect(0, 0, w, 54);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 17px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('UEFI / GPT OS INSTALLER', 20, 33);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#b9b09f';
    ctx.lineWidth = 2;
    ctx.fillRect(24, 76, w - 48, h - 108);
    ctx.strokeRect(24, 76, w - 48, h - 108);
    return;
  }

  if (screenPhase === 'os_desktop') {
    ctx.fillStyle = '#d8e2ec';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#b8c4d1';
    ctx.lineWidth = 2;
    ctx.fillRect(22, 22, w - 44, h - 82);
    ctx.strokeRect(22, 22, w - 44, h - 82);
    ctx.fillStyle = '#edf1f5';
    ctx.fillRect(22, 22, w - 44, 34);
    ctx.fillStyle = '#1c1f24';
    ctx.font = '700 15px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(installedOsConfig.osEditionLabelRu, 34, 44);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(22, h - 46, w - 44, 30);
    return;
  }

  // post_logo / boot_menu
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 26px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    screenPhase === 'boot_menu' ? 'BBS BOOT MENU' : 'UEFI POST',
    30,
    66,
  );
  ctx.fillStyle = '#9ca3af';
  ctx.font = '600 14px Consolas, monospace';
  ctx.fillText(`VIDEO: ${monitor.inputSource}`, 30, 100);
}

export function updateMonitorScreenTexture(
  built: BuiltMonitorScene,
  state: RigState,
): void {
  if (!built.screenCtx || !built.screenCanvas || !built.screenTexture) {
    return;
  }
  drawScreenMirrorCanvas(
    built.screenCtx,
    built.screenCanvas.width,
    built.screenCanvas.height,
    state,
  );
  built.screenTexture.needsUpdate = true;
}

function tagInteractive(
  obj: THREE.Object3D,
  hitId: string,
  action: RigAction,
): void {
  obj.traverse((child) => {
    child.userData.hitId = hitId;
    child.userData.action = action;
  });
}

export function buildMonitorScene(initialState: RigState): BuiltMonitorScene {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const interactiveMeshes: THREE.Object3D[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture | null>(t: T): T => {
    if (t) textures.push(t);
    return t;
  };

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material | THREE.Material[],
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // ==================== SHARED MATERIALS ====================
  const matDesk = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2dcd0,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const matCaseOuter = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x313842,
      roughness: 0.5,
      metalness: 0.3,
    }),
  );
  const matCaseTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.42,
      metalness: 0.48,
    }),
  );
  const matPlasticBlack = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.56,
      metalness: 0.12,
    }),
  );
  const matPlugDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x252b34,
      roughness: 0.44,
      metalness: 0.16,
    }),
  );
  const matBrushedAlum = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd2db,
      roughness: 0.28,
      metalness: 0.74,
    }),
  );
  const matChrome = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.2,
      metalness: 0.86,
    }),
  );
  const matIoPlate = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbec6d0,
      roughness: 0.34,
      metalness: 0.65,
    }),
  );
  const matGold = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4bd38,
      emissive: 0x382504,
      emissiveIntensity: 0.35,
      roughness: 0.24,
      metalness: 0.75,
    }),
  );
  const matWireBlack = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d2128,
      roughness: 0.5,
      metalness: 0.08,
    }),
  );
  const matHitProxy = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );

  // ==================== 1. WORKBENCH PLANE & CONTACT SHADOW ====================
  const desk = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(24, 18)),
    matDesk,
  );
  desk.rotation.x = -Math.PI / 2;
  desk.position.set(0, MONITOR_STAND_GEOMETRY.deskY, 0);
  root.add(desk);

  const shadowTex = getCachedCanvasTexture(
    'monitor:desk-shadow:256x256',
    256,
    256,
    (ctx, w, h) => {
      const grad = ctx.createRadialGradient(
        w / 2,
        h / 2,
        18,
        w / 2,
        h / 2,
        w / 2,
      );
      grad.addColorStop(0, 'rgba(24, 27, 32, 0.26)');
      grad.addColorStop(0.65, 'rgba(24, 27, 32, 0.11)');
      grad.addColorStop(1, 'rgba(24, 27, 32, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },
  );
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(shadowTex ? { map: shadowTex } : {}),
      transparent: true,
      opacity: shadowTex ? 1 : 0.14,
      color: shadowTex ? 0xffffff : 0x181b20,
      depthWrite: false,
    }),
  );
  const contactShadow = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(2.65, 1.75)),
    shadowMat,
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, MONITOR_STAND_GEOMETRY.deskY + 0.004, -0.18);
  root.add(contactShadow);

  // ==================== 2. TURNTABLE ASSEMBLY ====================
  const turntable = new THREE.Group();
  root.add(turntable);

  // ==================== 3. SCULPTED 3D MONITOR HEAD ====================
  const H = MONITOR_HEAD_GEOMETRY;
  const halfW = H.width / 2;
  const halfD = H.depth / 2;

  // Backing enclosure behind recessed screen cavity
  addBox(
    turntable,
    H.screenWidth,
    H.overlayHeight,
    H.depth - 0.025,
    matCaseOuter,
    0,
    H.centerY,
    -0.0125,
  );

  // Outer sculpted bezel walls
  addBox(
    turntable,
    H.width,
    H.bezelTop,
    H.depth,
    matPlasticBlack,
    0,
    H.topY - H.bezelTop / 2,
    0,
  );
  addBox(
    turntable,
    H.width,
    H.bezelBottom,
    H.depth,
    matPlasticBlack,
    0,
    H.bottomY + H.bezelBottom / 2,
    0,
  );
  addBox(
    turntable,
    H.bezelSide,
    H.overlayHeight,
    H.depth,
    matPlasticBlack,
    -halfW + H.bezelSide / 2,
    H.centerY,
    0,
  );
  addBox(
    turntable,
    H.bezelSide,
    H.overlayHeight,
    H.depth,
    matPlasticBlack,
    halfW - H.bezelSide / 2,
    H.centerY,
    0,
  );

  // Chamfered metallic-graphite perimeter frame rails
  addBox(
    turntable,
    H.width + 0.04,
    0.032,
    H.depth + 0.012,
    matCaseTrim,
    0,
    H.topY + 0.012,
    0,
  );
  addBox(
    turntable,
    H.width + 0.04,
    0.032,
    H.depth + 0.012,
    matCaseTrim,
    0,
    H.bottomY - 0.012,
    0,
  );
  addBox(
    turntable,
    0.032,
    H.height + 0.04,
    H.depth + 0.012,
    matCaseTrim,
    -halfW - 0.012,
    H.centerY,
    0,
  );
  addBox(
    turntable,
    0.032,
    H.height + 0.04,
    H.depth + 0.012,
    matCaseTrim,
    halfW + 0.012,
    H.centerY,
    0,
  );

  // Integrated lower bezel chin + physical 3D power status LED dome (no bezel power button)
  addBox(
    turntable,
    H.screenWidth,
    H.chinHeight,
    0.028,
    matPlasticBlack,
    0,
    H.chinCenterY,
    halfD - 0.014,
  );
  addBox(
    turntable,
    H.screenWidth,
    0.014,
    0.01,
    matCaseTrim,
    0,
    H.chinCenterY + H.chinHeight / 2,
    halfD - 0.004,
  );

  const bezelLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x374151,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.3,
    }),
  );
  const bezelLed = new THREE.Mesh(
    trackGeom(new THREE.SphereGeometry(0.034, 14, 10)),
    bezelLedMat,
  );
  bezelLed.position.set(1.92, H.chinCenterY, halfD + 0.004);
  turntable.add(bezelLed);

  // Reusable in-place 1024x640 screen CanvasTexture mirror inside recessed screen cavity
  let screenCanvas: HTMLCanvasElement | null = null;
  let screenCtx: CanvasRenderingContext2D | null = null;
  let screenTexture: THREE.CanvasTexture | null = null;

  if (typeof document !== 'undefined') {
    screenCanvas = document.createElement('canvas');
    screenCanvas.width = 1024;
    screenCanvas.height = 640;
    screenCtx = screenCanvas.getContext('2d');
    if (screenCtx) {
      drawScreenMirrorCanvas(screenCtx, 1024, 640, initialState);
    }
    screenTexture = trackTex(new THREE.CanvasTexture(screenCanvas));
    if (screenTexture) {
      screenTexture.colorSpace = THREE.SRGBColorSpace;
      screenTexture.anisotropy = 16;
      screenTexture.minFilter = THREE.LinearMipmapLinearFilter;
      screenTexture.magFilter = THREE.LinearFilter;
      screenTexture.generateMipmaps = true;
      screenTexture.needsUpdate = true;
    }
  }

  const screenMat = trackMat(
    new THREE.MeshStandardMaterial({
      ...(screenTexture
        ? { map: screenTexture, emissiveMap: screenTexture }
        : {}),
      color: screenTexture ? 0xffffff : 0x0b0e14,
      emissive: 0xffffff,
      emissiveIntensity: 0.42,
      roughness: 0.35,
      metalness: 0.04,
    }),
  );
  const screenMesh = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(H.screenWidth, H.screenHeight)),
    screenMat,
  );
  screenMesh.position.set(0, H.screenCenterY, halfD - 0.022);
  turntable.add(screenMesh);

  // ==================== 4. STAND, VESA 100×100 MOUNT & BASE ====================
  const S = MONITOR_STAND_GEOMETRY;

  // Tapered mid-rear shroud bridging panel to electronics housing
  addBox(
    turntable,
    3.86,
    2.64,
    0.08,
    matCaseOuter,
    0,
    H.rearHousingCenterY + 0.04,
    -halfD - 0.04,
  );

  // Main rear electronics housing (3.28 x 2.16 x 0.18)
  const rearHousingCenterZ = -halfD - H.rearHousingDepth / 2;
  addBox(
    turntable,
    H.rearHousingWidth,
    H.rearHousingHeight,
    H.rearHousingDepth,
    matCaseOuter,
    0,
    H.rearHousingCenterY,
    rearHousingCenterZ,
  );

  // Sculpted upper cooling louver vents across top of rear housing
  for (let i = 0; i < 6; i += 1) {
    addBox(
      turntable,
      2.62,
      0.024,
      0.026,
      matPlasticBlack,
      0,
      H.rearHousingCenterY + H.rearHousingHeight / 2 - 0.28 - i * 0.048,
      rearHousingCenterZ - H.rearHousingDepth / 2 - 0.008,
    );
  }

  // VESA 100x100 mount plate + 4 metallic Phillips screws
  const vesaZ =
    rearHousingCenterZ - H.rearHousingDepth / 2 - S.vesaPlateDepth / 2;
  addBox(
    turntable,
    S.vesaSize,
    S.vesaSize,
    S.vesaPlateDepth,
    matCaseTrim,
    0,
    S.vesaCenterY,
    vesaZ,
  );
  for (const sx of [-0.24, 0.24]) {
    for (const sy of [S.vesaCenterY - 0.24, S.vesaCenterY + 0.24]) {
      const screw = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.028, 0.028, 0.032, 12)),
        matChrome,
      );
      screw.rotation.x = Math.PI / 2;
      screw.position.set(sx, sy, vesaZ - S.vesaPlateDepth / 2 - 0.008);
      turntable.add(screw);
    }
  }

  // Swivel collar attached directly to VESA plate
  const collarCenterY = (S.collarTopY + S.collarBottomY) / 2;
  const collarZ = vesaZ - S.vesaPlateDepth / 2 - S.collarDepth / 2 + 0.02;
  addBox(
    turntable,
    S.collarWidth,
    S.collarHeight,
    S.collarDepth,
    matPlasticBlack,
    0,
    collarCenterY,
    collarZ,
  );

  // Brushed aluminum stand neck column
  const neckCenterY = (S.neckTopY + S.neckBottomY) / 2;
  const neckZ = collarZ - 0.04;
  addBox(
    turntable,
    S.neckWidth,
    S.neckHeight,
    S.neckDepth,
    matBrushedAlum,
    0,
    neckCenterY,
    neckZ,
  );
  // Dark cable-routing channel groove on rear of neck
  addBox(
    turntable,
    0.095,
    1.56,
    0.032,
    matPlasticBlack,
    0,
    neckCenterY + 0.05,
    neckZ - S.neckDepth / 2 - 0.008,
  );

  // Weighted desk base resting flush on deskY
  const baseCenterY = (S.baseTopY + S.baseBottomY) / 2;
  const baseZ = -0.18;
  addBox(
    turntable,
    S.baseWidth,
    S.baseHeight,
    S.baseDepth,
    matBrushedAlum,
    0,
    baseCenterY,
    baseZ,
  );
  addBox(
    turntable,
    S.baseWidth + 0.04,
    0.026,
    S.baseDepth + 0.04,
    matPlasticBlack,
    0,
    S.baseBottomY + 0.013,
    baseZ,
  );

  // ==================== 5. REAR SILKSCREEN, REALISTIC 3D PORTS & PLUGGABLE 220V IEC C14 ====================
  const rearFaceZ = rearHousingCenterZ - H.rearHousingDepth / 2;

  // Well-spaced coordinates on rear housing (remember: local +X is viewer LEFT when rotated 180°!)
  // Left bay: 2 centered large digital video ports (HDMI + DisplayPort ONLY)
  // Right bay: centered pluggable 220V IEC C14 inlet (NO rocker switch; cord plugged = monitor ON)
  const portCoords: Record<MonitorInput, { x: number; y: number }> = {
    HDMI: { x: 0.7, y: 0.02 },
    DisplayPort: { x: 0.7, y: -0.44 },
  };
  const iecCoord = { x: -0.72, y: -0.1 };

  const rearSilkTex = createRearSilkscreenTexture(
    H.rearHousingWidth - 0.06,
    H.rearHousingHeight - 0.06,
    H.rearHousingCenterY,
    portCoords,
    iecCoord,
  );
  // Matte low-metalness surface prevents specular glare from washing out crisp silkscreen typography
  const rearSilkMat = trackMat(
    new THREE.MeshStandardMaterial({
      ...(rearSilkTex ? { map: rearSilkTex } : {}),
      color: rearSilkTex ? 0xffffff : 0x222831,
      roughness: 0.74,
      metalness: 0.04,
    }),
  );
  const rearSilkPlane = new THREE.Mesh(
    trackGeom(
      new THREE.PlaneGeometry(
        H.rearHousingWidth - 0.06,
        H.rearHousingHeight - 0.06,
      ),
    ),
    rearSilkMat,
  );
  rearSilkPlane.rotation.y = Math.PI;
  rearSilkPlane.position.set(0, H.rearHousingCenterY, rearFaceZ - 0.004);
  turntable.add(rearSilkPlane);

  // Left Video Bay: recessed brushed-aluminum I/O shield plate framing the 2 centered digital ports!
  addBox(
    turntable,
    0.6,
    1.08,
    0.024,
    matPlasticBlack,
    0.7,
    -0.21,
    rearFaceZ - 0.014,
  );
  addBox(
    turntable,
    0.54,
    1.02,
    0.028,
    matIoPlate,
    0.7,
    -0.21,
    rearFaceZ - 0.018,
  );

  // Right AC Power Bay: matching recessed metallic plate framing the pluggable 220V IEC C14 inlet
  addBox(
    turntable,
    0.6,
    1.08,
    0.024,
    matPlasticBlack,
    -0.72,
    -0.21,
    rearFaceZ - 0.014,
  );
  addBox(
    turntable,
    0.54,
    1.02,
    0.028,
    matIoPlate,
    -0.72,
    -0.21,
    rearFaceZ - 0.018,
  );

  const hdmiInnerTex = createDigitalPortInteriorTexture('HDMI');
  const matHdmiInner = trackMat(
    new THREE.MeshStandardMaterial({
      ...(hdmiInnerTex ? { map: hdmiInnerTex } : {}),
      color: hdmiInnerTex ? 0xffffff : 0x0b0e14,
      roughness: 0.38,
      metalness: 0.16,
    }),
  );

  const dpInnerTex = createDigitalPortInteriorTexture('DisplayPort');
  const matDpInner = trackMat(
    new THREE.MeshStandardMaterial({
      ...(dpInnerTex ? { map: dpInnerTex } : {}),
      color: dpInnerTex ? 0xffffff : 0x0b0e14,
      roughness: 0.38,
      metalness: 0.16,
    }),
  );

  const portSocketPositions = {} as Record<MonitorInput, THREE.Vector3>;
  const portRingMats = {} as Record<MonitorInput, THREE.MeshStandardMaterial>;

  (['HDMI', 'DisplayPort'] as MonitorInput[]).forEach((port) => {
    const coord = portCoords[port];
    const pGroup = new THREE.Group();
    turntable.add(pGroup);

    const ringMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2b323c,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.38,
        metalness: 0.52,
      }),
    );
    portRingMats[port] = ringMat;

    // Outer status/selection indicator bezel around port
    addBox(
      pGroup,
      0.48,
      0.28,
      0.026,
      ringMat,
      coord.x,
      coord.y,
      rearFaceZ - 0.032,
    );

    if (port === 'HDMI') {
      // Authentic beveled trapezoidal HDMI Type-A chrome outer shroud + deep black cavity + gleaming gold contact bar!
      const hdmiShell = new THREE.Mesh(
        trackGeom(createTrapezoidShellGeometry(0.38, 0.28, 0.145, 0.038, false)),
        matChrome,
      );
      hdmiShell.position.set(coord.x, coord.y, rearFaceZ - 0.048);
      pGroup.add(hdmiShell);

      const hdmiCavity = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.295, 0.084, 0.026)),
        [
          matPlasticBlack,
          matPlasticBlack,
          matPlasticBlack,
          matPlasticBlack,
          matPlasticBlack,
          matHdmiInner,
        ],
      );
      hdmiCavity.position.set(coord.x, coord.y + 0.006, rearFaceZ - 0.068);
      pGroup.add(hdmiCavity);

      addBox(
        pGroup,
        0.225,
        0.022,
        0.028,
        matGold,
        coord.x,
        coord.y + 0.006,
        rearFaceZ - 0.072,
      );
    } else {
      // Authentic asymmetric DisplayPort chrome shell with single notched corner + deep dark cavity + gold contacts!
      const dpShell = new THREE.Mesh(
        trackGeom(createTrapezoidShellGeometry(0.38, 0.38, 0.155, 0.038, true)),
        matChrome,
      );
      dpShell.position.set(coord.x, coord.y, rearFaceZ - 0.048);
      pGroup.add(dpShell);

      const dpCavity = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.295, 0.092, 0.026)),
        [
          matPlasticBlack,
          matPlasticBlack,
          matPlasticBlack,
          matPlasticBlack,
          matPlasticBlack,
          matDpInner,
        ],
      );
      dpCavity.position.set(coord.x, coord.y + 0.002, rearFaceZ - 0.068);
      pGroup.add(dpCavity);

      addBox(
        pGroup,
        0.225,
        0.022,
        0.028,
        matGold,
        coord.x,
        coord.y - 0.004,
        rearFaceZ - 0.072,
      );
    }

    // Invisible generous click hitbox spanning port + nearby silkscreen label so clicking is effortless!
    addBox(
      pGroup,
      0.98,
      0.38,
      0.18,
      matHitProxy,
      coord.x + 0.18,
      coord.y,
      rearFaceZ - 0.06,
    );

    portSocketPositions[port] = new THREE.Vector3(
      coord.x,
      coord.y,
      rearFaceZ - 0.068,
    );

    tagInteractive(pGroup, `monitor-3d-port-${port}`, {
      type: 'SET_MONITOR_INPUT',
      inputSource: port,
    });
    interactiveMeshes.push(pGroup);
  });

  // Right Rear Bay: Pluggable Octagonal 220V IEC C14 Inlet + Dynamic C13 Power Cord (NO rocker switch!)
  const acBayGroup = new THREE.Group();
  turntable.add(acBayGroup);

  const iecRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd2db,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.3,
      metalness: 0.68,
    }),
  );

  // Subtle emerald SMD power indicator dot above the IEC C14 socket (lit when 220V cord is connected)
  const iecLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x374151,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.28,
      metalness: 0.15,
    }),
  );
  const iecLedCollar = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.044, 0.044, 0.018, 16)),
    matPlasticBlack,
  );
  iecLedCollar.rotation.x = Math.PI / 2;
  iecLedCollar.position.set(iecCoord.x, iecCoord.y + 0.27, rearFaceZ - 0.032);
  acBayGroup.add(iecLedCollar);

  const iecLedDot = new THREE.Mesh(
    trackGeom(new THREE.SphereGeometry(0.029, 14, 10)),
    iecLedMat,
  );
  iecLedDot.position.set(iecCoord.x, iecCoord.y + 0.27, rearFaceZ - 0.04);
  acBayGroup.add(iecLedDot);

  // Highlightable metallic trim collar around IEC C14 socket
  addBox(
    acBayGroup,
    0.46,
    0.36,
    0.028,
    iecRimMat,
    iecCoord.x,
    iecCoord.y,
    rearFaceZ - 0.032,
  );
  // Authentic octagonal recessed matte-black IEC C14 socket cavity
  const iecOct = new THREE.Mesh(
    trackGeom(createOctagonGeometry(0.39, 0.29, 0.072, 0.048)),
    matPlasticBlack,
  );
  iecOct.position.set(iecCoord.x, iecCoord.y, rearFaceZ - 0.046);
  acBayGroup.add(iecOct);

  // Generous invisible hitbox spanning the IEC C14 socket + its right-side silkscreen label!
  addBox(
    acBayGroup,
    1.08,
    0.48,
    0.22,
    matHitProxy,
    iecCoord.x - 0.24,
    iecCoord.y,
    rearFaceZ - 0.07,
  );

  const toggleMonitorPowerAction: RigAction = { type: 'TOGGLE_MONITOR_POWER' };
  tagInteractive(acBayGroup, 'monitor-3d-ac-cord', toggleMonitorPowerAction);
  interactiveMeshes.push(acBayGroup);

  // Shared materials for the animated plugged/unplugged 220V IEC C13 power cord
  const matAcPlugBody = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x252b34,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.44,
      metalness: 0.16,
    }),
  );
  const matBrassProng = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf6c440,
      emissive: 0x5c3c06,
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.82,
    }),
  );
  // Permanent 3 gleaming brass prongs inside the recessed IEC C14 cavity:
  // enclosed naturally when C13 plug is seated, revealed smoothly as plug slides out along -Z!
  const prongCoords: Array<[number, number, number]> = [
    [iecCoord.x + 0.088, iecCoord.y - 0.028, 0.072], // Neutral (viewer left)
    [iecCoord.x, iecCoord.y + 0.042, 0.08], // Earth (top center)
    [iecCoord.x - 0.088, iecCoord.y - 0.028, 0.072], // Live (viewer right)
  ];
  for (const [px, py, pLen] of prongCoords) {
    const prong = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.028, 0.098, pLen)),
      matBrassProng,
    );
    prong.position.set(px, py, rearFaceZ - 0.062);
    tagInteractive(prong, 'monitor-3d-ac-cord', toggleMonitorPowerAction);
    acBayGroup.add(prong);
  }

  const c13FaceTex = createIecC13FaceTexture();
  const matC13Face = trackMat(
    new THREE.MeshStandardMaterial({
      ...(c13FaceTex ? { map: c13FaceTex } : {}),
      color: 0xffffff,
      roughness: 0.56,
      metalness: 0.08,
    }),
  );
  const c13BadgeTex = createPowerPlugBadgeTexture();
  const matC13Badge = trackMat(
    new THREE.MeshStandardMaterial({
      ...(c13BadgeTex ? { map: c13BadgeTex } : {}),
      color: 0xffffff,
      roughness: 0.68,
      metalness: 0.06,
    }),
  );

  // Persistent animated C13 plug + trailing AC power cord (zero teardown/rebuild stutter!)
  const acCordGroup = new THREE.Group();
  turntable.add(acCordGroup);
  interactiveMeshes.push(acCordGroup);

  const acPlugPivot = new THREE.Group();
  acCordGroup.add(acPlugPivot);

  // Molded matte-black IEC C13 housing (+Z mating face inserts into IEC C14 cavity)
  const acPlugBodyMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.3, 0.22, 0.24)),
    matAcPlugBody,
  );
  acPlugPivot.add(acPlugBodyMesh);

  // Crisp 3-slot female IEC C13 contact face on the +Z mating face
  const c13FacePlane = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(0.28, 0.205)),
    matC13Face,
  );
  c13FacePlane.position.set(0, 0, 0.121);
  c13FacePlane.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 0, 1),
    ),
  );
  acPlugPivot.add(c13FacePlane);

  // Crisp '220V IEC C13' badge on the +Y top side (faces rear camera directly when unplugged hanging!)
  const c13BadgePlane = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(0.27, 0.2)),
    matC13Badge,
  );
  c13BadgePlane.position.set(0, 0.112, 0);
  c13BadgePlane.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 1, 0),
    ),
  );
  acPlugPivot.add(c13BadgePlane);

  // Molded rear collar & 3 ribbed strain-relief fins pointing along -Z into the AC cable
  const acCollarMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.22, 0.16, 0.045)),
    matCaseTrim,
  );
  acCollarMesh.position.set(0, 0, -0.142);
  acPlugPivot.add(acCollarMesh);

  for (let r = 0; r < 3; r += 1) {
    const rib = new THREE.Mesh(
      trackGeom(
        new THREE.BoxGeometry(
          0.155 - r * 0.018,
          0.125 - r * 0.014,
          0.022,
        ),
      ),
      matCaseTrim,
    );
    rib.position.set(0, 0, -0.178 - r * 0.028);
    acPlugPivot.add(rib);
  }

  // Moving generous hitbox riding with the C13 plug so clicking works in plugged, hanging & mid-flight states
  const acPlugHit = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.52, 0.48, 0.44)),
    matHitProxy,
  );
  acPlugHit.position.set(0, 0, -0.05);
  acPlugPivot.add(acPlugHit);

  // Dynamic single trailing AC cord mesh (TubeGeometry updated only when plug moves)
  let acCordGeometry: THREE.BufferGeometry = new THREE.BufferGeometry();
  const acCordMesh = new THREE.Mesh(acCordGeometry, matWireBlack);
  acCordGroup.add(acCordMesh);

  tagInteractive(acCordGroup, 'monitor-3d-ac-cord', toggleMonitorPowerAction);

  // ==================== 6. ANIMATED PORT-SPECIFIC VIDEO CABLE GROUP ====================
  const cableGroup = new THREE.Group();
  turntable.add(cableGroup);
  interactiveMeshes.push(cableGroup);

  const videoPlugPivot = new THREE.Group();
  cableGroup.add(videoPlugPivot);

  const videoHoodMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.26, 0.125, 0.19)),
    matPlugDark,
  );
  videoHoodMesh.position.set(0, 0, -0.095);
  videoPlugPivot.add(videoHoodMesh);

  const videoCollarMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.22, 0.092, 0.032)),
    matGold,
  );
  videoCollarMesh.position.set(0, 0, -0.005);
  videoPlugPivot.add(videoCollarMesh);

  // Silver DisplayPort push-latch button (shown smoothly when DisplayPort cable is active)
  const videoDpLatchMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.115, 0.03, 0.09)),
    matChrome,
  );
  videoDpLatchMesh.position.set(0, 0.07, -0.09);
  videoPlugPivot.add(videoDpLatchMesh);

  const videoSleeveMesh = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.044, 0.036, 0.08, 12)),
    matCaseTrim,
  );
  videoSleeveMesh.rotation.x = Math.PI / 2;
  videoSleeveMesh.position.set(0, 0, -0.22);
  videoPlugPivot.add(videoSleeveMesh);

  let videoCordGeometry: THREE.BufferGeometry = new THREE.BufferGeometry();
  const videoCordMesh = new THREE.Mesh(videoCordGeometry, matWireBlack);
  cableGroup.add(videoCordMesh);

  // ==================== 7. SMOOTH ~260ms CUBIC EASE-OUT ANIMATION ENGINE ====================
  const ANIM_CABLE_DURATION = 0.26;
  const ANIM_RING_DURATION = 0.22;

  const easeOutCubic = (t: number): number => {
    const c = Math.max(0, Math.min(1, t));
    return 1 - (1 - c) ** 3;
  };
  const lerpNum = (a: number, b: number, t: number): number => a + (b - a) * t;

  interface ScalarTrack {
    from: number;
    to: number;
    current: number;
    elapsed: number;
    duration: number;
    active: boolean;
  }

  const createTrack = (initial: number, duration: number): ScalarTrack => ({
    from: initial,
    to: initial,
    current: initial,
    elapsed: duration,
    duration,
    active: false,
  });

  const setTrackTarget = (
    track: ScalarTrack,
    target: number,
    animate: boolean,
    baseDuration: number,
  ): boolean => {
    if (!animate) {
      const changed =
        Math.abs(track.current - target) > 1e-5 || track.active || track.to !== target;
      track.from = target;
      track.to = target;
      track.current = target;
      track.elapsed = baseDuration;
      track.duration = baseDuration;
      track.active = false;
      return changed;
    }
    if (Math.abs(track.to - target) < 1e-5 && (track.active || Math.abs(track.current - target) < 1e-5)) {
      return false;
    }
    const dist = Math.abs(target - track.current);
    if (dist < 1e-5) {
      track.from = target;
      track.to = target;
      track.current = target;
      track.elapsed = baseDuration;
      track.duration = baseDuration;
      track.active = false;
      return false;
    }
    track.from = track.current;
    track.to = target;
    track.elapsed = 0;
    track.duration = Math.max(0.09, baseDuration * Math.min(1, dist));
    track.active = true;
    return true;
  };

  const advanceTrack = (track: ScalarTrack, dtSec: number): boolean => {
    if (!track.active) return false;
    track.elapsed += dtSec;
    if (track.elapsed >= track.duration) {
      track.current = track.to;
      track.from = track.to;
      track.elapsed = track.duration;
      track.active = false;
    } else {
      const u = easeOutCubic(track.elapsed / track.duration);
      track.current = lerpNum(track.from, track.to, u);
    }
    return true;
  };

  // Scratch vectors reused across animation frames (zero GC pressure!)
  const tmpExitLocal = new THREE.Vector3();
  const tmpExitWorld = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const tmpEmissive = new THREE.Color();
  const colRingOff = new THREE.Color(0x2b323c);
  const colRingSelected = new THREE.Color(0xd99626);
  const colRingHover = new THREE.Color(0xf59e0b);
  const colLedOff = new THREE.Color(0x374151);
  const colLedOn = new THREE.Color(0x22c55e);
  const colLedEmissiveOn = new THREE.Color(0x16a34a);
  const colBlack = new THREE.Color(0x000000);

  const initialVideoPlugged = initialState.cables.monitorCable.target !== 'none' ? 1 : 0;
  const initialVideoPort: MonitorInput =
    initialState.cables.monitorCable.port ?? initialState.monitor.inputSource;
  const initialPortBlend = initialVideoPort === 'DisplayPort' ? 1 : 0;

  const acPlugTrack = createTrack(initialState.monitor.powerOn ? 1 : 0, ANIM_CABLE_DURATION);
  const videoPlugTrack = createTrack(initialVideoPlugged, ANIM_CABLE_DURATION);
  const videoPortTrack = createTrack(initialPortBlend, ANIM_CABLE_DURATION);
  const videoArcTrack = createTrack(1, ANIM_CABLE_DURATION);
  const hdmiGlowTrack = createTrack(
    initialState.monitor.inputSource === 'HDMI' ? 1 : 0,
    ANIM_RING_DURATION,
  );
  const dpGlowTrack = createTrack(
    initialState.monitor.inputSource === 'DisplayPort' ? 1 : 0,
    ANIM_RING_DURATION,
  );

  let appliedAcProgress = -1;
  let appliedVideoKey = '';
  let lastVideoInteractiveKey = '';

  const applyAcCordPose = (progress: number) => {
    const p = Math.max(0, Math.min(1, progress));
    if (Math.abs(p - appliedAcProgress) < 1e-5) return;
    appliedAcProgress = p;

    if (p >= 0.65) {
      // Phase 1: Straight axial slide straight out of / into the 3 brass IEC C14 prongs
      const s = (1 - p) / 0.35;
      acPlugPivot.position.set(
        iecCoord.x,
        iecCoord.y,
        lerpNum(rearFaceZ - 0.14, rearFaceZ - 0.34, s),
      );
      acPlugPivot.rotation.set(0, 0, 0);
    } else {
      // Phase 2: Smooth gravity arc down to hanging unplugged pose showing 3-slot C13 face & 220V badge
      const s = (0.65 - p) / 0.65;
      acPlugPivot.position.set(
        lerpNum(iecCoord.x, iecCoord.x - 0.04, s),
        lerpNum(iecCoord.y, -0.68, s),
        lerpNum(rearFaceZ - 0.34, rearFaceZ - 0.24, s) - Math.sin(Math.PI * s) * 0.06,
      );
      acPlugPivot.rotation.set(lerpNum(0, -2.02, s), 0, lerpNum(0, -0.14, s));
    }

    // Smooth emerald rear power SMD LED ramp as plug engages brass prongs
    const ledFactor = Math.max(0, Math.min(1, (p - 0.5) * 2));
    tmpColor.copy(colLedOff).lerp(colLedOn, ledFactor);
    iecLedMat.color.copy(tmpColor);
    tmpEmissive.copy(colBlack).lerp(colLedEmissiveOn, ledFactor);
    iecLedMat.emissive.copy(tmpEmissive);
    iecLedMat.emissiveIntensity = 0.9 * ledFactor;

    // Update trailing AC power cord curve smoothly from the strain-relief base
    tmpExitLocal.set(0, 0, -0.25);
    tmpExitWorld
      .copy(tmpExitLocal)
      .applyEuler(acPlugPivot.rotation)
      .add(acPlugPivot.position);

    const curve = new THREE.CatmullRomCurve3([
      tmpExitWorld.clone(),
      new THREE.Vector3(
        lerpNum(tmpExitWorld.x - 0.05, iecCoord.x - 0.06, p),
        lerpNum(tmpExitWorld.y - 0.26, -0.48, p),
        lerpNum(tmpExitWorld.z - 0.08, rearFaceZ - 0.42, p),
      ),
      new THREE.Vector3(
        lerpNum(iecCoord.x - 0.18, iecCoord.x - 0.14, p),
        lerpNum(-1.52, -1.42, p),
        -0.68,
      ),
      new THREE.Vector3(
        lerpNum(iecCoord.x - 0.24, iecCoord.x - 0.2, p),
        S.deskY + 0.045,
        lerpNum(-0.84, -0.82, p),
      ),
    ]);
    const nextGeom = new THREE.TubeGeometry(curve, 16, 0.039, 8, false);
    acCordMesh.geometry = nextGeom;
    acCordGeometry.dispose();
    acCordGeometry = nextGeom;
  };

  const applyVideoCablePose = (
    plugProgress: number,
    portBlend: number,
    switchArc: number,
  ) => {
    const p = Math.max(0, Math.min(1, plugProgress));
    const b = Math.max(0, Math.min(1, portBlend));
    const a = Math.max(0, Math.min(1, switchArc));
    const key = `${p.toFixed(4)}:${b.toFixed(4)}:${a.toFixed(4)}`;
    if (key === appliedVideoKey) return;
    appliedVideoKey = key;

    const sockX = lerpNum(
      portSocketPositions.HDMI.x,
      portSocketPositions.DisplayPort.x,
      b,
    );
    const sockY = lerpNum(
      portSocketPositions.HDMI.y,
      portSocketPositions.DisplayPort.y,
      b,
    );
    const sockZ = portSocketPositions.HDMI.z;

    // Graceful pull-out → vertical glide → slide-in arc when switching HDMI ↔ DisplayPort
    const switchPullZ = -0.26 * Math.sin(Math.PI * a) * p;

    if (p >= 0.65) {
      const s = (1 - p) / 0.35;
      videoPlugPivot.position.set(
        sockX,
        sockY,
        lerpNum(sockZ, sockZ - 0.24, s) + switchPullZ,
      );
      videoPlugPivot.rotation.set(0, 0, 0);
    } else {
      const s = (0.65 - p) / 0.65;
      videoPlugPivot.position.set(
        lerpNum(sockX, 0.96, s),
        lerpNum(sockY, S.deskY + 0.07, s),
        lerpNum(sockZ - 0.24, -0.5, s) - Math.sin(Math.PI * s) * 0.08,
      );
      videoPlugPivot.rotation.set(0, lerpNum(0, -0.35, s), 0);
    }

    videoDpLatchMesh.visible = b > 0.5 && p > 0.25;

    // Update trailing video cable tube seamlessly from the moving strain-relief sleeve
    tmpExitLocal.set(0, 0, -0.245);
    tmpExitWorld
      .copy(tmpExitLocal)
      .applyEuler(videoPlugPivot.rotation)
      .add(videoPlugPivot.position);

    const curve = new THREE.CatmullRomCurve3([
      tmpExitWorld.clone(),
      new THREE.Vector3(
        lerpNum(tmpExitWorld.x + 0.14, tmpExitWorld.x - 0.14, p),
        lerpNum(S.deskY + 0.055, tmpExitWorld.y - 0.18, p),
        lerpNum(tmpExitWorld.z - 0.12, tmpExitWorld.z - 0.18, p),
      ),
      new THREE.Vector3(
        lerpNum(1.22, 0.32, p),
        lerpNum(S.deskY + 0.04, -1.42, p),
        lerpNum(-0.88, -0.68, p),
      ),
      new THREE.Vector3(
        lerpNum(1.42, 0.42, p),
        S.deskY + 0.04,
        lerpNum(-0.98, -0.82, p),
      ),
    ]);
    const nextGeom = new THREE.TubeGeometry(curve, 16, 0.033, 8, false);
    videoCordMesh.geometry = nextGeom;
    videoCordGeometry.dispose();
    videoCordGeometry = nextGeom;
  };

  const syncVideoCableInteraction = (state: RigState) => {
    const target = state.cables.monitorCable.target;
    const port: MonitorInput =
      state.cables.monitorCable.port ?? state.monitor.inputSource;
    const nextKey = target === 'none' ? 'none' : port;
    if (nextKey === lastVideoInteractiveKey) return;
    lastVideoInteractiveKey = nextKey;

    if (target === 'none') {
      cableGroup.traverse((child) => {
        delete child.userData.hitId;
        delete child.userData.action;
      });
    } else {
      tagInteractive(cableGroup, `monitor-3d-port-${port}`, {
        type: 'SET_MONITOR_INPUT',
        inputSource: port,
      });
    }
  };

  // ==================== 8. METADATA REAR ANCHORS (FOR TOOLTIPS / DESCRIPTORS) ====================
  const descById = new Map(MONITOR_PORT_DESCRIPTORS.map((d) => [d.id, d]));

  const rearAnchors: MonitorRearAnchor[] = [
    {
      id: 'HDMI',
      kind: 'video',
      testId: descById.get('HDMI')?.pinTestId ?? 'monitor-3d-pin-HDMI',
      label: MONITOR_PORT_LABELS.hdmi.label,
      sublabel: MONITOR_PORT_LABELS.hdmi.sublabel,
      ariaLabel: 'Выбрать вход HDMI на мониторе',
      localPos: new THREE.Vector3(portCoords.HDMI.x, portCoords.HDMI.y, rearFaceZ - 0.08),
      interactive: true,
    },
    {
      id: 'DisplayPort',
      kind: 'video',
      testId:
        descById.get('DisplayPort')?.pinTestId ?? 'monitor-3d-pin-DisplayPort',
      label: MONITOR_PORT_LABELS.displayPort.label,
      sublabel: MONITOR_PORT_LABELS.displayPort.sublabel,
      ariaLabel: 'Выбрать вход DisplayPort на мониторе',
      localPos: new THREE.Vector3(
        portCoords.DisplayPort.x,
        portCoords.DisplayPort.y,
        rearFaceZ - 0.08,
      ),
      interactive: true,
    },
    {
      id: 'iec_c14',
      kind: 'power_inlet',
      testId: descById.get('iec_c14')?.pinTestId ?? 'monitor-3d-ac-cord',
      label: MONITOR_PORT_LABELS.iecC14.label,
      sublabel: MONITOR_PORT_LABELS.iecC14.sublabel,
      ariaLabel:
        'Гнездо питания монитора 220V IEC C14 — нажмите для подключения или отключения кабеля',
      localPos: new THREE.Vector3(iecCoord.x, iecCoord.y, rearFaceZ - 0.08),
      interactive: true,
    },
  ];

  // ==================== 9. IN-PLACE DYNAMIC STATE, ANIMATION STEPPER & HOVER UPDATER ====================
  let currentHoveredHitId: string | null = null;

  const applyPortHighlights = () => {
    const glowByPort: Record<MonitorInput, number> = {
      HDMI: hdmiGlowTrack.current,
      DisplayPort: dpGlowTrack.current,
    };

    for (const port of ['HDMI', 'DisplayPort'] as MonitorInput[]) {
      const mat = portRingMats[port];
      const isHovered = currentHoveredHitId === `monitor-3d-port-${port}`;
      if (isHovered) {
        mat.color.copy(colRingHover);
        mat.emissive.copy(colRingHover);
        mat.emissiveIntensity = 0.72;
      } else {
        const g = Math.max(0, Math.min(1, glowByPort[port]));
        tmpColor.copy(colRingOff).lerp(colRingSelected, g);
        mat.color.copy(tmpColor);
        tmpEmissive.copy(colBlack).lerp(colRingSelected, g);
        mat.emissive.copy(tmpEmissive);
        mat.emissiveIntensity = 0.48 * g;
      }
    }

    const acHovered = currentHoveredHitId === 'monitor-3d-ac-cord';
    iecRimMat.color.setHex(acHovered ? 0xf59e0b : 0xcbd2db);
    iecRimMat.emissive.setHex(acHovered ? 0xf59e0b : 0x000000);
    iecRimMat.emissiveIntensity = acHovered ? 0.65 : 0;
    matAcPlugBody.emissive.setHex(acHovered ? 0xd97706 : 0x000000);
    matAcPlugBody.emissiveIntensity = acHovered ? 0.28 : 0;
  };

  const hasActiveAnimations = (): boolean =>
    acPlugTrack.active ||
    videoPlugTrack.active ||
    videoPortTrack.active ||
    videoArcTrack.active ||
    hdmiGlowTrack.active ||
    dpGlowTrack.active;

  const stepAnimations = (dtSec: number): boolean => {
    const dt = Math.max(0, dtSec);
    if (!hasActiveAnimations()) {
      return false;
    }

    const acMoved = advanceTrack(acPlugTrack, dt);
    const vPlugMoved = advanceTrack(videoPlugTrack, dt);
    const vPortMoved = advanceTrack(videoPortTrack, dt);
    const vArcMoved = advanceTrack(videoArcTrack, dt);
    const hdmiMoved = advanceTrack(hdmiGlowTrack, dt);
    const dpMoved = advanceTrack(dpGlowTrack, dt);

    if (acMoved) {
      applyAcCordPose(acPlugTrack.current);
    }
    if (vPlugMoved || vPortMoved || vArcMoved) {
      applyVideoCablePose(
        videoPlugTrack.current,
        videoPortTrack.current,
        videoArcTrack.current,
      );
    }
    if (hdmiMoved || dpMoved) {
      applyPortHighlights();
    }

    return hasActiveAnimations();
  };

  const updateDynamicState = (state: RigState, animate = false) => {
    const hideSpoilers =
      state.mode === 'training' && !isFaultResolved(state);

    // Front chin LED color (zero spoilers when monitor AC cord is disconnected)
    if (!state.monitor.powerOn) {
      bezelLedMat.color.setHex(0x374151);
      bezelLedMat.emissive.setHex(0x000000);
      bezelLedMat.emissiveIntensity = 0;
    } else if (
      state.powerState === 'on' &&
      state.postResult.videoSignal.hasSignal
    ) {
      bezelLedMat.color.setHex(0x22c55e);
      bezelLedMat.emissive.setHex(0x22c55e);
      bezelLedMat.emissiveIntensity = 0.85;
    } else {
      bezelLedMat.color.setHex(0xd99626);
      bezelLedMat.emissive.setHex(0xd99626);
      bezelLedMat.emissiveIntensity = 0.6;
    }
    if (hideSpoilers && !state.monitor.powerOn) {
      bezelLedMat.emissive.setHex(0x000000);
      bezelLedMat.emissiveIntensity = 0;
    }

    // Target 1: Pluggable 220V IEC C13 power cord + emerald rear power LED
    const acTarget = state.monitor.powerOn ? 1 : 0;
    setTrackTarget(acPlugTrack, acTarget, animate, ANIM_CABLE_DURATION);

    // Target 2: Video cable plugged/unplugged + active port (HDMI=0, DisplayPort=1)
    const videoTargetPlugged =
      state.cables.monitorCable.target !== 'none' ? 1 : 0;
    const videoPort: MonitorInput =
      state.cables.monitorCable.port ?? state.monitor.inputSource;
    const videoTargetPortBlend = videoPort === 'DisplayPort' ? 1 : 0;

    const wasPlugged = videoPlugTrack.current > 0.5 || videoPlugTrack.to > 0.5;
    const portChangedWhilePlugged =
      animate &&
      videoTargetPlugged === 1 &&
      wasPlugged &&
      Math.abs(videoPortTrack.to - videoTargetPortBlend) > 0.5;

    setTrackTarget(videoPlugTrack, videoTargetPlugged, animate, ANIM_CABLE_DURATION);
    setTrackTarget(
      videoPortTrack,
      videoTargetPortBlend,
      animate && videoTargetPlugged === 1,
      ANIM_CABLE_DURATION,
    );

    if (portChangedWhilePlugged) {
      // Trigger smooth pull-out → vertical glide → slide-in arc between HDMI & DisplayPort
      videoArcTrack.from = 0;
      videoArcTrack.to = 1;
      videoArcTrack.current = 0;
      videoArcTrack.elapsed = 0;
      videoArcTrack.duration = ANIM_CABLE_DURATION;
      videoArcTrack.active = true;
    } else if (!animate) {
      videoArcTrack.from = 1;
      videoArcTrack.to = 1;
      videoArcTrack.current = 1;
      videoArcTrack.elapsed = ANIM_CABLE_DURATION;
      videoArcTrack.duration = ANIM_CABLE_DURATION;
      videoArcTrack.active = false;
    }

    // Target 3: Smooth monitor input port highlight rings (HDMI ↔ DisplayPort)
    setTrackTarget(
      hdmiGlowTrack,
      state.monitor.inputSource === 'HDMI' ? 1 : 0,
      animate,
      ANIM_RING_DURATION,
    );
    setTrackTarget(
      dpGlowTrack,
      state.monitor.inputSource === 'DisplayPort' ? 1 : 0,
      animate,
      ANIM_RING_DURATION,
    );

    syncVideoCableInteraction(state);
    applyAcCordPose(acPlugTrack.current);
    applyVideoCablePose(
      videoPlugTrack.current,
      videoPortTrack.current,
      videoArcTrack.current,
    );
    applyPortHighlights();
  };

  const setHoveredHitId = (hitId: string | null, _state: RigState) => {
    if (currentHoveredHitId === hitId) return;
    currentHoveredHitId = hitId;
    applyPortHighlights();
  };

  const built: BuiltMonitorScene = {
    root,
    turntable,
    screenMesh,
    screenCanvas,
    screenCtx,
    screenTexture,
    bezelLedMat,
    iecRimMat,
    iecLedMat,
    acCordGroup,
    cableGroup,
    portSocketPositions,
    portRingMats,
    rearAnchors,
    interactiveMeshes,
    updateDynamicState,
    stepAnimations,
    hasActiveAnimations,
    setHoveredHitId,
    dispose: () => {
      acCordGeometry.dispose();
      videoCordGeometry.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      // Only instance-owned textures (screenTexture) are in `textures`; static rear textures stay cached!
      for (const t of textures) t.dispose();
    },
  };

  updateDynamicState(initialState, false);
  return built;
}
