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
  id: MonitorInput | 'iec_c14' | 'power_switch';
  kind: 'video' | 'power_inlet' | 'power_switch';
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
  bezelPowerMesh: THREE.Mesh;
  rockerPivot: THREE.Group;
  rockerMatI: THREE.MeshStandardMaterial;
  rockerMatO: THREE.MeshStandardMaterial;
  cableGroup: THREE.Group;
  portSocketPositions: Record<MonitorInput, THREE.Vector3>;
  portRingMats: Record<MonitorInput, THREE.MeshStandardMaterial>;
  rearAnchors: MonitorRearAnchor[];
  interactiveMeshes: THREE.Object3D[];
  updateDynamicState: (state: RigState) => void;
  dispose: () => void;
}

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
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createRockerLabelTexture(symbol: 'I' | 'O'): THREE.CanvasTexture | null {
  return createCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1b1f25';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 72px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, w / 2, h / 2 + 4);
  });
}

function createRearSilkscreenTexture(
  housingWidth: number,
  housingHeight: number,
  housingCenterY: number,
  portCoords: Record<MonitorInput, { x: number; y: number }>,
  iecCoord: { x: number; y: number },
  rockerCoord: { x: number; y: number },
): THREE.CanvasTexture | null {
  return createCanvasTexture(1024, 768, (ctx, w, h) => {
    ctx.fillStyle = '#1f242c';
    ctx.fillRect(0, 0, w, h);

    // Subtle recessed seam & workshop stencil border
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.16)';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    // Top-left & top-right model / VESA markings
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = '700 22px Consolas, monospace';
    ctx.fillText('DISPLAY 24" IPS FHD', 42, 62);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
    ctx.fillText('VESA 100×100', w - 42, 62);

    // Helper mapping turntable local (x, y) to texture pixels on the -Z rear plane
    const toPx = (lx: number, ly: number) => ({
      cx: (0.5 - lx / housingWidth) * w,
      cy: (0.5 - (ly - housingCenterY) / housingHeight) * h,
    });

    // Left bay header: VIDEO INPUTS
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px Consolas, monospace';
    ctx.fillText('VIDEO INPUTS', 26, 238);

    // Draw exact port silkscreen labels beside each video port (clear of recessed bay cx >= 177.8)
    const videoLabels: Array<{ port: MonitorInput; title: string; sub: string }> = [
      { port: 'VGA', title: MONITOR_PORT_LABELS.vga.silkscreen, sub: 'D-SUB 15' },
      { port: 'HDMI', title: MONITOR_PORT_LABELS.hdmi.silkscreen, sub: 'DIGITAL' },
      {
        port: 'DisplayPort',
        title: MONITOR_PORT_LABELS.displayPort.silkscreen,
        sub: 'DP',
      },
    ];

    for (const item of videoLabels) {
      const p = toPx(portCoords[item.port].x, portCoords[item.port].y);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 20px Consolas, monospace';
      ctx.textAlign = 'left';
      const titleWidth = ctx.measureText(item.title).width;
      ctx.fillText(item.title, 26, p.cy - 4);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 14px Consolas, monospace';
      ctx.fillText(item.sub, 26, p.cy + 16);

      // Guide tick connecting label cleanly toward the recessed bay edge (before cx = 177.8)
      const tickStart = Math.min(160, Math.round(26 + titleWidth + 8));
      const tickEnd = 172;
      if (tickEnd > tickStart + 4) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tickStart, p.cy);
        ctx.lineTo(tickEnd, p.cy);
        ctx.stroke();
      }
    }

    // Right bay header: AC POWER
    const iecPx = toPx(iecCoord.x, iecCoord.y);
    const swPx = toPx(rockerCoord.x, rockerCoord.y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px Consolas, monospace';
    ctx.fillText('AC POWER', w - 42, 238);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 22px Consolas, monospace';
    ctx.fillText(MONITOR_PORT_LABELS.iecC14.silkscreen, w - 42, iecPx.cy - 54);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 15px Consolas, monospace';
    ctx.fillText('50/60Hz ~ 220V', w - 42, iecPx.cy - 32);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 22px Consolas, monospace';
    ctx.fillText(
      MONITOR_PORT_LABELS.rearPowerSwitch.silkscreen,
      w - 42,
      swPx.cy + 58,
    );
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 15px Consolas, monospace';
    ctx.fillText('MAIN POWER', w - 42, swPx.cy + 78);
  });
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
          ? 'VGA BIOS'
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

function createTube(
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
  trackGeom: <T extends THREE.BufferGeometry>(g: T) => T,
  tubularSegments = 22,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geom = trackGeom(
    new THREE.TubeGeometry(curve, tubularSegments, radius, 10, false),
  );
  return new THREE.Mesh(geom, material);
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
  const dynamicGeometries: THREE.BufferGeometry[] = [];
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

  // ==================== SHARED MATERIALS (MATCHING CaseScene3D) ====================
  const matDesk = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2dcd0,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const matCaseOuter = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2f36,
      roughness: 0.55,
      metalness: 0.35,
    }),
  );
  const matCaseTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.48,
      metalness: 0.45,
    }),
  );
  const matPlasticBlack = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x16191e,
      roughness: 0.58,
      metalness: 0.1,
    }),
  );
  const matPlugDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x232830,
      roughness: 0.48,
      metalness: 0.12,
    }),
  );
  const matBrushedAlum = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2c8d0,
      roughness: 0.32,
      metalness: 0.78,
    }),
  );
  const matGold = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe0a426,
      roughness: 0.26,
      metalness: 0.88,
    }),
  );
  const matVgaBlue = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.45,
    }),
  );
  const matWireBlack = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      roughness: 0.55,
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

  const shadowTex = trackTex(
    createCanvasTexture(256, 256, (ctx, w, h) => {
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
    }),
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

  // ==================== 2. TURNTABLE ASSEMBLY (ROTATES 0°..180° AROUND Y) ====================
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

  // Outer sculpted bezel walls (flush at +Z = +halfD, creating recessed screen cavity)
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

  // Integrated lower bezel chin (0.36 tall) + physical 3D power LED dome & power button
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
  // Subtle divider line above chin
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
  bezelLed.position.set(1.74, H.chinCenterY, halfD + 0.004);
  turntable.add(bezelLed);

  const bezelPowerMesh = addBox(
    turntable,
    0.16,
    0.09,
    0.036,
    matCaseTrim,
    1.98,
    H.chinCenterY,
    halfD + 0.008,
  );
  bezelPowerMesh.name = 'monitor-bezel-power';
  tagInteractive(bezelPowerMesh, 'monitor-bezel-power', {
    type: 'TOGGLE_MONITOR_POWER',
  });
  interactiveMeshes.push(bezelPowerMesh);

  // Reusable in-place 512x320 screen CanvasTexture mirror inside recessed screen cavity
  let screenCanvas: HTMLCanvasElement | null = null;
  let screenCtx: CanvasRenderingContext2D | null = null;
  let screenTexture: THREE.CanvasTexture | null = null;

  if (typeof document !== 'undefined') {
    screenCanvas = document.createElement('canvas');
    screenCanvas.width = 512;
    screenCanvas.height = 320;
    screenCtx = screenCanvas.getContext('2d');
    if (screenCtx) {
      drawScreenMirrorCanvas(screenCtx, 512, 320, initialState);
    }
    screenTexture = trackTex(new THREE.CanvasTexture(screenCanvas));
    if (screenTexture) {
      screenTexture.colorSpace = THREE.SRGBColorSpace;
      screenTexture.anisotropy = 4;
      screenTexture.needsUpdate = true;
    }
  }

  const screenMat = trackMat(
    new THREE.MeshStandardMaterial({
      ...(screenTexture ? { map: screenTexture, emissiveMap: screenTexture } : {}),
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

  // ==================== 4. STAND, VESA 100×100 MOUNT & BASE (ZERO VERTICAL GAP) ====================
  const S = MONITOR_STAND_GEOMETRY;

  // Tapered mid-rear shroud bridging panel to electronics housing
  addBox(
    turntable,
    3.58,
    2.68,
    0.08,
    matCaseOuter,
    0,
    H.rearHousingCenterY + 0.04,
    -halfD - 0.04,
  );

  // Main rear electronics housing (2.96 x 2.20 x 0.18)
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

  // Top cooling louver slats along upper rear housing
  for (let i = 0; i < 10; i += 1) {
    addBox(
      turntable,
      2.2,
      0.022,
      0.03,
      matPlasticBlack,
      0,
      H.rearHousingCenterY + H.rearHousingHeight / 2 - 0.14 - i * 0.045,
      rearHousingCenterZ - H.rearHousingDepth / 2 - 0.005,
    );
  }

  // VESA 100x100 plate + 4 metallic screws
  const vesaZ = rearHousingCenterZ - H.rearHousingDepth / 2 - S.vesaPlateDepth / 2;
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
  for (const sx of [-0.27, 0.27]) {
    for (const sy of [S.vesaCenterY - 0.27, S.vesaCenterY + 0.27]) {
      const screw = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.026, 0.026, 0.032, 10)),
        matBrushedAlum,
      );
      screw.rotation.x = Math.PI / 2;
      screw.position.set(sx, sy, vesaZ - S.vesaPlateDepth / 2 - 0.008);
      turntable.add(screw);
    }
  }

  // Swivel collar attached directly to VESA plate (collarTopY = 0.36, collarBottomY = -0.14)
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

  // Brushed aluminum neck column (neckTopY = -0.06, neckBottomY = -2.18)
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
    0.1,
    1.56,
    0.032,
    matPlasticBlack,
    0,
    neckCenterY + 0.05,
    neckZ - S.neckDepth / 2 - 0.008,
  );

  // Weighted desk base (baseTopY = -2.12, baseBottomY = -2.28 === deskY)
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
  // Dark non-slip base pad resting flush on deskY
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

  // ==================== 5. REAR SILKSCREEN, 3D PORTS, ROCKER SWITCH & CABLES ====================
  const rearFaceZ = rearHousingCenterZ - H.rearHousingDepth / 2;

  const portCoords: Record<MonitorInput, { x: number; y: number }> = {
    VGA: { x: 0.72, y: 0.1 },
    HDMI: { x: 0.72, y: -0.26 },
    DisplayPort: { x: 0.72, y: -0.62 },
  };
  const iecCoord = { x: -0.78, y: -0.12 };
  const rockerCoord = { x: -0.86, y: -0.56 };

  const rearSilkTex = trackTex(
    createRearSilkscreenTexture(
      H.rearHousingWidth - 0.08,
      H.rearHousingHeight - 0.08,
      H.rearHousingCenterY,
      portCoords,
      iecCoord,
      rockerCoord,
    ),
  );
  const rearSilkMat = trackMat(
    new THREE.MeshStandardMaterial({
      ...(rearSilkTex ? { map: rearSilkTex } : {}),
      color: rearSilkTex ? 0xffffff : 0x1f242c,
      roughness: 0.52,
      metalness: 0.12,
    }),
  );
  const rearSilkPlane = new THREE.Mesh(
    trackGeom(
      new THREE.PlaneGeometry(
        H.rearHousingWidth - 0.08,
        H.rearHousingHeight - 0.08,
      ),
    ),
    rearSilkMat,
  );
  rearSilkPlane.rotation.y = Math.PI;
  rearSilkPlane.position.set(0, H.rearHousingCenterY, rearFaceZ - 0.004);
  turntable.add(rearSilkPlane);

  // Left Rear Bay recessed surround
  addBox(turntable, 0.44, 1.06, 0.03, matPlasticBlack, 0.72, -0.26, rearFaceZ - 0.015);

  const portSocketPositions = {} as Record<MonitorInput, THREE.Vector3>;
  const portRingMats = {} as Record<MonitorInput, THREE.MeshStandardMaterial>;

  (['VGA', 'HDMI', 'DisplayPort'] as MonitorInput[]).forEach((port) => {
    const coord = portCoords[port];
    const pGroup = new THREE.Group();
    turntable.add(pGroup);

    const ringMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b424c,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.42,
        metalness: 0.45,
      }),
    );
    portRingMats[port] = ringMat;

    // Outer port collar
    addBox(pGroup, 0.34, 0.18, 0.04, ringMat, coord.x, coord.y, rearFaceZ - 0.025);

    if (port === 'VGA') {
      addBox(pGroup, 0.24, 0.12, 0.05, matVgaBlue, coord.x, coord.y, rearFaceZ - 0.035);
      addBox(pGroup, 0.036, 0.04, 0.055, matBrushedAlum, coord.x - 0.145, coord.y, rearFaceZ - 0.038);
      addBox(pGroup, 0.036, 0.04, 0.055, matBrushedAlum, coord.x + 0.145, coord.y, rearFaceZ - 0.038);
    } else if (port === 'HDMI') {
      addBox(pGroup, 0.24, 0.1, 0.05, matPlasticBlack, coord.x, coord.y, rearFaceZ - 0.035);
      addBox(pGroup, 0.17, 0.026, 0.056, matGold, coord.x, coord.y, rearFaceZ - 0.038);
    } else {
      addBox(pGroup, 0.24, 0.11, 0.05, matPlasticBlack, coord.x, coord.y, rearFaceZ - 0.035);
      addBox(pGroup, 0.17, 0.026, 0.056, matBrushedAlum, coord.x, coord.y, rearFaceZ - 0.038);
    }

    portSocketPositions[port] = new THREE.Vector3(
      coord.x,
      coord.y,
      rearFaceZ - 0.045,
    );

    tagInteractive(pGroup, `monitor-3d-port-${port}`, {
      type: 'SET_MONITOR_INPUT',
      inputSource: port,
    });
    interactiveMeshes.push(pGroup);
  });

  // Right Rear Bay: 220V IEC C14 Inlet + Molded AC Cord + Tilting Rocker Switch (I / O)
  const acBayGroup = new THREE.Group();
  turntable.add(acBayGroup);
  addBox(
    acBayGroup,
    0.46,
    0.34,
    0.04,
    matCaseTrim,
    iecCoord.x,
    iecCoord.y,
    rearFaceZ - 0.02,
  );
  addBox(
    acBayGroup,
    0.34,
    0.24,
    0.05,
    matPlasticBlack,
    iecCoord.x,
    iecCoord.y,
    rearFaceZ - 0.03,
  );
  // Seated IEC C13 AC plug + thick rubber 220V power cord routing down to desk
  addBox(
    acBayGroup,
    0.28,
    0.2,
    0.16,
    matPlugDark,
    iecCoord.x,
    iecCoord.y,
    rearFaceZ - 0.1,
  );
  addBox(
    acBayGroup,
    0.14,
    0.12,
    0.1,
    matCaseTrim,
    iecCoord.x,
    iecCoord.y,
    rearFaceZ - 0.21,
  );
  const acCord = createTube(
    [
      new THREE.Vector3(iecCoord.x, iecCoord.y, rearFaceZ - 0.24),
      new THREE.Vector3(iecCoord.x - 0.14, -0.58, rearFaceZ - 0.34),
      new THREE.Vector3(iecCoord.x - 0.22, -1.55, -0.68),
      new THREE.Vector3(iecCoord.x - 0.28, S.deskY + 0.045, -0.82),
    ],
    0.04,
    matWireBlack,
    trackGeom,
  );
  acBayGroup.add(acCord);

  // Tilting 3D Rocker Switch (I / O)
  const switchGroup = new THREE.Group();
  turntable.add(switchGroup);
  addBox(
    switchGroup,
    0.26,
    0.34,
    0.04,
    matCaseTrim,
    rockerCoord.x,
    rockerCoord.y,
    rearFaceZ - 0.02,
  );

  const rockerPivot = new THREE.Group();
  rockerPivot.position.set(rockerCoord.x, rockerCoord.y, rearFaceZ - 0.045);
  switchGroup.add(rockerPivot);

  const texI = trackTex(createRockerLabelTexture('I'));
  const texO = trackTex(createRockerLabelTexture('O'));
  const rockerMatI = trackMat(
    new THREE.MeshStandardMaterial({
      ...(texI ? { map: texI } : {}),
      color: 0xffffff,
      roughness: 0.42,
      emissive: 0x000000,
      emissiveIntensity: 0,
    }),
  );
  const rockerMatO = trackMat(
    new THREE.MeshStandardMaterial({
      ...(texO ? { map: texO } : {}),
      color: 0xffffff,
      roughness: 0.42,
      emissive: 0x000000,
      emissiveIntensity: 0,
    }),
  );

  // BoxGeometry material index 5 is +Z, index 4 is -Z? Wait: BoxGeometry face order: +X(0), -X(1), +Y(2), -Y(3), +Z(4), -Z(5)!
  // The rocker faces -Z on turntable (toward rear camera when yaw=180°), so face index 5 (-Z) gets texI/texO!
  const halfI = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.18, 0.125, 0.08)),
    [matPlugDark, matPlugDark, matPlugDark, matPlugDark, matPlugDark, rockerMatI],
  );
  halfI.position.set(0, 0.064, -0.02);
  rockerPivot.add(halfI);

  const halfO = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.18, 0.125, 0.08)),
    [matPlugDark, matPlugDark, matPlugDark, matPlugDark, matPlugDark, rockerMatO],
  );
  halfO.position.set(0, -0.064, -0.02);
  rockerPivot.add(halfO);

  tagInteractive(switchGroup, 'monitor-3d-rocker-switch', {
    type: 'TOGGLE_MONITOR_POWER',
  });
  interactiveMeshes.push(switchGroup);

  // ==================== 6. VIDEO CABLE GROUP (SEATED OR DANGLING) ====================
  const cableGroup = new THREE.Group();
  turntable.add(cableGroup);

  let lastCableKey = '';
  const rebuildCable = (state: RigState) => {
    const target = state.cables.monitorCable.target;
    const port: MonitorInput =
      state.cables.monitorCable.port ?? state.monitor.inputSource;
    const nextKey = `${target}:${port}`;
    if (nextKey === lastCableKey) {
      return;
    }
    lastCableKey = nextKey;

    while (cableGroup.children.length > 0) {
      cableGroup.remove(cableGroup.children[0]);
    }
    for (const dg of dynamicGeometries) {
      dg.dispose();
    }
    dynamicGeometries.length = 0;

    const trackDynamicGeom = <T extends THREE.BufferGeometry>(g: T): T => {
      dynamicGeometries.push(g);
      return g;
    };

    if (target !== 'none') {
      const sock = portSocketPositions[port] ?? portSocketPositions.HDMI;
      const boot = new THREE.Mesh(
        trackDynamicGeom(new THREE.BoxGeometry(0.22, 0.14, 0.22)),
        matPlugDark,
      );
      boot.position.set(sock.x, sock.y, sock.z - 0.1);
      cableGroup.add(boot);

      const collarMat = port === 'VGA' ? matVgaBlue : matGold;
      const collar = new THREE.Mesh(
        trackDynamicGeom(new THREE.BoxGeometry(0.16, 0.1, 0.04)),
        collarMat,
      );
      collar.position.set(sock.x, sock.y, sock.z - 0.01);
      cableGroup.add(collar);

      const vCable = createTube(
        [
          new THREE.Vector3(sock.x, sock.y, sock.z - 0.2),
          new THREE.Vector3(sock.x + 0.14, sock.y - 0.28, sock.z - 0.34),
          new THREE.Vector3(0.32, -1.52, -0.68),
          new THREE.Vector3(0.46, S.deskY + 0.04, -0.82),
        ],
        0.036,
        matWireBlack,
        trackDynamicGeom,
      );
      cableGroup.add(vCable);
    } else {
      // Unplugged molded plug dangling beside the lower stand on the workbench
      const loosePlug = new THREE.Mesh(
        trackDynamicGeom(new THREE.BoxGeometry(0.2, 0.12, 0.22)),
        matPlugDark,
      );
      loosePlug.position.set(0.96, S.deskY + 0.07, -0.58);
      loosePlug.rotation.y = -0.35;
      cableGroup.add(loosePlug);

      const looseTip = new THREE.Mesh(
        trackDynamicGeom(new THREE.BoxGeometry(0.14, 0.08, 0.06)),
        matBrushedAlum,
      );
      looseTip.position.set(0.92, S.deskY + 0.07, -0.46);
      looseTip.rotation.y = -0.35;
      cableGroup.add(looseTip);

      const looseWire = createTube(
        [
          new THREE.Vector3(1.0, S.deskY + 0.07, -0.68),
          new THREE.Vector3(1.18, S.deskY + 0.04, -0.86),
          new THREE.Vector3(1.42, S.deskY + 0.04, -0.98),
        ],
        0.034,
        matWireBlack,
        trackDynamicGeom,
      );
      cableGroup.add(looseWire);
    }
  };

  // ==================== 7. REAR ANCHORS FOR PROJECTED PINS & TAGS ====================
  const descById = new Map(MONITOR_PORT_DESCRIPTORS.map((d) => [d.id, d]));

  const rearAnchors: MonitorRearAnchor[] = [
    {
      id: 'VGA',
      kind: 'video',
      testId: descById.get('VGA')!.pinTestId,
      label: MONITOR_PORT_LABELS.vga.label,
      sublabel: MONITOR_PORT_LABELS.vga.sublabel,
      ariaLabel: 'Выбрать вход VGA на мониторе',
      localPos: new THREE.Vector3(1.46, 0.2, rearFaceZ - 0.08),
      interactive: true,
    },
    {
      id: 'HDMI',
      kind: 'video',
      testId: descById.get('HDMI')!.pinTestId,
      label: MONITOR_PORT_LABELS.hdmi.label,
      sublabel: MONITOR_PORT_LABELS.hdmi.sublabel,
      ariaLabel: 'Выбрать вход HDMI на мониторе',
      localPos: new THREE.Vector3(1.46, -0.26, rearFaceZ - 0.08),
      interactive: true,
    },
    {
      id: 'DisplayPort',
      kind: 'video',
      testId: descById.get('DisplayPort')!.pinTestId,
      label: MONITOR_PORT_LABELS.displayPort.label,
      sublabel: MONITOR_PORT_LABELS.displayPort.sublabel,
      ariaLabel: 'Выбрать вход DisplayPort на мониторе',
      localPos: new THREE.Vector3(1.46, -0.72, rearFaceZ - 0.08),
      interactive: true,
    },
    {
      id: 'iec_c14',
      kind: 'power_inlet',
      testId: descById.get('iec_c14')!.pinTestId,
      label: MONITOR_PORT_LABELS.iecC14.label,
      sublabel: MONITOR_PORT_LABELS.iecC14.sublabel,
      ariaLabel: 'Разъём питания 220V IEC C14',
      localPos: new THREE.Vector3(-1.42, 0.08, rearFaceZ - 0.08),
      interactive: false,
    },
    {
      id: 'power_switch',
      kind: 'power_switch',
      testId: descById.get('power_switch')!.pinTestId,
      label: MONITOR_PORT_LABELS.rearPowerSwitch.label,
      sublabel: MONITOR_PORT_LABELS.rearPowerSwitch.sublabel,
      ariaLabel: 'Выключатель питания монитора (I / O)',
      localPos: new THREE.Vector3(-1.42, -0.64, rearFaceZ - 0.08),
      interactive: true,
    },
  ];

  // ==================== 8. IN-PLACE DYNAMIC STATE UPDATER ====================
  const updateDynamicState = (state: RigState) => {
    const hideSpoilers =
      state.mode === 'training' && !isFaultResolved(state);

    // Front chin LED color (respects spoiler-free training mode when monitor is off)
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

    // Rear rocker switch physical tilt & status glow
    rockerPivot.rotation.x = state.monitor.powerOn ? 0.26 : -0.26;
    rockerMatI.emissive.setHex(state.monitor.powerOn ? 0x164e31 : 0x000000);
    rockerMatI.emissiveIntensity = state.monitor.powerOn ? 0.55 : 0;
    rockerMatO.emissive.setHex(!state.monitor.powerOn ? 0x5c1f1a : 0x000000);
    rockerMatO.emissiveIntensity = !state.monitor.powerOn ? 0.55 : 0;

    // Highlight active OSD input port collar on rear bay
    for (const port of ['VGA', 'HDMI', 'DisplayPort'] as MonitorInput[]) {
      const mat = portRingMats[port];
      const isSelected = state.monitor.inputSource === port;
      mat.emissive.setHex(isSelected ? 0xd99626 : 0x000000);
      mat.emissiveIntensity = isSelected ? 0.35 : 0;
    }

    rebuildCable(state);
  };

  const built: BuiltMonitorScene = {
    root,
    turntable,
    screenMesh,
    screenCanvas,
    screenCtx,
    screenTexture,
    bezelLedMat,
    bezelPowerMesh,
    rockerPivot,
    rockerMatI,
    rockerMatO,
    cableGroup,
    portSocketPositions,
    portRingMats,
    rearAnchors,
    interactiveMeshes,
    updateDynamicState,
    dispose: () => {
      for (const dg of dynamicGeometries) dg.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };

  updateDynamicState(initialState);
  return built;
}
