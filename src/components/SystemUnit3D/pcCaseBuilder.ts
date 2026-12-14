import * as THREE from 'three';
import {
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getRamById,
  getStorageById,
} from '../../data';
import { getRequiredGpuPcieConnectors, type RigAction } from '../../engine';
import type {
  CoolerStyle,
  MonitorInput,
  StorageInterface,
  ZoomZoneId,
} from '../../types/hardware';
import type { RigState } from '../../types/rig';
import {
  CASE_NODE_DESCRIPTORS,
  getCaseOverviewSummary,
  type InspectableCaseZoneId,
} from '../../utils/case3d';
import { resolveMonitorCableSelection } from '../../utils/monitor3d';
import {
  STORAGE_BAY_Y_COORDS,
  assignSataDriveBayIndices,
} from '../../utils/scene3dLayout';
import { getOrCreateCachedTexture } from './textureCache';
import {
  GPU_PORT_LABELS,
  MOTHERBOARD_PORT_LABELS,
  PSU_PORT_LABELS,
  REAR_IO_PORT_LABELS,
  formatVideoPortLabel,
  getDimmSlotNames,
  getJfp1PinoutLegend,
  getStorageDrivePinLabels,
} from '../../utils/portLabels';

export { assignSataDriveBayIndices };

export interface SceneHotspotAnchor {
  id: string;
  testId: string;
  label: string;
  sublabel?: string;
  ariaLabel: string;
  /** Descriptive non-spoiler hover tooltip shown in the 3D HUD pill */
  tooltipRu?: string;
  worldPos: THREE.Vector3;
  /** Exact 3D world position of the physical port/connector so CaseScene3D draws a crisp leader line */
  anchorWorldPos?: THREE.Vector3;
  action: RigAction;
  zoneHover?: InspectableCaseZoneId;
  kind: 'overview-node' | 'connector' | 'port' | 'led';
  /** Visual state metadata strictly for non-spoiler close-up inspection / E2E hooks */
  stateAttr?: { name: string; value: string };
}

export interface ScenePortTagAnchor {
  id: string;
  testId: string;
  label: string;
  sublabel?: string;
  worldPos: THREE.Vector3;
  /** Exact 3D world position of the port/slot group for crisp leader-line callout */
  anchorWorldPos?: THREE.Vector3;
}

export interface CpuFanRotorEntry {
  rotor: THREE.Object3D;
  axis: 'x' | 'y' | 'z';
}

export interface ApplyRigStateResult {
  hotspots: SceneHotspotAnchor[];
  interactiveMeshes: THREE.Object3D[];
  hasActiveAnimations: boolean;
}

export interface BuildPcSceneOptions {
  /** Optional keys of newly added components (e.g. 'gpu', 'cpu', 'cooler', 'psu', 'ram:1', 'drive:drive-2') for entrance slide-in animation */
  justAddedKeys?: ReadonlySet<string>;
}

export interface BuiltPcScene {
  root: THREE.Group;
  cpuFanRotor: THREE.Object3D | null;
  cpuFanRotors: CpuFanRotorEntry[];
  gpuFanRotors: THREE.Object3D[];
  standbyLedMat: THREE.MeshStandardMaterial | null;
  standbyLedWorldPos: THREE.Vector3;
  interactiveMeshes: THREE.Object3D[];
  hotspots: SceneHotspotAnchor[];
  portTags: ScenePortTagAnchor[];
  applyRigState: (nextState: RigState, animate: boolean) => ApplyRigStateResult;
  stepAnimations: (dtSec: number) => boolean;
  getActiveAnimationCount: () => number;
  dispose: () => void;
}

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

/** Auto-scales font size so full hardware labels fit cleanly with zero overflow or awkward `...` cutoff */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxPx: number,
  minPx: number,
  fontFamily = '"Segoe UI", sans-serif',
  weight = 800,
): number {
  let size = maxPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 2;
  }
  ctx.font = `${weight} ${minPx}px ${fontFamily}`;
  return minPx;
}

function shortCpuName(fullName: string): string {
  return fullName
    .replace(/^Intel Core\s+/i, '')
    .replace(/^AMD Ryzen\s+/i, 'R')
    .replace(/^AMD\s+/i, '');
}

function shortGpuName(fullName: string): string {
  return fullName
    .replace(/^NVIDIA GeForce\s+/i, '')
    .replace(/^AMD Radeon\s+/i, '');
}

function createCanvasTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  return getOrCreateCachedTexture(key, width, height, draw);
}

function createMotherboardTexture(
  mbName: string | null,
  slotCount = 4,
): THREE.CanvasTexture {
  return createCanvasTexture(`mb:${mbName ?? 'none'}|${slotCount}`, 1536, 1536, (ctx, cw, ch) => {
    const w = 2048;
    const h = 2048;
    ctx.save();
    ctx.scale(cw / w, ch / h);
    // Authentic matte forest PCB green
    ctx.fillStyle = '#1e4332';
    ctx.fillRect(0, 0, w, h);

    // Subtle copper trace pattern
    ctx.strokeStyle = 'rgba(130, 194, 152, 0.14)';
    ctx.lineWidth = 3;
    for (let i = 72; i < w - 72; i += 56) {
      ctx.beginPath();
      ctx.moveTo(i, 56);
      ctx.lineTo(i, h - 56);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(130, 194, 152, 0.11)';
    for (let j = 84; j < h - 84; j += 68) {
      ctx.beginPath();
      ctx.moveTo(56, j);
      ctx.lineTo(w - 56, j);
      ctx.stroke();
    }

    // Diagonal bus traces
    ctx.strokeStyle = 'rgba(167, 219, 182, 0.18)';
    ctx.lineWidth = 4;
    for (let k = 0; k < 10; k += 1) {
      ctx.beginPath();
      ctx.moveTo(620 + k * 20, 640);
      ctx.lineTo(960 + k * 20, 640);
      ctx.lineTo(1080 + k * 20, 760);
      ctx.stroke();
    }

    // Mounting screw hole solder rings
    const holes = [
      [96, 96],
      [w / 2, 96],
      [w - 96, 96],
      [96, h / 2],
      [w - 96, h / 2],
      [96, h - 96],
      [w / 2, h - 96],
      [w - 96, h - 96],
    ];
    for (const [hx, hy] of holes) {
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(hx, hy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#14291f';
      ctx.beginPath();
      ctx.arc(hx, hy, 11, 0, Math.PI * 2);
      ctx.fill();
    }

    // World (x, y) -> PCB texture (px, py) mapping for mbPcb (3.02 x 3.04 at [-0.56, 0.45])
    const mbXToPx = (x: number) => ((x - -2.07) / 3.02) * w;
    const mbYToPy = (y: number) => ((1.97 - y) / 3.04) * h;

    const drawSilkBadge = (
      text: string,
      cx: number,
      cy: number,
      fontSize = 32,
      align: CanvasTextAlign = 'center',
    ) => {
      ctx.save();
      ctx.font = `800 ${fontSize}px Consolas, monospace`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(10, 24, 17, 0.9)';
      const metrics = ctx.measureText(text);
      const padX = 12;
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + 16;
      const boxX =
        align === 'center'
          ? cx - boxW / 2
          : align === 'right'
            ? cx - boxW + padX
            : cx - padX;
      ctx.fillRect(boxX, cy - boxH / 2, boxW, boxH);
      ctx.strokeStyle = 'rgba(220, 252, 231, 0.56)';
      ctx.lineWidth = 2.8;
      ctx.strokeRect(boxX, cy - boxH / 2, boxW, boxH);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, cx, cy + 1);
      ctx.restore();
    };

    // Crisp unobstructed high-contrast PCB silkscreen labels
    // 1) CPU_PWR1 8-pin (above EPS header at x=-0.42, y=1.72 — wide clear gap from both top VRM & DIMM_A1!)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.silkscreen,
      mbXToPx(-0.42),
      mbYToPy(1.905),
      24,
    );

    // 2) CPU_FAN 4-pin (cleanly separated to the right above CPU_FAN header at x=+0.58, y=1.79)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.cpuFan4Pin.silkscreen,
      mbXToPx(0.58),
      mbYToPy(1.92),
      26,
    );

    // 3) ATX_PWR1 24-pin (above right 24-pin header at x=0.76, y=0.56, clear of plug/grommet)
    drawSilkBadge('ATX_PWR1', mbXToPx(0.72), mbYToPy(1.23), 30);
    drawSilkBadge('24-pin', mbXToPx(0.72), mbYToPy(1.13), 28);

    // 4) DIMM slots bank header (tucked cleanly in open corridor between CPU_PWR1 & CPU_FAN) + slot labels below
    const dimmNames = getDimmSlotNames(slotCount);
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.dimm.silkscreen,
      mbXToPx(0.16),
      mbYToPy(1.86),
      24,
    );
    const dimmStartX = slotCount === 2 ? 0.06 : -0.06;
    const dimmStepX = slotCount === 2 ? 0.26 : 0.175;
    dimmNames.forEach((slotName, idx) => {
      const sx = dimmStartX + idx * dimmStepX;
      drawSilkBadge(
        slotName.replace('DIMM_', ''),
        mbXToPx(sx),
        mbYToPy(0.32),
        26,
      );
    });
    drawSilkBadge(
      dimmNames.join(' '),
      mbXToPx(0.21),
      mbYToPy(0.21),
      24,
    );

    // 5) PCIe x16 directly beneath reinforced PCIe x16 slot (y=-0.14)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.pcieX16.silkscreen,
      mbXToPx(-1.12),
      mbYToPy(-0.31),
      34,
    );

    // 6) Primary M.2_1 cleanly above M.2_1 slot (between CPU SOCKET y=0.54 and GPU top y=-0.07)
    drawSilkBadge(
      `${MOTHERBOARD_PORT_LABELS.m2.silkscreen}_1 · NVMe`,
      mbXToPx(-0.98),
      mbYToPy(0.425),
      26,
    );
    drawSilkBadge(
      `${MOTHERBOARD_PORT_LABELS.m2.silkscreen}_2`,
      mbXToPx(-0.02),
      mbYToPy(-0.35),
      22,
    );

    // 7) SATA (SATA1..4) above right-angle SATA header block on lower-right PCB
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.sata.silkscreen,
      mbXToPx(0.84),
      mbYToPy(-0.11),
      32,
      'right',
    );
    drawSilkBadge('SATA1..4', mbXToPx(0.86), mbYToPy(-0.8), 26, 'right');

    // 8) JFP1 / F_PANEL legend block cleanly below the 9-pin header (y=-0.78)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.jfp1.silkscreen,
      mbXToPx(0.32),
      mbYToPy(-0.96),
      28,
    );
    ctx.save();
    ctx.font = '800 22px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(
      MOTHERBOARD_PORT_LABELS.jfp1.pinout.join(' · '),
      mbXToPx(0.32),
      mbYToPy(-1.035),
    );
    ctx.restore();

    // 9) CPU SOCKET silkscreen cleanly below socket retention frame (y=0.54)
    drawSilkBadge('CPU SOCKET', mbXToPx(-0.88), mbYToPy(0.54), 28);

    // 10) BAT1 · CR2032 3V silkscreen cleanly below circular CMOS battery holder (x=-0.52, y=-0.82)
    drawSilkBadge('BAT1 · CR2032 3V', mbXToPx(-0.52), mbYToPy(-1.015), 24);

    if (mbName) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 44px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(mbName.toUpperCase(), 20), 116, h - 88);
    }
    ctx.restore();
  });
}

function createDupontLabelTexture(
  title: string,
  pins: string,
  accent: string,
): THREE.CanvasTexture {
  return createCanvasTexture(`dupont:${title}|${pins}|${accent}`, 512, 224, (ctx, w, h) => {
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 28, h);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.48)';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 78px Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 46, 82);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 46px Consolas, monospace';
    ctx.fillText(pins, 46, 166);
  });
}

/** 1:1 aspect-matched GPU shroud side plate (face 2.26 × 0.32 -> ratio 7.0625; canvas 1792 × 256 = 7.00) */
function createGpuLabelTexture(
  title: string,
  subtitle: string,
  needsExternalPower: boolean,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `gpu:${title}|${subtitle}|${needsExternalPower ? 1 : 0}`,
    1792,
    256,
    (ctx, w, h) => {
    ctx.fillStyle = '#191e26';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d97736';
    ctx.fillRect(0, 0, 28, h);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);

    const textMaxW = needsExternalPower ? 710 : w - 110;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#ffffff';
    fitFontSize(ctx, title, textMaxW, 82, 42, '"Segoe UI", sans-serif', 800);
    ctx.fillText(title, 56, 94);

    ctx.fillStyle = '#dbe4ef';
    fitFontSize(ctx, subtitle, textMaxW, 44, 24, 'Consolas, monospace', 700);
    ctx.fillText(subtitle, 56, 182);

    if (needsExternalPower) {
      // Positioned cleanly in the open mid-right shroud span (796..1132px) so even from the angled
      // front-right gpu_pcie camera the protruding 8-pin cable harness never overlaps the badge text!
      const badgeW = 336;
      const badgeH = 186;
      const badgeX = 796;
      const badgeY = (h - badgeH) / 2;
      ctx.fillStyle = '#0c1016';
      ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 5;
      ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);
      ctx.fillStyle = '#ffffff';
      fitFontSize(
        ctx,
        GPU_PORT_LABELS.pcie6Plus2.silkscreen,
        badgeW - 32,
        40,
        28,
        'Consolas, monospace',
        800,
      );
      ctx.textAlign = 'center';
      ctx.fillText(
        GPU_PORT_LABELS.pcie6Plus2.silkscreen,
        badgeX + badgeW / 2,
        badgeY + 66,
      );
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 29px Consolas, monospace';
      ctx.fillText('8-PIN PWR →', badgeX + badgeW / 2, badgeY + 132);
      ctx.textAlign = 'left';
    }
  });
}

/** 1:1 aspect-matched SATA connector side silkscreen (canvas 1280 × 256 = 5.00) */
function createSataSideSilkscreenTexture(): THREE.CanvasTexture {
  return createCanvasTexture('sataSide:v1', 1280, 256, (ctx, w, h) => {
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    // Left (-Z, u ≈ 0.35): wide 15-pin SATA Power
    const pwrX = Math.round(w * 0.348);
    ctx.fillStyle = '#fef08a';
    ctx.font = '800 44px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('15-pin SATA Power', pwrX, 58);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(pwrX - 170, 80);
    ctx.lineTo(pwrX + 170, 80);
    ctx.stroke();

    // Right (+Z, u ≈ 0.74): narrow 7-pin SATA Data
    const dataX = Math.round(w * 0.746);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('7-pin SATA Data', dataX, 212);
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(dataX - 150, 182);
    ctx.lineTo(dataX + 150, 182);
    ctx.stroke();
  });
}

/** Aspect-matched high-DPI banner label texture with auto-fitting typography (zero stretch or cutoff) */
function createLabelTexture(
  title: string,
  subtitle: string,
  bg = '#f6f3ec',
  fg = '#1a1e24',
  accent = '#b57a28',
  width = 1024,
  height = 320,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `label:${title}|${subtitle}|${bg}|${fg}|${accent}|${width}x${height}`,
    width,
    height,
    (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const barW = Math.max(22, Math.round(w * 0.026));
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, barW, h);
    const isDarkBg = bg.startsWith('#1') || bg.startsWith('#2') || bg.startsWith('#3');
    ctx.strokeStyle = isDarkBg
      ? 'rgba(226, 232, 240, 0.3)'
      : 'rgba(28, 30, 33, 0.24)';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    const padLeft = barW + Math.max(26, Math.round(w * 0.028));
    const maxTextW = w - padLeft - 30;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = isDarkBg ? '#ffffff' : fg;
    const titleMaxPx = Math.round(h * 0.34);
    const titleMinPx = Math.max(24, Math.round(h * 0.16));
    fitFontSize(ctx, title, maxTextW, titleMaxPx, titleMinPx, '"Segoe UI", sans-serif', 800);
    ctx.fillText(title, padLeft, h * 0.36);

    ctx.fillStyle = isDarkBg ? '#e2e8f0' : '#334155';
    const subMaxPx = Math.round(h * 0.21);
    const subMinPx = Math.max(20, Math.round(h * 0.11));
    fitFontSize(ctx, subtitle, maxTextW, subMaxPx, subMinPx, 'Consolas, monospace', 700);
    ctx.fillText(subtitle, padLeft, h * 0.72);
  });
}

/** Dedicated 1:1 aspect-matched factory M.2 2280 NVMe brand label sticker (face 0.58 × 0.145 = 4.00 -> 1024 × 256) */
function createM2StickerTexture(
  slotLabel: string,
  driveName: string,
  capacityGb: number,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `m2Sticker:${slotLabel}|${driveName}|${capacityGb}`,
    1024,
    256,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#181d25');
      grad.addColorStop(0.55, '#12161c');
      grad.addColorStop(1, '#1d2430');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Architectural brand accent stripe on left edge + subtle metallic border
      ctx.fillStyle = '#d95f18';
      ctx.fillRect(0, 0, 26, h);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(26, 0, 6, h);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, w - 8, h - 8);

      // Right micro spec pill ('NVMe M.2')
      ctx.fillStyle = 'rgba(248, 250, 252, 0.1)';
      ctx.fillRect(w - 196, 30, 166, 62);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.32)';
      ctx.lineWidth = 3;
      ctx.strokeRect(w - 196, 30, 166, 62);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '800 32px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NVMe M.2', w - 113, 62);

      // Main title & subtitle cleanly unobstructed
      const padLeft = 54;
      const maxTitleW = w - padLeft - 216;
      const maxSubW = w - padLeft - 36;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const title = `[${slotLabel}] ${driveName}`;
      ctx.fillStyle = '#ffffff';
      fitFontSize(ctx, title, maxTitleW, 66, 34, '"Segoe UI", sans-serif', 800);
      ctx.fillText(title, padLeft, 92);

      const subtitle = `${capacityGb} GB · M.2 2280 PCIe NVMe SSD`;
      ctx.fillStyle = '#cbd5e1';
      fitFontSize(ctx, subtitle, maxSubW, 42, 24, 'Consolas, monospace', 700);
      ctx.fillText(subtitle, padLeft, 184);
    },
  );
}

/** Dedicated 1:1 square-ish anodized top cover for 2.5" SATA SSD (face 0.78 × 0.84 -> 768 × 832) */
function createSsdTopCoverTexture(
  slotLabel: string,
  name: string,
  capacityGb: number,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `ssdTop:${slotLabel}|${name}|${capacityGb}`,
    768,
    832,
    (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#323c4a');
    grad.addColorStop(0.5, '#27303c');
    grad.addColorStop(1, '#1e252f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle brushed anodized horizontal texture
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let y = 0; y < h; y += 10) {
      ctx.fillRect(0, y, w, 3);
    }

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    // Architectural amber stripe across upper third
    ctx.fillStyle = '#d99626';
    ctx.fillRect(44, 150, w - 88, 14);

    // Crisp recessed center specification badge
    ctx.fillStyle = '#12161d';
    ctx.fillRect(58, 286, w - 116, 260);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
    ctx.lineWidth = 5;
    ctx.strokeRect(58, 286, w - 116, 260);
    ctx.fillStyle = '#d99626';
    ctx.fillRect(58, 286, 22, 260);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const maxW = w - 190;
    const title = `[${slotLabel}] ${name}`;
    ctx.fillStyle = '#ffffff';
    fitFontSize(ctx, title, maxW, 50, 28, '"Segoe UI", sans-serif', 800);
    ctx.fillText(title, 102, 368);

    const sub = `2.5" SATA SSD · ${capacityGb} GB`;
    ctx.fillStyle = '#fde68a';
    fitFontSize(ctx, sub, maxW, 38, 24, 'Consolas, monospace', 700);
    ctx.fillText(sub, 102, 464);

    // 4 subtle machined corner mounting screw dimples
    for (const [sx, sy] of [
      [62, 62],
      [w - 62, 62],
      [62, h - 62],
      [w - 62, h - 62],
    ]) {
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(sx, sy, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function createCpuIhsTexture(cpuName: string | null): THREE.CanvasTexture {
  return createCanvasTexture(`cpuIhs:${cpuName ?? 'none'}`, 512, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#d8dfe7');
    grad.addColorStop(0.5, '#c7d0da');
    grad.addColorStop(1, '#bcc6d2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle brushed nickel horizontal micro-grain
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    for (let y = 0; y < h; y += 8) {
      ctx.fillRect(0, y, w, 2);
    }

    // Chamfered IHS rim border
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    // Laser-etched brand & model inscription
    const isAmd = Boolean(cpuName && /amd|ryzen|fx/i.test(cpuName));
    const brand = isAmd ? 'AMD RYZEN' : 'INTEL CORE';
    const shortModel = cpuName ? truncateText(shortCpuName(cpuName), 12) : 'CPU';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1e293b';
    ctx.font = '800 42px Consolas, monospace';
    ctx.fillText(brand, w / 2, h * 0.34);

    ctx.fillStyle = '#0f172a';
    ctx.font = '800 56px "Segoe UI", sans-serif';
    ctx.fillText(shortModel, w / 2, h * 0.52);

    ctx.fillStyle = '#475569';
    ctx.font = '700 28px Consolas, monospace';
    ctx.fillText('IHS · NICKEL-PLATED', w / 2, h * 0.68);

    // Gleaming gold Pin-1 alignment triangle in bottom-left corner
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(42, h - 42);
    ctx.lineTo(106, h - 42);
    ctx.lineTo(42, h - 106);
    ctx.closePath();
    ctx.fill();
  });
}

function createLgaSocketPadTexture(): THREE.CanvasTexture {
  return createCanvasTexture('lgaPad:v1', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#14181f';
    ctx.fillRect(0, 0, w, h);

    // Gleaming LGA gold pin matrix with central SMD capacitor island
    ctx.fillStyle = '#d49d2a';
    for (let row = 28; row < h - 28; row += 16) {
      for (let col = 28; col < w - 28; col += 16) {
        if (col > 168 && col < w - 168 && row > 168 && row < h - 168) {
          continue;
        }
        ctx.fillRect(col, row, 9, 9);
      }
    }

    // Center dark green SMD die cavity
    ctx.fillStyle = '#173728';
    ctx.fillRect(172, 172, w - 344, h - 344);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 5;
    ctx.strokeRect(172, 172, w - 344, h - 344);

    // Subtle micro SMD caps in center island
    ctx.fillStyle = '#b45309';
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        ctx.fillRect(198 + c * 32, 198 + r * 32, 16, 10);
      }
    }
  });
}

function createCmosBatteryTexture(): THREE.CanvasTexture {
  return createCanvasTexture('cmosCoin:v1', 512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const grad = ctx.createRadialGradient(cx - 48, cy - 48, 24, cx, cy, w * 0.52);
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(0.55, '#d5dde7');
    grad.addColorStop(0.88, '#b8c3d0');
    grad.addColorStop(1, '#8c99a8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Concentric machined coin rim
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.37, 0, Math.PI * 2);
    ctx.stroke();

    // Rotate canvas -90° so the CylinderGeometry top cap reads upright when rotated x = +PI/2 toward +Z!
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 92px Consolas, monospace';
    ctx.fillText('+', 0, -118);

    ctx.font = '800 84px "Segoe UI", sans-serif';
    ctx.fillText('CR2032', 0, 6);

    ctx.fillStyle = '#1e293b';
    ctx.font = '800 44px Consolas, monospace';
    ctx.fillText('LITHIUM 3V', 0, 92);

    ctx.fillStyle = '#334155';
    ctx.font = '700 30px Consolas, monospace';
    ctx.fillText('CMOS · BIOS', 0, 148);
    ctx.restore();
  });
}

/** 1:1 aspect-matched stamped brushed-aluminum 3.5" HDD top cover (lid 0.91 × 0.99 = 0.919; canvas 944 × 1024 = 0.922) */
function createHddTopCoverTexture(
  slotLabel: string,
  name: string,
  capacityGb: number,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `hddTop:${slotLabel}|${name}|${capacityGb}`,
    944,
    1024,
    (ctx, w, h) => {
    // Die-cast dark graphite outer frame
    ctx.fillStyle = '#1d2229';
    ctx.fillRect(0, 0, w, h);

    // Stamped brushed-aluminum recessed top cover plate
    const coverGrad = ctx.createLinearGradient(0, 0, w, h);
    coverGrad.addColorStop(0, '#dde3ea');
    coverGrad.addColorStop(0.5, '#c7d0da');
    coverGrad.addColorStop(1, '#b6c0cc');
    ctx.fillStyle = coverGrad;
    ctx.fillRect(42, 46, w - 84, h - 92);

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 12;
    ctx.strokeRect(42, 46, w - 84, h - 92);

    // Embossed circular platter housing contour (upper-right area)
    const platterX = w * 0.56;
    const platterY = h * 0.44;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(platterX, platterY, 295, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(platterX, platterY, 284, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle concentric spun-platter sheen inside recess
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
    ctx.lineWidth = 4;
    for (let r = 128; r <= 258; r += 32) {
      ctx.beginPath();
      ctx.arc(platterX, platterY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Dark spindle motor hub outline & silver screw collar
    ctx.fillStyle = '#1f2630';
    ctx.beginPath();
    ctx.arc(platterX, platterY, 90, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(platterX, platterY, 44, 0, Math.PI * 2);
    ctx.fill();

    // Curved voice-coil actuator arm & pivot bearing contour (lower-left)
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(210, 578, 86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(210, 578, 36, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(234, 556);
    ctx.quadraticCurveTo(346, 510, 418, 462);
    ctx.stroke();

    // High-contrast factory specification sticker along bottom edge with auto-fit typography
    ctx.fillStyle = '#0f141b';
    ctx.fillRect(80, 728, w - 160, 210);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(80, 728, 26, 210);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 6;
    ctx.strokeRect(80, 728, w - 160, 210);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const stickerMaxW = w - 236;
    const hddTitle = `[${slotLabel}] ${name}`;
    ctx.fillStyle = '#ffffff';
    fitFontSize(ctx, hddTitle, stickerMaxW, 52, 28, '"Segoe UI", sans-serif', 800);
    ctx.fillText(hddTitle, 128, 798);

    const hddSub = `3.5" SATA HDD · 7200 RPM · ${capacityGb} GB`;
    ctx.fillStyle = '#93c5fd';
    fitFontSize(ctx, hddSub, stickerMaxW, 40, 24, 'Consolas, monospace', 800);
    ctx.fillText(hddSub, 128, 882);

    // 4 machined corner Torx screws
    const screws: Array<[number, number]> = [
      [84, 88],
      [w - 84, 88],
      [84, h - 88],
      [w - 84, h - 88],
    ];
    for (const [sx, sy] of screws) {
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.arc(sx, sy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(sx, sy, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function createRj45PortFaceTexture(connected: boolean): THREE.CanvasTexture {
  return createCanvasTexture(`rj45:${connected ? 1 : 0}`, 256, 256, (ctx, w, h) => {
    // Metallic EMI shield surround
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    // Top-left green Link LED & Top-right amber Activity LED windows
    ctx.fillStyle = connected ? '#22c55e' : '#334155';
    ctx.fillRect(22, 22, 48, 32);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.strokeRect(22, 22, 48, 32);

    ctx.fillStyle = connected ? '#f59e0b' : '#334155';
    ctx.fillRect(w - 70, 22, 48, 32);
    ctx.strokeRect(w - 70, 22, 48, 32);

    // Authentic stepped inverted-T RJ-45 dark socket cavity
    ctx.fillStyle = '#070a0f';
    ctx.fillRect(40, 74, w - 80, 114);
    ctx.fillRect(78, 184, w - 156, 36);
    ctx.fillRect(96, 214, w - 192, 20);

    // 8 gleaming vertical gold spring pins across top of cavity
    ctx.fillStyle = '#f5be36';
    for (let i = 0; i < 8; i += 1) {
      ctx.fillRect(58 + i * 19, 86, 9, 44);
    }
  });
}

/** 1:1 aspect-matched rocker half label (face 0.20 × 0.14 -> 366 × 256) */
function createRockerLabelTexture(symbol: 'I' | 'O'): THREE.CanvasTexture {
  return createCanvasTexture(`rocker:${symbol}`, 366, 256, (ctx, w, h) => {
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 156px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, w / 2, h / 2 + 8);
  });
}

/** Shared Z coordinate alignment for GPU rear bracket sockets and silkscreen badges (HDMI & DisplayPort) */
function getGpuBracketPortZ(idx: number, totalPorts: number): number {
  const count = Math.max(1, Math.min(2, totalPorts));
  const center = -0.02;
  if (count === 1) return center;
  const step = 0.44;
  const start = center - ((count - 1) * step) / 2;
  return start + idx * step;
}

function getPortAccentHex(portLabel: string): string {
  if (portLabel === 'HDMI') return '#f59e0b';
  if (portLabel === 'DP' || portLabel === 'DisplayPort') return '#38bdf8';
  return '#e2e8f0';
}

/** 1:1 aspect-matched rear wall silkscreen (face 1.82 × 4.56 = 0.3991; canvas 1228 × 3072 = 0.3997) */
function createRearWallLabelTexture(
  moboPorts: string[],
  gpuPorts: string[],
  psuWatts: number | null,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `rearWall:${moboPorts.join(',')}|${gpuPorts.join(',')}|${psuWatts ?? 0}`,
    1228,
    3072,
    (ctx, cw, ch) => {
      const w = 1636;
      const h = 4096;
      ctx.save();
      ctx.scale(cw / w, ch / h);
      ctx.fillStyle = '#21262e';
    ctx.fillRect(0, 0, w, h);

    // Subtle metallic brushed panel seams & perimeter stamp
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
    ctx.lineWidth = 6;
    ctx.strokeRect(36, 56, w - 72, h - 112);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 3;
    ctx.strokeRect(52, 76, w - 104, h - 152);

    // Exact world (z, y) -> UV mapping for rearFrameMesh (z in [-0.90, +0.92], y in [-2.29, +2.27])
    const zToPx = (z: number) => ((z + 0.9) / 1.82) * w;
    const yToPy = (y: number) => ((2.27 - y) / 4.56) * h;

    const drawWallPill = (
      text: string,
      cx: number,
      cy: number,
      fontSize: number,
      accent = '#94a3b8',
      textColor = '#ffffff',
      align: CanvasTextAlign = 'center',
    ) => {
      ctx.save();
      ctx.font = `800 ${fontSize}px Consolas, monospace`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      const padX = Math.round(fontSize * 0.44);
      const textW = ctx.measureText(text).width;
      const boxW = textW + padX * 2 + 14;
      const boxH = Math.round(fontSize * 1.54);
      const boxX =
        align === 'center'
          ? cx - boxW / 2
          : align === 'right'
            ? cx - boxW + padX
            : cx - padX;
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(boxX, cy - boxH / 2, boxW, boxH);
      ctx.fillStyle = accent;
      ctx.fillRect(boxX, cy - boxH / 2, 10, boxH);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.56)';
      ctx.lineWidth = 3;
      ctx.strokeRect(boxX, cy - boxH / 2, boxW, boxH);
      ctx.fillStyle = textColor;
      const textX =
        align === 'center'
          ? cx + 4
          : align === 'left'
            ? cx + 8
            : cx - 2;
      ctx.fillText(text, textX, cy + 2);
      ctx.restore();
    };

    // 1) Rear I/O Header above shield (y in [0.58, 1.88], z in [-0.68, -0.02])
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 54px Consolas, monospace';
    ctx.fillText('REAR I/O', zToPx(-0.74), yToPy(2.11));

    ctx.font = '800 40px Consolas, monospace';
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(
      moboPorts.length > 0 ? moboPorts.join(' · ') : 'НЕТ ВИДЕО',
      zToPx(-0.18),
      yToPy(2.11),
    );
    ctx.fillStyle = '#bae6fd';
    ctx.font = '800 34px Consolas, monospace';
    ctx.fillText('USB 2.0 / 3.0 · LAN · AUDIO', zToPx(-0.74), yToPy(1.98));

    // Left-margin precision callouts aligned with Rear I/O digital video sockets (py = 1.56, 1.14)
    moboPorts.slice(0, 2).forEach((portLabel, idx) => {
      const py = yToPy(1.56 - idx * 0.42);
      drawWallPill(
        portLabel,
        zToPx(-0.73),
        py,
        32,
        getPortAccentHex(portLabel),
        '#ffffff',
        'right',
      );
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(zToPx(-0.72), py);
      ctx.lineTo(zToPx(-0.67), py);
      ctx.stroke();
    });

    // Subtle section divider above GPU expansion zone
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(zToPx(-0.78), yToPy(0.46));
    ctx.lineTo(zToPx(0.78), yToPy(0.46));
    ctx.stroke();

    // 2) GPU PCIe Expansion Bracket header + individual aligned HDMI / DP port labels above y = +0.07
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    const gpuHeader = 'GPU PCIe · ВИДЕОКАРТА';
    fitFontSize(ctx, gpuHeader, w * 0.76, 48, 32, 'Consolas, monospace', 800);
    ctx.fillText(gpuHeader, zToPx(-0.68), yToPy(0.36));

    if (gpuPorts.length > 0) {
      const visibleGpuPorts = gpuPorts.slice(0, 2);
      visibleGpuPorts.forEach((portLabel, idx) => {
        const pz = getGpuBracketPortZ(idx, visibleGpuPorts.length);
        const px = zToPx(pz);
        const py = yToPy(0.2);
        drawWallPill(portLabel, px, py, 40, getPortAccentHex(portLabel));
        // Downward alignment tick straight to bracket socket
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(px, py + 34);
        ctx.lineTo(px, yToPy(0.08));
        ctx.stroke();
      });
    } else {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 38px Consolas, monospace';
      ctx.fillText('ЗАГЛУШКА СЛОТА', zToPx(-0.66), yToPy(0.21));
    }

    // Subtle section divider above PSU zone
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(zToPx(-0.78), yToPy(-0.92));
    ctx.lineTo(zToPx(0.78), yToPy(-0.92));
    ctx.stroke();

    // 3) PSU Rear Wall header & aligned 220V IEC C14 / I / O callouts above y = -1.29
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    const psuHeader = `PSU AC 220V${psuWatts ? ` · ${psuWatts}W` : ''}`;
    fitFontSize(ctx, psuHeader, w * 0.82, 46, 32, 'Consolas, monospace', 800);
    ctx.fillText(psuHeader, zToPx(-0.74), yToPy(-1.04));
    drawWallPill(
      PSU_PORT_LABELS.iecC14.silkscreen,
      zToPx(-0.44),
      yToPy(-1.18),
      34,
      '#f59e0b',
      '#fef3c7',
    );
    drawWallPill(
      PSU_PORT_LABELS.rockerSwitch.silkscreen,
      zToPx(-0.04),
      yToPy(-1.18),
      34,
      '#22c55e',
      '#ffffff',
    );
    ctx.restore();
  });
}

/** 1:1 aspect-matched Rear I/O shield (face 0.66 × 1.30 = 0.5077; canvas 780 × 1536 = 0.5078) */
function createRearIoShieldTexture(moboPorts: string[]): THREE.CanvasTexture {
  return createCanvasTexture(
    `rearIoShield:${moboPorts.join(',')}`,
    780,
    1536,
    (ctx, cw, ch) => {
      const w = 1040;
      const h = 2048;
      ctx.save();
      ctx.scale(cw / w, ch / h);
      // Matte brushed aluminum I/O shield finish (high readability under workshop lights)
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#cfd6df');
    grad.addColorStop(0.5, '#c0c8d2');
    grad.addColorStop(1, '#cad1da');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle brushed horizontal grain
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let y = 0; y < h; y += 12) {
      ctx.fillRect(0, y, w, 4);
    }

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    // Shield bounds: z in [-0.68, -0.02] (d = 0.66), y in [0.58, 1.88] (h = 1.30)
    const zToPx = (z: number) => ((z + 0.68) / 0.66) * w;
    const yToPy = (y: number) => ((1.88 - y) / 1.3) * h;

    // Subtle vertical divider separating video/audio column from USB/LAN column
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(zToPx(-0.31), 24);
    ctx.lineTo(zToPx(-0.31), h - 24);
    ctx.stroke();

    const drawShieldTag = (
      text: string,
      cx: number,
      cy: number,
      boxW: number,
      boxH: number,
      fontSize: number,
      accent: string,
      textColor = '#ffffff',
    ) => {
      ctx.save();
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - boxW / 2, cy - boxH / 2, 14, boxH);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.56)';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);
      ctx.fillStyle = textColor;
      ctx.font = `800 ${fontSize}px Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, cx + 6, cy + 2);
      ctx.restore();
    };

    // Centered 2 digital video output badges above Rear I/O sockets (py = 1.56 HDMI, 1.14 DP)
    moboPorts.slice(0, 2).forEach((portLabel, idx) => {
      const py = yToPy(1.56 - idx * 0.42 + 0.14);
      const px = zToPx(-0.49);
      drawShieldTag(
        portLabel,
        px,
        py,
        292,
        88,
        54,
        getPortAccentHex(portLabel),
      );
    });

    // Individual USB port badges above each USB-A port (uy = 1.65, 1.32, 0.99)
    const usbTagSpecs = [
      { y: 1.65, label: 'USB 2.0 Клав.', accent: '#cbd5e1', color: '#ffffff' },
      { y: 1.32, label: 'USB 2.0 Мышь', accent: '#cbd5e1', color: '#ffffff' },
      { y: 0.99, label: 'USB 3.0 Флешка', accent: '#3b82f6', color: '#dbeafe' },
    ];
    for (const spec of usbTagSpecs) {
      const py = yToPy(spec.y + 0.128);
      const px = zToPx(-0.16);
      drawShieldTag(spec.label, px, py, 434, 88, 42, spec.accent, spec.color);
    }

    // Audio 3.5mm header above & OUT / MIC / IN micro-labels beneath the 3 color-coded jacks (y = 0.76)
    drawShieldTag(
      'AUDIO 3.5mm',
      zToPx(-0.46),
      yToPy(0.89),
      344,
      68,
      38,
      '#22c55e',
      '#ffffff',
    );
    const jackSubs = [
      { z: -0.58, label: 'OUT', color: '#16a34a' },
      { z: -0.46, label: 'MIC', color: '#db2777' },
      { z: -0.34, label: 'IN', color: '#2563eb' },
    ];
    for (const js of jackSubs) {
      const jx = zToPx(js.z);
      const jy = yToPy(0.642);
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(jx - 60, jy - 28, 120, 56);
      ctx.fillStyle = js.color;
      ctx.fillRect(jx - 60, jy - 28, 120, 10);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 32px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(js.label, jx, jy + 5);
    }

    // LAN RJ-45 badge directly below the metallic Ethernet jack (y = 0.76, z = -0.16)
    drawShieldTag(
      'LAN RJ-45',
      zToPx(-0.16),
      yToPy(0.64),
      308,
      68,
      38,
      '#f59e0b',
      '#fef3c7',
    );
    ctx.restore();
  });
}

/** 1:1 aspect-matched GPU expansion bracket (face 1.12 × 0.46 = 2.435; canvas 1248 × 512 = 2.4375) */
function createGpuBracketTexture(gpuPorts: string[]): THREE.CanvasTexture {
  return createCanvasTexture(
    `gpuBracket:${gpuPorts.join(',')}`,
    1248,
    512,
    (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#d2d8e0');
    grad.addColorStop(0.5, '#c1c9d3');
    grad.addColorStop(1, '#b4bdc8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    // Bracket bounds: z in [-0.58, +0.54] (d = 1.12), y in [-0.39, +0.07] (h = 0.46)
    const zToPx = (z: number) => ((z + 0.58) / 1.12) * w;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const visiblePorts = gpuPorts.slice(0, 2);
    visiblePorts.forEach((portLabel, idx) => {
      const pz = getGpuBracketPortZ(idx, visiblePorts.length);
      const px = zToPx(pz);
      const boxW = 290;
      const boxH = 98;
      const boxY = 20;
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(px - boxW / 2, boxY, boxW, boxH);
      ctx.fillStyle = getPortAccentHex(portLabel);
      ctx.fillRect(px - boxW / 2, boxY, boxW, 14);
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.58)';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(px - boxW / 2, boxY, boxW, boxH);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 54px Consolas, monospace';
      ctx.fillText(portLabel, px, boxY + 58);

      // Crisp downward triangle pointer straight onto the physical socket
      ctx.fillStyle = '#0b1017';
      ctx.beginPath();
      ctx.moveTo(px - 16, boxY + boxH);
      ctx.lineTo(px + 16, boxY + boxH);
      ctx.lineTo(px, boxY + boxH + 18);
      ctx.closePath();
      ctx.fill();
    });

    // Subtle airflow vent framing line on lower half
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.5)';
    ctx.lineWidth = 4;
    ctx.strokeRect(56, 336, w - 112, 128);
  });
}

/** 1:1 aspect-matched PSU rear wall (face 1.44 × 0.90 = 1.600; canvas 1280 × 800 = 1.600) with crisp grille clearance */
function createPsuRearSilkscreenTexture(
  psuWatts: number | null,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `psuRear:${psuWatts ?? 0}`,
    1280,
    800,
    (ctx, w, h) => {
    ctx.fillStyle = '#161a20';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // PSU panel bounds: z in [-0.74, +0.70] (d=1.44), y in [-2.19, -1.29] (h=0.90)
    // I / O bezel spans z in [-0.18, +0.10] -> u <= 0.5833; grille starts cleanly at u = 0.65 (zero overlap!)
    const grilleX = Math.round(w * 0.65);
    const grilleW = Math.round(w * 0.31);
    const grilleY = 112;
    const grilleH = h - 202;

    ctx.save();
    ctx.beginPath();
    ctx.rect(grilleX, grilleY, grilleW, grilleH);
    ctx.clip();
    ctx.fillStyle = '#090c11';
    ctx.fillRect(grilleX, grilleY, grilleW, grilleH);

    const r = 20;
    const dx = r * 1.78;
    const dy = r * 1.54;
    ctx.strokeStyle = '#3d4755';
    ctx.lineWidth = 5;
    for (let row = 0; row < 22; row += 1) {
      for (let col = 0; col < 14; col += 1) {
        const cx = grilleX + 12 + col * dx + (row % 2 === 0 ? 0 : dx / 2);
        const cy = grilleY + 14 + row * dy;
        ctx.beginPath();
        for (let s = 0; s < 6; s += 1) {
          const ang = (Math.PI / 3) * s + Math.PI / 6;
          const hx = cx + Math.cos(ang) * (r - 2.5);
          const hy = cy + Math.sin(ang) * (r - 2.5);
          if (s === 0) ctx.moveTo(hx, hy);
          else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 5;
    ctx.strokeRect(grilleX, grilleY, grilleW, grilleH);

    const zToPx = (z: number) => ((z + 0.74) / 1.44) * w;
    const yToPy = (y: number) => ((-1.29 - y) / 0.9) * h;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Crisp framed 220V IEC C14 label above inlet (z = -0.44 -> x = 267)
    const iecX = zToPx(-0.44);
    const topLabelY = yToPy(-1.4);
    const iecBoxW = 340;
    const labelBoxH = 82;
    ctx.fillStyle = '#090d13';
    ctx.fillRect(iecX - iecBoxW / 2, topLabelY - labelBoxH / 2, iecBoxW, labelBoxH);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.strokeRect(iecX - iecBoxW / 2, topLabelY - labelBoxH / 2, iecBoxW, labelBoxH);
    ctx.fillStyle = '#fef3c7';
    fitFontSize(
      ctx,
      PSU_PORT_LABELS.iecC14.silkscreen,
      iecBoxW - 32,
      44,
      28,
      'Consolas, monospace',
      800,
    );
    ctx.fillText(PSU_PORT_LABELS.iecC14.silkscreen, iecX, topLabelY + 2);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 30px Consolas, monospace';
    ctx.fillText('AC 220-240V~ 50Hz', iecX, yToPy(-2.08));

    // Crisp framed I / O label above rocker switch (z = -0.04 -> x = 622, stays strictly left of grille x = 832!)
    const swX = zToPx(-0.04);
    const swBoxW = 176;
    ctx.fillStyle = '#090d13';
    ctx.fillRect(swX - swBoxW / 2, topLabelY - labelBoxH / 2, swBoxW, labelBoxH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 5;
    ctx.strokeRect(swX - swBoxW / 2, topLabelY - labelBoxH / 2, swBoxW, labelBoxH);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px Consolas, monospace';
    ctx.fillText(PSU_PORT_LABELS.rockerSwitch.silkscreen, swX, topLabelY + 2);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 30px Consolas, monospace';
    ctx.fillText('ВКЛ / ВЫКЛ', swX, yToPy(-2.08));

    if (psuWatts) {
      const ratingText = `ATX ${psuWatts}W · 80+`;
      ctx.fillStyle = '#ffffff';
      fitFontSize(ctx, ratingText, grilleW, 38, 24, 'Consolas, monospace', 800);
      ctx.fillText(ratingText, grilleX + grilleW / 2, 62);
    }
  });
}

/** Realistic fine-pitched segmented gold contact fingers texture for RAM DIMM & GPU PCIe x16 edges */
function createGoldFingersTexture(
  vertical: boolean,
  notchFraction = 0.45,
): THREE.CanvasTexture {
  return createCanvasTexture(
    `goldFingers:${vertical ? 'v' : 'h'}|${notchFraction}`,
    vertical ? 128 : 512,
    vertical ? 512 : 128,
    (ctx, w, h) => {
    ctx.fillStyle = '#193527';
    ctx.fillRect(0, 0, w, h);

    const count = 42;
    const length = vertical ? h : w;
    const step = length / count;
    const notchIdx = Math.round(count * notchFraction);

    for (let i = 1; i < count - 1; i += 1) {
      if (Math.abs(i - notchIdx) <= 1) continue;
      ctx.fillStyle = i % 2 === 0 ? '#f6c343' : '#e0a426';
      if (vertical) {
        ctx.fillRect(10, i * step + 1.5, w - 20, step * 0.68);
      } else {
        ctx.fillRect(i * step + 1.5, 10, step * 0.68, h - 20);
      }
    }

    // Physical dark key notch cutout
    ctx.fillStyle = '#090d12';
    if (vertical) {
      ctx.fillRect(0, (notchIdx - 1) * step, w, step * 2.4);
    } else {
      ctx.fillRect((notchIdx - 1) * step, 0, step * 2.4, h);
    }
  });
}

/** High-DPI HDMI / DisplayPort rear socket face with beveled chrome shell & gold pin row */
function createRearVideoFaceTexture(
  kind: 'HDMI' | 'DisplayPort',
): THREE.CanvasTexture {
  return createCanvasTexture(`rearVideo:${kind}`, 512, 224, (ctx, w, h) => {
    // Brushed chrome housing shell
    ctx.fillStyle = '#d1d8e0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Dark recessed cavity with authentic HDMI chamfer or DisplayPort single-corner bevel
    ctx.beginPath();
    if (kind === 'HDMI') {
      ctx.moveTo(26, 30);
      ctx.lineTo(w - 26, 30);
      ctx.lineTo(w - 26, h - 66);
      ctx.lineTo(w - 64, h - 30);
      ctx.lineTo(64, h - 30);
      ctx.lineTo(26, h - 66);
    } else {
      ctx.moveTo(26, 30);
      ctx.lineTo(w - 26, 30);
      ctx.lineTo(w - 26, h - 30);
      ctx.lineTo(74, h - 30);
      ctx.lineTo(26, h - 76);
    }
    ctx.closePath();
    ctx.fillStyle = '#070a0f';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Internal dark wafer + gleaming gold contact teeth
    const waferY = kind === 'HDMI' ? 96 : 108;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(58, waferY, w - 116, 34);
    ctx.fillStyle = '#f8c33c';
    for (let i = 0; i < 10; i += 1) {
      ctx.fillRect(72 + i * 37, waferY + 6, 20, 22);
    }
  });
}

/** High-DPI metallic USB-A port face with black (USB 2.0) or cobalt-blue (USB 3.0 SS) inner tongue */
function createRearUsbFaceTexture(isUsb3: boolean): THREE.CanvasTexture {
  return createCanvasTexture(`rearUsb:${isUsb3 ? 3 : 2}`, 384, 192, (ctx, w, h) => {
    ctx.fillStyle = '#d1d8e0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#080b10';
    ctx.fillRect(26, 26, w - 52, h - 52);
    ctx.fillStyle = isUsb3 ? '#2563eb' : '#2a303a';
    ctx.fillRect(42, 42, w - 84, 46);
    ctx.fillStyle = '#f4bd38';
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(72 + i * 64, 64, 34, 20);
    }
  });
}

/** Realistic IEC C13 female 3-slot plug face for the loose 220V AC cord resting on the workbench */
function createIecC13FaceTexture(): THREE.CanvasTexture {
  return createCanvasTexture('iecC13Face:v1', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#1a1e24';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(46, 20);
    ctx.lineTo(w - 46, 20);
    ctx.lineTo(w - 18, 60);
    ctx.lineTo(w - 18, h - 20);
    ctx.lineTo(18, h - 20);
    ctx.lineTo(18, 60);
    ctx.closePath();
    ctx.fillStyle = '#111419';
    ctx.fill();
    ctx.stroke();

    // Three unmistakable recessed IEC female contact slots (left L, center-top PE, right N)
    const slots = [
      { x: 64, y: 152 },
      { x: 128, y: 92 },
      { x: 192, y: 152 },
    ];
    for (const s of slots) {
      ctx.fillStyle = '#040608';
      ctx.fillRect(s.x - 16, s.y - 34, 32, 68);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      ctx.strokeRect(s.x - 16, s.y - 34, 32, 68);
      ctx.fillStyle = '#d99626';
      ctx.fillRect(s.x - 7, s.y - 22, 14, 44);
    }
  });
}

/** High-DPI crisp molded identifier texture for loose cables & flash drive resting on the workbench */
function createCableBadgeTexture(
  title: string,
  accent: string,
  bg = '#141820',
): THREE.CanvasTexture {
  return createCanvasTexture(`cableBadge:${title}|${accent}|${bg}`, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, 30);
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.5)';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 108px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, h / 2 + 16);
  });
}

function createTube(
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
  trackGeom: <T extends THREE.BufferGeometry>(g: T) => T,
  tubularSegments = 20,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geom = trackGeom(
    new THREE.TubeGeometry(curve, tubularSegments, radius, 8, false),
  );
  return new THREE.Mesh(geom, material);
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

interface ScalarTween {
  value: number;
  start: number;
  target: number;
  elapsed: number;
  duration: number;
  active: boolean;
  onUpdate: (v: number) => void;
}

function tagInteractive(
  obj: THREE.Object3D,
  hitId: string,
  action: RigAction,
  zoneHover?: InspectableCaseZoneId,
  tooltipRu?: string,
): void {
  obj.traverse((child) => {
    child.userData.hitId = hitId;
    child.userData.action = action;
    child.userData.zoneHover = zoneHover;
    child.userData.tooltipRu = tooltipRu;
  });
}

/**
 * Builds the complete procedural 3D open-side PC tower, motherboard, installed hardware,
 * and persistent close-up detail groups ONCE per hardware topology.
 *
 * Switching zoom zones or toggling cables/components updates poses, visibility, tooltips,
 * and smooth physical 3D animations in-place via `applyRigState(nextState, animate)` in < 1ms
 * with ZERO geometry/texture teardown.
 *
 * Strict spoiler-free guarantee:
 * When `nextState.activeZoomZone === 'overview'`, ZERO close-up cables, ZERO tilted RAM/GPU sticks,
 * ZERO open latches, ZERO lifted coolers/CMOS batteries, and ZERO exposed connector pins are shown.
 */
export function buildPcCaseScene(
  initialState: RigState,
  options?: BuildPcSceneOptions,
): BuiltPcScene {
  const state = initialState;
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const uncachedTextures: THREE.Texture[] = [];
  const portTags: ScenePortTagAnchor[] = [];
  const dynamicDisposers: Array<() => void> = [];
  const registerDynamicMesh = (mesh: THREE.Mesh) => {
    dynamicDisposers.push(() => {
      mesh.geometry.dispose();
    });
    return mesh;
  };

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    if (!t.userData?.cached) {
      uncachedTextures.push(t);
    }
    return t;
  };

  // ==================== REUSABLE CUBIC EASE-OUT ANIMATION ENGINE ====================
  const tweens: ScalarTween[] = [];

  const registerTween = (
    initialValue: number,
    defaultDuration: number,
    onUpdate: (v: number) => void,
  ) => {
    const tween: ScalarTween = {
      value: initialValue,
      start: initialValue,
      target: initialValue,
      elapsed: defaultDuration,
      duration: defaultDuration,
      active: false,
      onUpdate,
    };
    tweens.push(tween);
    onUpdate(initialValue);

    return {
      setTarget(nextTarget: number, animate: boolean, durationOverride?: number) {
        if (!animate) {
          tween.value = nextTarget;
          tween.start = nextTarget;
          tween.target = nextTarget;
          tween.elapsed = durationOverride ?? defaultDuration;
          tween.active = false;
          tween.onUpdate(nextTarget);
          return;
        }
        if (Math.abs(tween.target - nextTarget) < 1e-5 && tween.active) {
          return;
        }
        if (Math.abs(tween.value - nextTarget) < 1e-5) {
          tween.value = nextTarget;
          tween.start = nextTarget;
          tween.target = nextTarget;
          tween.active = false;
          tween.onUpdate(nextTarget);
          return;
        }
        const baseDur = durationOverride ?? defaultDuration;
        const deltaFrac = Math.min(1, Math.abs(nextTarget - tween.value));
        tween.start = tween.value;
        tween.target = nextTarget;
        tween.elapsed = 0;
        tween.duration = Math.max(0.1, baseDur * Math.max(0.45, deltaFrac));
        tween.active = true;
      },
      getValue: () => tween.value,
      isActive: () => tween.active,
    };
  };

  // Entrance slide-in tween for newly installed Workbench components (260ms mechanical settle along +Z)
  const justAdded = options?.justAddedKeys;
  const applyEntranceSlide = (key: string, obj: THREE.Object3D, baseZ: number) => {
    if (!justAdded || !justAdded.has(key)) return;
    const entrance = registerTween(0, 0.26, (p) => {
      obj.position.z = baseZ + (1 - p) * 0.44;
    });
    entrance.setTarget(1, true, 0.26);
  };

  // Persistent zone detail visibility buckets & overview-only hitbox bucket
  const overviewHitGroup = new THREE.Group();
  root.add(overviewHitGroup);
  const overviewInteractiveMeshes: THREE.Object3D[] = [];
  const zoneDetailGroups: Record<InspectableCaseZoneId, THREE.Object3D[]> = {
    cpu_ram: [],
    power_panel: [],
    gpu_pcie: [],
    storage: [],
    psu_io: [],
  };
  const registerZoneDetail = (z: InspectableCaseZoneId, obj: THREE.Object3D) => {
    zoneDetailGroups[z].push(obj);
    return obj;
  };

  // Dynamic state updaters registered by each hardware subsystem, executed cleanly inside applyRigState
  type SubsystemApplyFn = (
    nextState: RigState,
    zone: ZoomZoneId,
    animate: boolean,
    nextHotspots: SceneHotspotAnchor[],
    nextInteractive: THREE.Object3D[],
  ) => void;
  const subsystemUpdaters: SubsystemApplyFn[] = [];

  const mb = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;
  const gpuNeedsPower = gpu ? getRequiredGpuPcieConnectors(gpu) > 0 : false;

  // ==================== SHARED MATERIALS ====================
  const matDesk = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9dee6,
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
  const matCaseInner = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20252b,
      roughness: 0.65,
      metalness: 0.25,
    }),
  );
  const matCaseTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.48,
      metalness: 0.45,
    }),
  );
  const matBrushedAlum = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd2db,
      roughness: 0.28,
      metalness: 0.76,
    }),
  );
  const matChrome = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.2,
      metalness: 0.86,
    }),
  );
  const matSsdChassis = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.34,
      metalness: 0.54,
    }),
  );
  const matDarkHeatsink = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4450,
      roughness: 0.4,
      metalness: 0.62,
    }),
  );
  const matCopper = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcf7a3c,
      roughness: 0.3,
      metalness: 0.82,
    }),
  );
  const matGold = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4bd38,
      emissive: 0x3b2704,
      emissiveIntensity: 0.36,
      roughness: 0.24,
      metalness: 0.74,
    }),
  );
  const matAudioPink = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.42 }),
  );
  const matCyanLed = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.9,
      roughness: 0.25,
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
  const matLatchIvory = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xebe6db,
      roughness: 0.45,
      metalness: 0.05,
    }),
  );
  const matRamPcb = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c3b2c,
      roughness: 0.5,
      metalness: 0.18,
    }),
  );
  const matFanBlade = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525b68,
      roughness: 0.46,
      metalness: 0.2,
    }),
  );
  const matWireYellow = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdca018, roughness: 0.5 }),
  );
  const matWireBlack = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.55 }),
  );
  const matWireRed = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb92b27, roughness: 0.45 }),
  );
  const matWireOrange = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd96b27, roughness: 0.5 }),
  );
  const matWireBlue = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2864b8, roughness: 0.48 }),
  );
  const matWireWhite = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 }),
  );
  const matWireGreen = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x248249, roughness: 0.5 }),
  );
  const matWirePurple = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.5 }),
  );
  const matUsbBlue = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35, metalness: 0.25 }),
  );

  const matHitProxy = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );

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

  // ==================== 1. WORKBENCH SURFACE & OPEN-SIDE PC TOWER ====================
  const desk = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(24, 18)),
    matDesk,
  );
  desk.rotation.x = -Math.PI / 2;
  desk.position.set(0, -2.42, 0);
  root.add(desk);

  // Subtle grounded contact shadow beneath the PC case (cached via LRU texture cache)
  const shadowTex = trackTex(
    createCanvasTexture('pc:deskShadow', 256, 256, (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w / 2, h / 2, 16, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(28, 30, 33, 0.22)');
      grad.addColorStop(0.65, 'rgba(28, 30, 33, 0.1)');
      grad.addColorStop(1, 'rgba(28, 30, 33, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }),
  );
  const shadowPlane = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(5.6, 3.4)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      }),
    ),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, -2.41, -0.02);
  root.add(shadowPlane);

  const chassis = new THREE.Group();
  root.add(chassis);

  // Motherboard tray backboard (z = -0.86)
  addBox(chassis, 4.52, 4.52, 0.08, matCaseInner, 0, -0.01, -0.86);
  // Top roof panel (y = +2.24)
  addBox(chassis, 4.6, 0.08, 1.82, matCaseOuter, 0, 2.24, 0.01);
  // Top perforated vent grille accent
  addBox(chassis, 2.9, 0.02, 1.1, matCaseTrim, -0.2, 2.285, 0.02);
  // Bottom floor panel (y = -2.26)
  addBox(chassis, 4.6, 0.08, 1.82, matCaseOuter, 0, -2.26, 0.01);
  // Front architectural bezel wall (x = +2.26)
  addBox(chassis, 0.1, 4.56, 1.82, matCaseOuter, 2.26, -0.01, 0.01);
  // Front brushed strip + subtle power indicator trim
  addBox(chassis, 0.04, 4.2, 0.08, matCaseTrim, 2.31, -0.01, 0.72);
  // Rear wall frame (x = -2.26) with crisp technical rear I/O & PSU markings on -X exterior
  const moboPortShortLabels = (mb?.onboardVideoOutputs ?? []).map((p) =>
    formatVideoPortLabel(p, true),
  );
  const gpuPortShortLabels = (gpu?.videoOutputs ?? []).map((p) =>
    formatVideoPortLabel(p, true),
  );
  const rearWallTex = trackTex(
    createRearWallLabelTexture(
      moboPortShortLabels,
      gpuPortShortLabels,
      psu?.wattage ?? null,
    ),
  );
  const rearWallExtMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rearWallTex,
      roughness: 0.72,
      metalness: 0.1,
    }),
  );
  const rearFrameMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.08, 4.56, 1.82)),
    [
      matCaseInner,
      rearWallExtMat,
      matCaseOuter,
      matCaseOuter,
      matCaseOuter,
      matCaseOuter,
    ],
  );
  rearFrameMesh.position.set(-2.26, -0.01, 0.01);
  chassis.add(rearFrameMesh);
  // Subtle open-side top/bottom/left/right chamfered frame rails facing +Z
  addBox(chassis, 4.6, 0.09, 0.06, matCaseTrim, 0, 2.22, 0.89);
  addBox(chassis, 4.6, 0.09, 0.06, matCaseTrim, 0, -2.24, 0.89);
  addBox(chassis, 0.09, 4.54, 0.06, matCaseTrim, -2.24, -0.01, 0.89);
  addBox(chassis, 0.09, 4.54, 0.06, matCaseTrim, 2.24, -0.01, 0.89);

  // Rubber tower feet resting firmly on desk (y = -2.42)
  for (const fx of [-1.75, 1.75]) {
    for (const fz of [-0.58, 0.58]) {
      const foot = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.18, 0.21, 0.14, 16)),
        matPlasticBlack,
      );
      foot.position.set(fx, -2.35, fz);
      chassis.add(foot);
    }
  }

  // Cable-routing rubber grommets along motherboard right edge
  for (const gy of [1.45, 0.45, -0.55]) {
    addBox(chassis, 0.16, 0.42, 0.04, matPlasticBlack, 1.04, gy, -0.81);
  }

  // Lower PSU Shroud with clean side window framing the PSU
  addBox(chassis, 3.24, 0.06, 1.66, matCaseTrim, -0.6, -1.24, 0.0);
  // Shroud right divider
  addBox(chassis, 0.06, 0.98, 1.66, matCaseTrim, 1.0, -1.75, 0.0);
  // Shroud front lower bezel strip (leaving window open to view PSU body)
  addBox(chassis, 3.24, 0.16, 0.06, matCaseOuter, -0.6, -2.16, 0.82);
  addBox(chassis, 0.92, 0.96, 0.06, matCaseOuter, 0.56, -1.74, 0.82);

  // Front 3-Bay Storage Drive Cage (x ∈ [+1.12, +2.14])
  addBox(chassis, 0.05, 2.95, 1.32, matCaseTrim, 2.14, 0.16, -0.08);
  addBox(chassis, 1.02, 0.05, 1.32, matCaseTrim, 1.64, 1.64, -0.08);
  addBox(chassis, 1.02, 0.05, 1.32, matCaseTrim, 1.64, -1.24, -0.08);

  // ==================== 2. MOTHERBOARD PCB & 5VSB LED ====================
  let standbyLedMat: THREE.MeshStandardMaterial | null = null;
  const standbyLedWorldPos = new THREE.Vector3(0.56, -0.08, -0.61);

  if (mb) {
    const mbGroup = new THREE.Group();
    root.add(mbGroup);

    // Brass standoffs behind motherboard
    for (const sx of [-1.92, -0.56, 0.8]) {
      for (const sy of [-0.94, 0.45, 1.84]) {
        const standoff = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 8)),
          matGold,
        );
        standoff.rotation.x = Math.PI / 2;
        standoff.position.set(sx, sy, -0.75);
        mbGroup.add(standoff);
      }
    }

    const mbTex = trackTex(
      createMotherboardTexture(mb.name, mb.memorySlots),
    );
    const mbFaceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: mbTex,
        roughness: 0.72,
        metalness: 0.06,
      }),
    );
    const mbEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x163325,
        roughness: 0.6,
        metalness: 0.15,
      }),
    );
    const mbPcb = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(3.02, 3.04, 0.06)),
      [mbEdgeMat, mbEdgeMat, mbEdgeMat, mbEdgeMat, mbFaceMat, mbEdgeMat],
    );
    mbPcb.position.set(-0.56, 0.45, -0.68);
    mbGroup.add(mbPcb);

    // Metallic Rear I/O Shroud block on top-left of motherboard
    addBox(mbGroup, 0.36, 1.18, 0.38, matBrushedAlum, -1.88, 1.24, -0.46);
    // Finned VRM Heatsinks (top & left of CPU socket) + ferrite choke cubes & solid capacitors
    addBox(mbGroup, 0.22, 0.88, 0.24, matDarkHeatsink, -1.52, 1.05, -0.53);
    addBox(mbGroup, 0.66, 0.18, 0.22, matDarkHeatsink, -1.04, 1.72, -0.54);
    for (let vi = 0; vi < 5; vi += 1) {
      addBox(
        mbGroup,
        0.08,
        0.08,
        0.07,
        matCaseTrim,
        -1.33,
        0.74 + vi * 0.15,
        -0.61,
      );
      const cap = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.028, 0.028, 0.08, 10)),
        matChrome,
      );
      cap.rotation.x = Math.PI / 2;
      cap.position.set(-1.33, 0.67 + vi * 0.15, -0.61);
      mbGroup.add(cap);
    }
    // Brushed aluminum Chipset Heatsink with subtle fin slots
    addBox(mbGroup, 0.36, 0.36, 0.11, matDarkHeatsink, 0.58, -0.44, -0.595);
    addBox(mbGroup, 0.32, 0.04, 0.12, matBrushedAlum, 0.58, -0.34, -0.59);
    addBox(mbGroup, 0.32, 0.04, 0.12, matBrushedAlum, 0.58, -0.54, -0.59);
    // BAT1 · CR2032 3V BIOS CMOS Battery Holder & Smoothly Animated Removable Lithium Coin Cell
    // Spoiler-free: ALWAYS snaps neutral seated on overview; animates smoothly in power_panel!
    const cmosPos = new THREE.Vector3(-0.52, -0.82, -0.63);
    const looseCoinPos = new THREE.Vector3(-0.92, -0.82, -0.36);
    const cmosGroup = new THREE.Group();
    mbGroup.add(cmosGroup);

    // Detailed black circular CR2032 battery socket + outer rim
    const cmosSocket = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.16, 0.16, 0.055, 24)),
      matPlasticBlack,
    );
    cmosSocket.rotation.x = Math.PI / 2;
    cmosSocket.position.copy(cmosPos);
    cmosGroup.add(cmosSocket);

    const cmosRim = new THREE.Mesh(
      trackGeom(new THREE.TorusGeometry(0.145, 0.018, 10, 24)),
      matCaseTrim,
    );
    cmosRim.position.set(cmosPos.x, cmosPos.y, cmosPos.z + 0.024);
    cmosGroup.add(cmosRim);

    // Metallic positive side retention spring clip
    addBox(
      cmosGroup,
      0.06,
      0.11,
      0.04,
      matChrome,
      cmosPos.x + 0.135,
      cmosPos.y,
      cmosPos.z + 0.032,
    );

    // Inner gleaming gold center contact pad & angled spring terminal (revealed automatically as coin lifts out!)
    const cmosGoldPads = registerZoneDetail('power_panel', new THREE.Group());
    cmosGroup.add(cmosGoldPads);
    const goldPad = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.058, 0.058, 0.016, 18)),
      matGold,
    );
    goldPad.rotation.x = Math.PI / 2;
    goldPad.position.set(cmosPos.x, cmosPos.y, cmosPos.z + 0.018);
    cmosGoldPads.add(goldPad);

    const springTab = addBox(
      cmosGoldPads,
      0.09,
      0.026,
      0.028,
      matGold,
      cmosPos.x - 0.04,
      cmosPos.y + 0.02,
      cmosPos.z + 0.026,
    );
    springTab.rotation.z = 0.25;

    // Persistent gleaming silver CR2032 3V lithium coin cell animated between seated holder (p=1) and parked spot (p=0)!
    const cmosCoinTex = trackTex(createCmosBatteryTexture());
    const cmosCoinTopMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: cmosCoinTex,
        roughness: 0.34,
        metalness: 0.62,
      }),
    );
    const cmosCoin = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.132, 0.132, 0.038, 24)),
      [matChrome, cmosCoinTopMat, matBrushedAlum],
    );
    cmosGroup.add(cmosCoin);

    // Generous click hitboxes inside power_panel (holder + parked removed position)
    const cmosHitGroup = registerZoneDetail('power_panel', new THREE.Group());
    cmosGroup.add(cmosHitGroup);
    addBox(
      cmosHitGroup,
      0.44,
      0.44,
      0.28,
      matHitProxy,
      cmosPos.x,
      cmosPos.y,
      cmosPos.z + 0.08,
    );
    const cmosLooseHit = addBox(
      cmosHitGroup,
      0.38,
      0.36,
      0.34,
      matHitProxy,
      looseCoinPos.x,
      looseCoinPos.y,
      looseCoinPos.z,
    );

    const cmosTween = registerTween(1, 0.3, (p) => {
      const liftArc = Math.sin(p * Math.PI) * 0.22;
      cmosCoin.position.set(
        THREE.MathUtils.lerp(looseCoinPos.x, cmosPos.x, p),
        THREE.MathUtils.lerp(looseCoinPos.y, cmosPos.y, p),
        THREE.MathUtils.lerp(looseCoinPos.z, cmosPos.z + 0.022, p) + liftArc,
      );
      cmosCoin.rotation.set(
        THREE.MathUtils.lerp(1.22, Math.PI / 2, p),
        0,
        THREE.MathUtils.lerp(-0.18, 0, p),
      );
    });

    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      const targetInstalled = z === 'power_panel' ? (nextState.cmosBatteryInstalled ? 1 : 0) : 1;
      cmosTween.setTarget(targetInstalled, animate && z === 'power_panel');
      cmosLooseHit.visible = z === 'power_panel' && !nextState.cmosBatteryInstalled;

      if (z === 'power_panel') {
        const cmosAction: RigAction = { type: 'TOGGLE_CMOS_BATTERY' };
        const cmosTooltip = nextState.cmosBatteryInstalled
          ? 'Батарейка BIOS CR2032 3V (установлена) — нажмите, чтобы извлечь'
          : 'Батарейка BIOS CR2032 3V (извлечена, лежит рядом с держателем) — нажмите, чтобы вставить в BAT1';
        tagInteractive(cmosGroup, 'svg-cmos-battery', cmosAction, undefined, cmosTooltip);
        nextInteractive.push(cmosGroup);

        nextHotspots.push({
          id: 'cmos-battery',
          testId: 'svg-cmos-battery',
          label: 'Батарейка CR2032',
          sublabel: 'BAT1 · 3V',
          ariaLabel: 'Батарейка BIOS CR2032 3V — нажмите, чтобы извлечь или установить',
          tooltipRu: cmosTooltip,
          worldPos: new THREE.Vector3(-1.62, -0.94, -0.24),
          anchorWorldPos: !nextState.cmosBatteryInstalled
            ? new THREE.Vector3(-0.92, -0.82, -0.34)
            : new THREE.Vector3(cmosPos.x, cmosPos.y, cmosPos.z + 0.06),
          action: cmosAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-installed',
            value: String(nextState.cmosBatteryInstalled),
          },
        });
      }
    });

    // Physical 5VSB Standby SMD LED (updated dynamically in applyRigState!)
    standbyLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b424c,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.3,
      }),
    );
    const ledHousing = addBox(
      mbGroup,
      0.11,
      0.09,
      0.04,
      matPlasticBlack,
      standbyLedWorldPos.x,
      standbyLedWorldPos.y,
      -0.63,
    );
    ledHousing.name = 'mobo-5vsb-housing';
    const ledDome = new THREE.Mesh(
      trackGeom(new THREE.SphereGeometry(0.036, 12, 12)),
      standbyLedMat,
    );
    ledDome.position.copy(standbyLedWorldPos);
    mbGroup.add(ledDome);

    subsystemUpdaters.push((nextState) => {
      if (!standbyLedMat) return;
      const hasStandby = getCaseOverviewSummary(nextState).hasStandbyPower;
      standbyLedMat.color.setHex(hasStandby ? 0x22c55e : 0x3b424c);
      standbyLedMat.emissive.setHex(hasStandby ? 0x16a34a : 0x000000);
      standbyLedMat.emissiveIntensity = hasStandby ? 1.4 : 0;
    });

    // Physical 3D right-angle SATA1..4 header block on lower-right motherboard PCB
    const sataHeaderGroup = new THREE.Group();
    mbGroup.add(sataHeaderGroup);
    addBox(sataHeaderGroup, 0.14, 0.52, 0.12, matPlasticBlack, 0.85, -0.46, -0.59);
    const mbSataGoldPins = registerZoneDetail('storage', new THREE.Group());
    sataHeaderGroup.add(mbSataGoldPins);
    for (let sIdx = 0; sIdx < 4; sIdx += 1) {
      const sy = -0.28 - sIdx * 0.12;
      addBox(sataHeaderGroup, 0.05, 0.08, 0.09, matCaseInner, 0.91, sy, -0.59);
      addBox(mbSataGoldPins, 0.06, 0.028, 0.065, matGold, 0.915, sy, -0.59);
    }

    // Permanent Primary M.2_1 M-Key Socket & 2280 Standoff between CPU Cooler (y≈0.54) and GPU PCIe x16 (y=-0.14)
    const primaryM2X = -0.98;
    const primaryM2Y = 0.24;
    const m2BaseSocket = new THREE.Group();
    m2BaseSocket.name = 'mobo-m2-1-socket';
    mbGroup.add(m2BaseSocket);
    addBox(m2BaseSocket, 0.09, 0.21, 0.075, matPlasticBlack, primaryM2X + 0.41, primaryM2Y, -0.618);
    addBox(m2BaseSocket, 0.035, 0.155, 0.03, matGold, primaryM2X + 0.365, primaryM2Y, -0.605);
    // Brass 2280 standoff boss on left end of M.2_1 bay
    const m2Standoff = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.034, 0.034, 0.052, 12)),
      matGold,
    );
    m2Standoff.rotation.x = Math.PI / 2;
    m2Standoff.position.set(primaryM2X - 0.385, primaryM2Y, -0.625);
    m2BaseSocket.add(m2Standoff);
  }

  // ==================== 3. CPU SOCKET, THERMAL PASTE, 4 COOLER STYLES, CPU_FAN & DIMM RAM ====================
  let cpuFanRotor: THREE.Object3D | null = null;
  const cpuFanRotors: CpuFanRotorEntry[] = [];
  const cpuRamGroup = new THREE.Group();
  root.add(cpuRamGroup);

  const cpuCenterX = -0.88;
  const cpuCenterY = 1.02;
  const cpuZoneAction: RigAction = { type: 'SET_ZOOM_ZONE', zone: 'cpu_ram' };

  const matThermalPaste = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      roughness: 0.36,
      metalness: 0.44,
    }),
  );
  const matAioHose = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.64,
      metalness: 0.14,
    }),
  );

  // Helper: realistic 7-blade spinning fan unit along +Z, +X, or -Y local axis
  const createAxialFanUnit = (
    parent: THREE.Object3D,
    size: number,
    depth: number,
    axis: 'x' | 'y' | 'z',
    cx: number,
    cy: number,
    cz: number,
  ): THREE.Object3D => {
    const fanGroup = new THREE.Group();
    fanGroup.position.set(cx, cy, cz);
    parent.add(fanGroup);

    const frameW = axis === 'x' ? depth : size;
    const frameH = axis === 'y' ? depth : size;
    const frameD = axis === 'z' ? depth : size;
    addBox(fanGroup, frameW, frameH, frameD, matPlasticBlack, 0, 0, 0);

    const ringRadius = size * 0.42;
    const fanRing = new THREE.Mesh(
      trackGeom(new THREE.TorusGeometry(ringRadius, size * 0.04, 10, 24)),
      matCaseTrim,
    );
    if (axis === 'x') {
      fanRing.rotation.y = Math.PI / 2;
      fanRing.position.x = depth * 0.45;
    } else if (axis === 'y') {
      fanRing.rotation.x = Math.PI / 2;
      fanRing.position.y = -depth * 0.45;
    } else {
      fanRing.position.z = depth * 0.45;
    }
    fanGroup.add(fanRing);

    const rotor = new THREE.Group();
    if (axis === 'x') rotor.position.x = depth * 0.32;
    else if (axis === 'y') rotor.position.y = -depth * 0.32;
    else rotor.position.z = depth * 0.32;

    const hub = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(size * 0.13, size * 0.13, depth * 0.55, 16)),
      matCaseTrim,
    );
    if (axis === 'x') hub.rotation.z = Math.PI / 2;
    else if (axis === 'z') hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    const bladeLen = size * 0.29;
    for (let b = 0; b < 7; b += 1) {
      const angle = (b / 7) * Math.PI * 2;
      const bWrap = new THREE.Group();
      if (axis === 'x') {
        bWrap.rotation.x = angle;
        const blade = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(0.02, bladeLen, size * 0.095)),
          matFanBlade,
        );
        blade.position.set(0, size * 0.21, 0.02);
        blade.rotation.z = 0.34;
        bWrap.add(blade);
      } else if (axis === 'y') {
        bWrap.rotation.y = angle;
        const blade = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(size * 0.095, 0.02, bladeLen)),
          matFanBlade,
        );
        blade.position.set(0.02, 0, size * 0.21);
        blade.rotation.z = 0.34;
        bWrap.add(blade);
      } else {
        bWrap.rotation.z = angle;
        const blade = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(size * 0.095, bladeLen, 0.02)),
          matFanBlade,
        );
        blade.position.set(0.02, size * 0.21, 0);
        blade.rotation.y = 0.34;
        bWrap.add(blade);
      }
      rotor.add(bWrap);
    }

    fanGroup.add(rotor);
    cpuFanRotors.push({ rotor, axis });
    if (!cpuFanRotor) {
      cpuFanRotor = rotor;
    }
    return rotor;
  };

  let cpuGroupRef: THREE.Group | null = null;
  let socketGroupRef: THREE.Group | null = null;

  if (mb) {
    // Detailed CPU Socket + Metallic ILM Frame + Gleaming LGA Gold Pad Cavity + Hinged Side Retention Lever
    const socketGroup = new THREE.Group();
    socketGroup.position.set(cpuCenterX, cpuCenterY, -0.62);
    cpuRamGroup.add(socketGroup);
    socketGroupRef = socketGroup;

    // Outer metallic ILM retention surround
    addBox(socketGroup, 0.78, 0.78, 0.055, matDarkHeatsink, 0, 0, 0);
    // Silver stainless ILM clamping frame border (4 rails)
    addBox(socketGroup, 0.72, 0.055, 0.068, matBrushedAlum, 0, 0.34, 0.01);
    addBox(socketGroup, 0.72, 0.055, 0.068, matBrushedAlum, 0, -0.34, 0.01);
    addBox(socketGroup, 0.055, 0.72, 0.068, matBrushedAlum, -0.34, 0, 0.01);
    addBox(socketGroup, 0.055, 0.72, 0.068, matBrushedAlum, 0.34, 0, 0.01);

    // Inner recessed gold LGA pad array (clearly visible when empty or CPU tilted/unseated!)
    const lgaTex = trackTex(createLgaSocketPadTexture());
    const lgaMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: lgaTex,
        roughness: 0.42,
        metalness: 0.48,
      }),
    );
    const padPlane = new THREE.Mesh(
      trackGeom(new THREE.PlaneGeometry(0.58, 0.58)),
      lgaMat,
    );
    padPlane.position.set(0, 0, 0.032);
    socketGroup.add(padPlane);

    // Hinged chrome ILM loading retention lever along right edge (smoothly pivots 0° ↔ 65°!)
    const leverPivot = new THREE.Group();
    leverPivot.position.set(0.42, -0.32, 0.03);
    socketGroup.add(leverPivot);

    const leverShaft = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.016, 0.016, 0.66, 10)),
      matChrome,
    );
    leverShaft.position.set(0, 0.33, 0.015);
    leverPivot.add(leverShaft);
    // Bent thumb tip at top of lever
    const leverTip = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 10)),
      matChrome,
    );
    leverTip.rotation.z = Math.PI / 2;
    leverTip.position.set(0.05, 0.65, 0.015);
    leverPivot.add(leverTip);

    const socketLeverHit = registerZoneDetail(
      'cpu_ram',
      addBox(socketGroup, 0.22, 0.84, 0.22, matHitProxy, 0.42, 0, 0.08),
    );
    socketLeverHit.name = 'cpu-socket-lever-hit';

    overviewInteractiveMeshes.push(socketGroup);

    // Persistent Exposed CPU IHS + Animated 3D Thermal Paste (always built when CPU installed; revealed automatically whenever cooler lifts!)
    if (cpu) {
      const cpuEntranceWrap = new THREE.Group();
      cpuRamGroup.add(cpuEntranceWrap);
      applyEntranceSlide('cpu', cpuEntranceWrap, 0);

      const cpuGroup = new THREE.Group();
      cpuGroup.position.set(cpuCenterX, cpuCenterY, -0.58);
      cpuEntranceWrap.add(cpuGroup);
      cpuGroupRef = cpuGroup;

      // Organic green CPU PCB substrate
      addBox(cpuGroup, 0.58, 0.58, 0.038, matRamPcb, 0, 0, 0);

      // Brushed nickel-silver IHS with crisp engraved model inscription & gold Pin-1 triangle
      const ihsTex = trackTex(createCpuIhsTexture(cpu.name));
      const ihsTopMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: ihsTex,
          roughness: 0.44,
          metalness: 0.42,
        }),
      );
      const ihsMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.49, 0.49, 0.044)),
        [
          matBrushedAlum,
          matBrushedAlum,
          matBrushedAlum,
          matBrushedAlum,
          ihsTopMat,
          matBrushedAlum,
        ],
      );
      ihsMesh.position.set(0, 0, 0.038);
      cpuGroup.add(ihsMesh);

      // Persistent 3D metallic silver-grey thermal paste (center pea + X-pattern) smoothly scales 0.001 ↔ 1.0!
      const pasteGroup = new THREE.Group();
      pasteGroup.position.set(0, 0, 0.062);
      cpuGroup.add(pasteGroup);

      const pea = new THREE.Mesh(
        trackGeom(new THREE.SphereGeometry(0.088, 16, 12)),
        matThermalPaste,
      );
      pea.scale.set(1.08, 1.0, 0.34);
      pasteGroup.add(pea);

      const xAngles = [Math.PI / 4, -Math.PI / 4];
      for (const ang of xAngles) {
        const bead = new THREE.Mesh(
          trackGeom(new THREE.CapsuleGeometry(0.022, 0.24, 6, 12)),
          matThermalPaste,
        );
        bead.rotation.z = ang;
        bead.scale.set(1, 1, 0.48);
        pasteGroup.add(bead);
      }

      const cpuHitProxy = registerZoneDetail(
        'cpu_ram',
        addBox(cpuGroup, 0.66, 0.66, 0.2, matHitProxy, 0, 0, 0.06),
      );
      cpuHitProxy.name = 'cpu-ihs-hit';

      overviewInteractiveMeshes.push(cpuGroup);

      const cpuSeatTween = registerTween(1, 0.28, (p) => {
        leverPivot.rotation.x = THREE.MathUtils.lerp(-1.12, 0, p);
        leverPivot.rotation.z = THREE.MathUtils.lerp(-0.22, 0, p);
        cpuGroup.position.y = cpuCenterY + THREE.MathUtils.lerp(0.05, 0, p);
        cpuGroup.position.z = THREE.MathUtils.lerp(-0.45, -0.58, p);
        cpuGroup.rotation.x = THREE.MathUtils.lerp(0.3, 0, p);
        cpuGroup.rotation.y = THREE.MathUtils.lerp(-0.18, 0, p);
      });

      let pasteZoneActive = false;
      const pasteTween = registerTween(0, 0.26, (p) => {
        pasteGroup.visible = pasteZoneActive && p > 0.005;
        const s = Math.max(0.001, p);
        pasteGroup.scale.set(s, s, 0.22 + 0.78 * s);
      });

      subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
        const exposed = !cooler || (z === 'cpu_ram' && !nextState.coolerMounted);
        if (!cooler) {
          cpuGroup.visible = true;
        }
        const targetSeated = z === 'cpu_ram' ? (nextState.cpuSeated ? 1 : 0) : 1;
        cpuSeatTween.setTarget(targetSeated, animate && z === 'cpu_ram');

        pasteZoneActive = z === 'cpu_ram';
        const targetPaste =
          z === 'cpu_ram' && nextState.cpuSeated && nextState.thermalPasteApplied ? 1 : 0;
        pasteTween.setTarget(targetPaste, animate && z === 'cpu_ram' && exposed);

        if (z === 'overview') {
          tagInteractive(socketGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
          tagInteractive(cpuGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
        } else if (z === 'cpu_ram' && exposed) {
          const seatAction: RigAction = { type: 'TOGGLE_CPU_SEATED' };
          const seatTooltip = nextState.cpuSeated
            ? `Сокет CPU · ${shortCpuName(cpu.name)} (зафиксирован) — нажмите, чтобы открыть защёлку сокета`
            : `Сокет CPU · ${shortCpuName(cpu.name)} (не зафиксирован в сокете) — нажмите, чтобы установить и закрыть защёлку`;

          if (!nextState.cpuSeated) {
            tagInteractive(cpuGroup, 'svg-cpu-seat', seatAction, undefined, seatTooltip);
            nextInteractive.push(cpuGroup);
          } else {
            const pasteAction: RigAction = { type: 'TOGGLE_THERMAL_PASTE' };
            const pasteTooltip = nextState.thermalPasteApplied
              ? 'Термопаста на крышке CPU (нанесена) — нажмите, чтобы очистить'
              : 'Термопаста на крышке CPU (отсутствует, крышка сухая) — нажмите, чтобы нанести';
            tagInteractive(cpuGroup, 'svg-thermal-paste', pasteAction, undefined, pasteTooltip);
            nextInteractive.push(cpuGroup);

            nextHotspots.push({
              id: 'thermal-paste',
              testId: 'svg-thermal-paste',
              label: 'Термопаста',
              sublabel: 'IHS CPU',
              ariaLabel: 'Термопаста на крышке процессора — нажмите, чтобы нанести или очистить',
              tooltipRu: pasteTooltip,
              worldPos: new THREE.Vector3(-1.58, 0.64, -0.34),
              anchorWorldPos: new THREE.Vector3(cpuCenterX, cpuCenterY, -0.5),
              action: pasteAction,
              kind: 'connector',
              stateAttr: {
                name: 'data-applied',
                value: String(nextState.thermalPasteApplied),
              },
            });
          }

          tagInteractive(socketGroup, 'svg-cpu-seat', seatAction, undefined, seatTooltip);
          nextInteractive.push(socketGroup);

          nextHotspots.push({
            id: 'cpu-seat',
            testId: 'svg-cpu-seat',
            label: 'Сокет CPU',
            sublabel: shortCpuName(cpu.name),
            ariaLabel: 'Сокет и фиксатор процессора — нажмите для проверки посадки CPU',
            tooltipRu: seatTooltip,
            worldPos: new THREE.Vector3(-1.62, 1.06, -0.34),
            anchorWorldPos: new THREE.Vector3(cpuCenterX + 0.42, cpuCenterY + 0.08, -0.56),
            action: seatAction,
            kind: 'connector',
            stateAttr: {
              name: 'data-seated',
              value: String(nextState.cpuSeated),
            },
          });
        }
      });
    } else {
      subsystemUpdaters.push((_nextState, z) => {
        if (z === 'overview' && socketGroupRef) {
          tagInteractive(socketGroupRef, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
        }
      });
    }
  } else {
    // Invisible clickable tray area for empty-case overview clicks
    const emptyCpuHit = addBox(
      overviewHitGroup,
      1.6,
      1.2,
      0.1,
      matHitProxy,
      -0.55,
      1.05,
      -0.68,
    );
    tagInteractive(emptyCpuHit, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
    overviewInteractiveMeshes.push(emptyCpuHit);
  }

  // Cooler assembly with 4 visually distinct 3D models + smooth 320ms lift & park animation!
  let coolerWireLocalOffset = new THREE.Vector3(0.32, 0.42, 0.4);
  let coolerAssemblyRef: THREE.Group | null = null;
  let updateCoolerFanWires: (() => void) | null = null;

  if (cooler) {
    const coolerStyle: CoolerStyle = cooler.coolerStyle ?? 'tower_single';
    const coolerEntranceWrap = new THREE.Group();
    cpuRamGroup.add(coolerEntranceWrap);
    applyEntranceSlide('cooler', coolerEntranceWrap, 0);

    const coolerAssembly = new THREE.Group();
    coolerAssembly.position.set(cpuCenterX, cpuCenterY, -0.58);
    coolerEntranceWrap.add(coolerAssembly);
    coolerAssemblyRef = coolerAssembly;

    let rebuildAioHoses: (() => void) | null = null;
    let radGroupRef: THREE.Group | null = null;

    if (coolerStyle === 'box_low_profile') {
      const copperCore = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.18, 0.18, 0.09, 20)),
        matCopper,
      );
      copperCore.rotation.x = Math.PI / 2;
      copperCore.position.set(0, 0, 0.045);
      coolerAssembly.add(copperCore);

      const radialBody = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.4, 0.42, 0.18, 28)),
        matBrushedAlum,
      );
      radialBody.rotation.x = Math.PI / 2;
      radialBody.position.set(0, 0, 0.13);
      coolerAssembly.add(radialBody);

      for (let rf = 0; rf < 16; rf += 1) {
        const ang = (rf / 16) * Math.PI * 2;
        const fin = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(0.022, 0.17, 0.19)),
          matDarkHeatsink,
        );
        fin.position.set(Math.cos(ang) * 0.34, Math.sin(ang) * 0.34, 0.135);
        fin.rotation.z = ang + Math.PI / 2;
        coolerAssembly.add(fin);
      }

      for (const mx of [-0.36, 0.36]) {
        for (const my of [-0.36, 0.36]) {
          addBox(coolerAssembly, 0.08, 0.08, 0.07, matPlasticBlack, mx, my, 0.05);
        }
      }

      const shroud = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.39, 0.39, 0.09, 28, 1, true)),
        matPlasticBlack,
      );
      shroud.rotation.x = Math.PI / 2;
      shroud.position.set(0, 0, 0.25);
      coolerAssembly.add(shroud);
      createAxialFanUnit(coolerAssembly, 0.68, 0.08, 'z', 0, 0, 0.26);
      coolerWireLocalOffset = new THREE.Vector3(0.28, 0.28, 0.22);
    } else if (coolerStyle === 'tower_single') {
      addBox(coolerAssembly, 0.48, 0.48, 0.08, matCopper, 0, 0, 0.04);

      for (const hy of [-0.24, -0.08, 0.08, 0.24]) {
        const pipe = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.024, 0.024, 0.72, 10)),
          matCopper,
        );
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(-0.04, hy, 0.38);
        coolerAssembly.add(pipe);

        const capTip = new THREE.Mesh(
          trackGeom(new THREE.SphereGeometry(0.028, 10, 8)),
          matCopper,
        );
        capTip.position.set(-0.04, hy, 0.74);
        coolerAssembly.add(capTip);
      }

      for (let f = 0; f < 11; f += 1) {
        addBox(
          coolerAssembly,
          0.48,
          0.026,
          0.6,
          matBrushedAlum,
          -0.05,
          -0.42 + f * 0.084,
          0.4,
        );
      }
      addBox(coolerAssembly, 0.5, 0.9, 0.042, matDarkHeatsink, -0.05, 0, 0.71);
      addBox(coolerAssembly, 0.06, 0.86, 0.046, matBrushedAlum, -0.26, 0, 0.712);

      createAxialFanUnit(coolerAssembly, 0.8, 0.14, 'x', 0.28, 0, 0.4);
      addBox(coolerAssembly, 0.18, 0.018, 0.018, matChrome, 0.24, 0.36, 0.72);
      addBox(coolerAssembly, 0.18, 0.018, 0.018, matChrome, 0.24, -0.36, 0.72);
      coolerWireLocalOffset = new THREE.Vector3(0.32, 0.42, 0.4);
    } else if (coolerStyle === 'tower_dual') {
      addBox(coolerAssembly, 0.54, 0.54, 0.09, matCopper, 0, 0, 0.045);

      const towerOffsets = [-0.3, 0.2];
      for (const tx of towerOffsets) {
        for (let f = 0; f < 12; f += 1) {
          addBox(
            coolerAssembly,
            0.32,
            0.025,
            0.66,
            matBrushedAlum,
            tx,
            -0.44 + f * 0.08,
            0.44,
          );
        }
        addBox(coolerAssembly, 0.34, 0.96, 0.044, matDarkHeatsink, tx, 0, 0.78);
        for (const hy of [-0.35, -0.21, -0.07, 0.07, 0.21, 0.35]) {
          const pipeTip = new THREE.Mesh(
            trackGeom(new THREE.CylinderGeometry(0.022, 0.022, 0.06, 10)),
            matCopper,
          );
          pipeTip.rotation.x = Math.PI / 2;
          pipeTip.position.set(tx, hy, 0.8);
          coolerAssembly.add(pipeTip);
        }
      }

      createAxialFanUnit(coolerAssembly, 0.84, 0.14, 'x', -0.05, 0, 0.44);
      createAxialFanUnit(coolerAssembly, 0.84, 0.14, 'x', 0.45, 0, 0.44);
      coolerWireLocalOffset = new THREE.Vector3(0.46, 0.44, 0.44);
    } else {
      const copperPlate = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.28, 0.3, 0.06, 28)),
        matCopper,
      );
      copperPlate.rotation.x = Math.PI / 2;
      copperPlate.position.set(0, 0, 0.03);
      coolerAssembly.add(copperPlate);

      const pumpBody = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.32, 0.34, 0.22, 28)),
        matPlugDark,
      );
      pumpBody.rotation.x = Math.PI / 2;
      pumpBody.position.set(0, 0, 0.16);
      coolerAssembly.add(pumpBody);

      const pumpBezel = new THREE.Mesh(
        trackGeom(new THREE.TorusGeometry(0.31, 0.024, 10, 28)),
        matBrushedAlum,
      );
      pumpBezel.position.set(0, 0, 0.27);
      coolerAssembly.add(pumpBezel);

      const pumpRing = new THREE.Mesh(
        trackGeom(new THREE.TorusGeometry(0.18, 0.015, 10, 28)),
        matCyanLed,
      );
      pumpRing.position.set(0, 0, 0.278);
      coolerAssembly.add(pumpRing);

      const pumpEmblem = new THREE.Group();
      pumpEmblem.position.set(0, 0, 0.28);
      addBox(pumpEmblem, 0.14, 0.024, 0.01, matChrome, 0, 0, 0);
      addBox(pumpEmblem, 0.024, 0.14, 0.01, matChrome, 0, 0, 0);
      coolerAssembly.add(pumpEmblem);
      cpuFanRotors.push({ rotor: pumpEmblem, axis: 'z' });
      if (!cpuFanRotor) cpuFanRotor = pumpEmblem;

      for (const fy of [-0.08, 0.08]) {
        const fitting = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.038, 0.038, 0.11, 12)),
          matCaseTrim,
        );
        fitting.rotation.z = Math.PI / 2;
        fitting.position.set(0.34, fy, 0.18);
        coolerAssembly.add(fitting);
      }

      const radGroup = new THREE.Group();
      radGroup.position.set(-0.35, 2.08, 0.02);
      cpuRamGroup.add(radGroup);
      radGroupRef = radGroup;
      addBox(radGroup, 2.24, 0.18, 0.88, matPlasticBlack, 0, 0, 0);
      addBox(radGroup, 2.28, 0.04, 0.9, matCaseTrim, 0, 0.08, 0);
      addBox(radGroup, 0.18, 0.2, 0.9, matDarkHeatsink, 1.04, -0.01, 0);
      addBox(radGroup, 0.14, 0.2, 0.9, matDarkHeatsink, -1.06, -0.01, 0);
      for (let rf = 0; rf < 18; rf += 1) {
        addBox(radGroup, 0.02, 0.12, 0.02, matDarkHeatsink, -0.88 + rf * 0.1, 0, 0.445);
      }

      createAxialFanUnit(radGroup, 0.84, 0.13, 'y', -0.5, -0.16, 0);
      createAxialFanUnit(radGroup, 0.84, 0.13, 'y', 0.48, -0.16, 0);

      // Flexing braided coolant hoses updated dynamically while waterblock lifts/mounts!
      const radInlet1 = new THREE.Vector3(0.68, 1.98, 0.14);
      const radInlet2 = new THREE.Vector3(0.76, 1.98, -0.02);
      const hose1Mesh = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), matAioHose));
      const hose2Mesh = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), matAioHose));
      cpuRamGroup.add(hose1Mesh, hose2Mesh);

      rebuildAioHoses = () => {
        coolerAssembly.updateMatrixWorld(true);
        const barb1 = new THREE.Vector3(0.38, 0.08, 0.18).applyMatrix4(coolerAssembly.matrixWorld);
        const barb2 = new THREE.Vector3(0.38, -0.08, 0.18).applyMatrix4(coolerAssembly.matrixWorld);

        const g1 = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            barb1,
            new THREE.Vector3(barb1.x + 0.44, barb1.y + 0.18, barb1.z + 0.34),
            new THREE.Vector3(0.74, 1.38, 0.32),
            radInlet1,
          ]),
          16,
          0.04,
          8,
          false,
        );
        const g2 = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            barb2,
            new THREE.Vector3(barb2.x + 0.52, barb2.y + 0.04, barb2.z + 0.28),
            new THREE.Vector3(0.84, 1.24, 0.18),
            radInlet2,
          ]),
          16,
          0.04,
          8,
          false,
        );
        const prev1 = hose1Mesh.geometry;
        const prev2 = hose2Mesh.geometry;
        hose1Mesh.geometry = g1;
        hose2Mesh.geometry = g2;
        prev1.dispose();
        prev2.dispose();
      };
      rebuildAioHoses();

      overviewInteractiveMeshes.push(radGroup);
      coolerWireLocalOffset = new THREE.Vector3(0.18, 0.32, 0.22);
    }

    const coolerHitBox = registerZoneDetail(
      'cpu_ram',
      addBox(coolerAssembly, 0.96, 0.96, 0.88, matHitProxy, 0, 0, 0.38),
    );
    coolerHitBox.name = 'cooler-mount-hit';
    overviewInteractiveMeshes.push(coolerAssembly);

    const parkedPos = new THREE.Vector3(-1.58, 0.16, 0.04);
    const mountedPos = new THREE.Vector3(cpuCenterX, cpuCenterY, -0.58);

    const coolerMountTween = registerTween(1, 0.32, (p) => {
      const liftArc = Math.sin(p * Math.PI) * 0.32;
      coolerAssembly.position.set(
        THREE.MathUtils.lerp(parkedPos.x, mountedPos.x, p),
        THREE.MathUtils.lerp(parkedPos.y, mountedPos.y, p),
        THREE.MathUtils.lerp(parkedPos.z, mountedPos.z, p) + liftArc,
      );
      coolerAssembly.rotation.set(
        THREE.MathUtils.lerp(-0.22, 0, p),
        THREE.MathUtils.lerp(0.42, 0, p),
        THREE.MathUtils.lerp(0.06, 0, p),
      );
      if (cpuGroupRef) {
        cpuGroupRef.visible = p < 0.97;
      }
      if (rebuildAioHoses) {
        rebuildAioHoses();
      }
      if (updateCoolerFanWires) {
        updateCoolerFanWires();
      }
    });

    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      const targetMounted = z === 'cpu_ram' ? (nextState.coolerMounted ? 1 : 0) : 1;
      coolerMountTween.setTarget(targetMounted, animate && z === 'cpu_ram');

      if (z === 'overview') {
        tagInteractive(coolerAssembly, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
        if (radGroupRef) {
          tagInteractive(radGroupRef, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
        }
      } else if (z === 'cpu_ram') {
        const mountAction: RigAction = { type: 'TOGGLE_COOLER_MOUNTED' };
        const mountTooltip = nextState.coolerMounted
          ? `Кулер CPU (${truncateText(cooler.name, 26)}, установлен) — нажмите, чтобы снять с процессора`
          : `Кулер CPU (${truncateText(cooler.name, 26)}, снят) — нажмите, чтобы установить на процессор`;
        tagInteractive(coolerAssembly, 'svg-cooler-mount', mountAction, undefined, mountTooltip);
        nextInteractive.push(coolerAssembly);

        const isUnmounted = !nextState.coolerMounted;
        const anchorBase = isUnmounted ? parkedPos : mountedPos;
        nextHotspots.push({
          id: 'cooler-mount',
          testId: 'svg-cooler-mount',
          label: 'Кулер CPU',
          sublabel:
            coolerStyle === 'aio_liquid'
              ? 'СЖО 240мм'
              : coolerStyle === 'tower_dual'
                ? 'Двойная башня'
                : coolerStyle === 'tower_single'
                  ? 'Башня'
                  : 'Боксовый',
          ariaLabel: 'Крепление кулера процессора — нажмите, чтобы снять или установить кулер',
          tooltipRu: mountTooltip,
          worldPos: isUnmounted
            ? new THREE.Vector3(-1.66, 0.04, 0.18)
            : new THREE.Vector3(-1.58, 1.48, -0.22),
          anchorWorldPos: anchorBase.clone().add(new THREE.Vector3(0, 0.14, 0.36)),
          action: mountAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-mounted',
            value: String(nextState.coolerMounted),
          },
        });
      }
    });
  }

  // CPU_FAN 4-pin PWM Header (cleanly separated at x=+0.58, y=+1.79 clear of DIMM_B2 latch & CPU_PWR1!)
  const cpuFanPos = new THREE.Vector3(0.58, 1.79, -0.61);
  if (mb) {
    // Persistent white 4-pin PWM header housing visible across all zones (spoiler-free base)
    const fanBaseGroup = new THREE.Group();
    fanBaseGroup.name = 'cpu-fan-header';
    cpuRamGroup.add(fanBaseGroup);
    addBox(fanBaseGroup, 0.3, 0.11, 0.08, matLatchIvory, cpuFanPos.x, cpuFanPos.y, cpuFanPos.z);
    addBox(
      fanBaseGroup,
      0.22,
      0.036,
      0.13,
      matLatchIvory,
      cpuFanPos.x,
      cpuFanPos.y + 0.05,
      cpuFanPos.z + 0.028,
    );

    const fanHeaderGroup = registerZoneDetail('cpu_ram', new THREE.Group());
    fanBaseGroup.add(fanHeaderGroup);
    for (let p = 0; p < 4; p += 1) {
      const pin = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.013, 0.013, 0.13, 8)),
        matGold,
      );
      pin.rotation.x = Math.PI / 2;
      pin.position.set(cpuFanPos.x - 0.09 + p * 0.06, cpuFanPos.y, cpuFanPos.z + 0.065);
      fanHeaderGroup.add(pin);
    }

    if (cooler) {
      const fanPlugConnectedPos = new THREE.Vector3(cpuFanPos.x, cpuFanPos.y, cpuFanPos.z + 0.095);
      const fanPlugUnpluggedPos = new THREE.Vector3(
        cpuFanPos.x + 0.16,
        cpuFanPos.y + 0.08,
        cpuFanPos.z + 0.32,
      );
      const fanPlugGroup = new THREE.Group();
      fanHeaderGroup.add(fanPlugGroup);
      addBox(fanPlugGroup, 0.28, 0.115, 0.135, matPlugDark, 0, 0, 0);

      // Dynamic 3-wire curved PWM fan cable routing smoothly over the DIMM bank from cooler to CPU_FAN (+0.46, 1.77)!
      const wireColors = [matWireBlack, matWireYellow, matWireBlue];
      const fanWireMeshes = wireColors.map((wMat) => {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), wMat);
        fanHeaderGroup.add(mesh);
        return mesh;
      });

      const rebuildFanWires = () => {
        const origin = (coolerAssemblyRef?.position ?? new THREE.Vector3(cpuCenterX, cpuCenterY, -0.58))
          .clone()
          .add(coolerWireLocalOffset);
        const plug = fanPlugGroup.position;
        fanWireMeshes.forEach((mesh, wi) => {
          const dy = (wi - 1) * 0.022;
          const prev = mesh.geometry;
          mesh.geometry = new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(origin.x, origin.y + dy, origin.z),
              new THREE.Vector3(
                origin.x * 0.65 + plug.x * 0.35,
                Math.max(origin.y, plug.y) + 0.12 + dy,
                Math.max(origin.z, plug.z) + 0.12,
              ),
              new THREE.Vector3(
                origin.x * 0.2 + plug.x * 0.8,
                plug.y + 0.1 + dy,
                plug.z + 0.14,
              ),
              new THREE.Vector3(plug.x, plug.y + dy, plug.z + 0.06),
            ]),
            16,
            0.011,
            6,
            false,
          );
          prev.dispose();
        });
      };
      updateCoolerFanWires = rebuildFanWires;

      // Generous static hitbox spanning both header & unplugged plug pose
      addBox(
        fanHeaderGroup,
        0.54,
        0.32,
        0.46,
        matHitProxy,
        (cpuFanPos.x + fanPlugUnpluggedPos.x) / 2,
        (cpuFanPos.y + fanPlugUnpluggedPos.y) / 2,
        (cpuFanPos.z + fanPlugUnpluggedPos.z) / 2,
      );

      const cpuFanTween = registerTween(1, 0.24, (p) => {
        fanPlugGroup.position.lerpVectors(fanPlugUnpluggedPos, fanPlugConnectedPos, p);
        rebuildFanWires();
      });

      subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
        const targetConn = nextState.cables.cpuFanConnected ? 1 : 0;
        cpuFanTween.setTarget(targetConn, animate && z === 'cpu_ram');

        if (z === 'cpu_ram') {
          const fanAction: RigAction = { type: 'TOGGLE_CPU_FAN' };
          const fanTooltip = nextState.cables.cpuFanConnected
            ? 'CPU_FAN 4-pin (подключён) — нажмите, чтобы отсоединить вентилятор'
            : 'CPU_FAN 4-pin (отключён) — нажмите, чтобы подключить кулер CPU';
          tagInteractive(fanBaseGroup, 'svg-cpu-fan-plug', fanAction, undefined, fanTooltip);
          nextInteractive.push(fanBaseGroup);

          nextHotspots.push({
            id: 'cpu-fan-plug',
            testId: 'svg-cpu-fan-plug',
            label: MOTHERBOARD_PORT_LABELS.cpuFan4Pin.label,
            ariaLabel: 'Разъём вентилятора CPU_FAN 4-pin — нажмите для подключения или снятия',
            tooltipRu: fanTooltip,
            worldPos: new THREE.Vector3(0.96, 1.94, -0.36),
            anchorWorldPos: (nextState.cables.cpuFanConnected
              ? fanPlugConnectedPos
              : fanPlugUnpluggedPos
            ).clone(),
            action: fanAction,
            kind: 'connector',
            stateAttr: {
              name: 'data-connected',
              value: String(nextState.cables.cpuFanConnected),
            },
          });
        }
      });

      // Clean up dynamic fan wire geometries on scene dispose
      for (const m of fanWireMeshes) {
        registerDynamicMesh(m);
      }
    }
  }

  // DIMM RAM Slots & Smoothly Animated Seated/Unseated Sticks + Hinged Latches
  const slotCount = mb?.memorySlots ?? 4;
  const slotNames = getDimmSlotNames(slotCount);

  const ramGoldTex = trackTex(createGoldFingersTexture(true, 0.56));
  const matRamGoldFace = trackMat(
    new THREE.MeshStandardMaterial({
      map: ramGoldTex,
      emissive: 0x3b2704,
      emissiveIntensity: 0.32,
      roughness: 0.26,
      metalness: 0.72,
    }),
  );

  if (mb) {
    const dimmGroup = new THREE.Group();
    cpuRamGroup.add(dimmGroup);
    overviewInteractiveMeshes.push(dimmGroup);

    const startX = slotCount === 2 ? 0.06 : -0.06;
    const stepX = slotCount === 2 ? 0.26 : 0.175;

    for (let idx = 0; idx < slotCount; idx += 1) {
      const sx = startX + idx * stepX;
      const stick = state.ramSticks.find((s) => s.slotIndex === idx);
      const spec = stick ? getRamById(stick.ramId) : undefined;

      const slotGroup = new THREE.Group();
      slotGroup.position.set(sx, 1.0, -0.61);
      dimmGroup.add(slotGroup);

      addBox(slotGroup, 0.078, 1.16, 0.11, matPlasticBlack, 0, 0, 0.02);
      addBox(slotGroup, 0.082, 0.05, 0.12, matCaseTrim, 0, -0.06, 0.025);
      addBox(slotGroup, 0.084, 0.1, 0.145, matLatchIvory, 0, -0.61, 0.04);

      const topLatchPivot = new THREE.Group();
      topLatchPivot.position.set(0, 0.58, 0.02);
      addBox(topLatchPivot, 0.09, 0.125, 0.165, matLatchIvory, 0, 0.055, 0.03);
      addBox(topLatchPivot, 0.092, 0.036, 0.06, matLatchIvory, 0, 0.115, 0.095);
      slotGroup.add(topLatchPivot);

      if (stick && spec) {
        const stickPivot = new THREE.Group();
        stickPivot.position.set(0, -0.52, 0.04);
        slotGroup.add(stickPivot);

        const goldEdge = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(0.046, 1.04, 0.155)),
          [
            matRamGoldFace,
            matRamGoldFace,
            matGold,
            matGold,
            matGold,
            matGold,
          ],
        );
        goldEdge.position.set(0, 0.52, 0.045);
        stickPivot.add(goldEdge);
        addBox(stickPivot, 0.038, 1.08, 0.34, matRamPcb, 0, 0.52, 0.25);
        for (let chip = 0; chip < 8; chip += 1) {
          addBox(
            stickPivot,
            0.05,
            0.088,
            0.165,
            matPlasticBlack,
            0,
            0.1 + chip * 0.12,
            0.26,
          );
        }
        addBox(stickPivot, 0.048, 1.08, 0.058, matDarkHeatsink, 0, 0.52, 0.425);
        addBox(stickPivot, 0.05, 1.06, 0.018, matBrushedAlum, 0, 0.52, 0.455);

        const ramTween = registerTween(1, 0.28, (p) => {
          topLatchPivot.position.z = THREE.MathUtils.lerp(0.04, 0.02, p);
          topLatchPivot.rotation.x = THREE.MathUtils.lerp(-1.18, 0, p);
          stickPivot.position.y = THREE.MathUtils.lerp(-0.45, -0.52, p);
          stickPivot.position.z = THREE.MathUtils.lerp(0.2, 0.04, p);
          stickPivot.rotation.x = THREE.MathUtils.lerp(0.34, 0, p);
        });

        applyEntranceSlide(`ram:${idx}`, slotGroup, -0.61);

        subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
          const liveStick = nextState.ramSticks.find((s) => s.slotIndex === idx);
          const seated = liveStick ? liveStick.seated : true;
          const targetSeated = z === 'cpu_ram' ? (seated ? 1 : 0) : 1;
          ramTween.setTarget(targetSeated, animate && z === 'cpu_ram');

          if (z === 'cpu_ram' && liveStick) {
            const ramAction: RigAction = {
              type: 'TOGGLE_RAM_SEATED',
              slotIndex: idx,
            };
            const ramTooltip = liveStick.seated
              ? `${slotNames[idx]} (${spec.capacityGb} ГБ, защёлкнут) — нажмите, чтобы освободить модуль`
              : `${slotNames[idx]} (${spec.capacityGb} ГБ, не дожат) — нажмите, чтобы защёлкнуть в слот`;
            tagInteractive(slotGroup, `svg-ram-slot-${idx}`, ramAction, undefined, ramTooltip);
            nextInteractive.push(slotGroup);

            nextHotspots.push({
              id: `ram-slot-${idx}`,
              testId: `svg-ram-slot-${idx}`,
              label: slotNames[idx],
              sublabel: `${spec.capacityGb} ГБ`,
              ariaLabel: `Слот ОЗУ ${slotNames[idx]} (${spec.name}) — нажмите для проверки посадки`,
              tooltipRu: ramTooltip,
              worldPos: new THREE.Vector3(
                sx + (idx < 2 ? -0.14 : 0.24),
                0.24 - (idx % 2) * 0.14,
                -0.28,
              ),
              anchorWorldPos: new THREE.Vector3(
                sx,
                !liveStick.seated ? 1.44 : 1.0,
                !liveStick.seated ? -0.22 : -0.34,
              ),
              action: ramAction,
              kind: 'connector',
              stateAttr: {
                name: 'data-seated',
                value: String(liveStick.seated),
              },
            });
          }
        });
      }
    }

    subsystemUpdaters.push((_nextState, z) => {
      if (z === 'overview') {
        tagInteractive(dimmGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
      }
    });
  }

  // ==================== 4. POWER HEADERS (ATX 24-PIN, EPS 8-PIN) & F_PANEL ====================
  const powerGroup = new THREE.Group();
  root.add(powerGroup);
  const powerZoneAction: RigAction = {
    type: 'SET_ZOOM_ZONE',
    zone: 'power_panel',
  };

  if (mb) {
    // 4a. CPU_PWR1 (4+4 pin EPS 12V) cleanly separated between top VRM (x<=-0.71) & DIMM_A1 (x>=-0.11)!
    const epsPos = new THREE.Vector3(-0.42, 1.72, -0.61);
    const epsGroup = new THREE.Group();
    epsGroup.name = 'cpu-pwr1-header';
    powerGroup.add(epsGroup);
    addBox(epsGroup, 0.34, 0.15, 0.12, matPlasticBlack, epsPos.x, epsPos.y, epsPos.z + 0.02);

    const epsDetailGroup = registerZoneDetail('power_panel', new THREE.Group());
    epsGroup.add(epsDetailGroup);

    // Exposed 8 brass pins inside 2x4 EPS housing (only shown when actively inspecting power_panel!)
    for (let col = 0; col < 4; col += 1) {
      for (let row = 0; row < 2; row += 1) {
        const pin = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(0.028, 0.028, 0.1)),
          matGold,
        );
        pin.position.set(
          epsPos.x - 0.105 + col * 0.07,
          epsPos.y - 0.032 + row * 0.064,
          epsPos.z + 0.06,
        );
        epsDetailGroup.add(pin);
      }
    }

    const epsConnectedPos = new THREE.Vector3(epsPos.x, epsPos.y, epsPos.z + 0.12);
    const epsUnpluggedPos = new THREE.Vector3(epsPos.x + 0.08, epsPos.y + 0.08, epsPos.z + 0.36);
    const epsPlugGroup = new THREE.Group();
    epsDetailGroup.add(epsPlugGroup);
    addBox(epsPlugGroup, 0.32, 0.15, 0.17, matPlugDark, 0, 0, 0);
    // Molded 4+4 split seam & side retention locking clip on EPS plug
    addBox(epsPlugGroup, 0.015, 0.16, 0.175, matCaseTrim, 0, 0, 0);
    addBox(epsPlugGroup, 0.12, 0.036, 0.15, matCaseTrim, 0, 0.085, -0.01);
    addBox(epsPlugGroup, 0.44, 0.26, 0.34, matHitProxy, 0, 0, 0);
    addBox(epsDetailGroup, 0.46, 0.28, 0.36, matHitProxy, epsPos.x, epsPos.y, epsPos.z + 0.08);

    const epsWireSpecs = [
      { dy: 0.04, mat: matWireYellow },
      { dy: 0.01, mat: matWireYellow },
      { dy: -0.02, mat: matWireBlack },
      { dy: -0.05, mat: matWireBlack },
    ];
    const epsWireMeshes = epsWireSpecs.map((w) => {
      const m = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), w.mat));
      epsDetailGroup.add(m);
      return m;
    });

    const rebuildEpsWires = () => {
      const p = epsPlugGroup.position;
      epsWireSpecs.forEach((w, wi) => {
        const mesh = epsWireMeshes[wi];
        const prev = mesh.geometry;
        mesh.geometry = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(p.x + 0.04, p.y + w.dy, p.z + 0.06),
            new THREE.Vector3(p.x + 0.45, p.y + 0.1 + w.dy, p.z + 0.16),
            new THREE.Vector3(1.04, 1.52 + w.dy, -0.78),
          ]),
          12,
          0.017,
          6,
          false,
        );
        prev.dispose();
      });
    };

    const epsTween = registerTween(1, 0.25, (p) => {
      epsPlugGroup.position.lerpVectors(epsUnpluggedPos, epsConnectedPos, p);
      rebuildEpsWires();
    });

    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      epsTween.setTarget(nextState.cables.epsCpuPower ? 1 : 0, animate && z === 'power_panel');
      if (z === 'power_panel') {
        const epsAction: RigAction = { type: 'TOGGLE_EPS_CPU' };
        const epsTooltip = nextState.cables.epsCpuPower
          ? 'CPU_PWR1 8-pin (подключён) — нажмите, чтобы отключить питание CPU'
          : 'CPU_PWR1 8-pin (отключён) — нажмите, чтобы подключить 4+4 EPS';
        tagInteractive(epsGroup, 'svg-eps-cpu-plug', epsAction, undefined, epsTooltip);
        nextInteractive.push(epsGroup);

        nextHotspots.push({
          id: 'eps-cpu-plug',
          testId: 'svg-eps-cpu-plug',
          label: MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.label,
          sublabel: MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.sublabel,
          ariaLabel: 'Разъём питания процессора CPU_PWR1 8-pin (4+4 EPS) — нажмите для подключения или снятия',
          tooltipRu: epsTooltip,
          worldPos: new THREE.Vector3(-0.74, 1.98, -0.45),
          anchorWorldPos: (nextState.cables.epsCpuPower
            ? epsConnectedPos
            : epsUnpluggedPos
          ).clone(),
          action: epsAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(nextState.cables.epsCpuPower),
          },
        });
      }
    });

    // 4b. ATX_PWR1 (24-pin main motherboard power) along right board edge
    const atxPos = new THREE.Vector3(0.76, 0.56, -0.61);
    const atxGroup = new THREE.Group();
    powerGroup.add(atxGroup);
    addBox(atxGroup, 0.2, 0.96, 0.14, matPlasticBlack, atxPos.x, atxPos.y, atxPos.z + 0.03);
    // Socket side latch catch
    addBox(atxGroup, 0.03, 0.22, 0.12, matCaseTrim, atxPos.x + 0.11, atxPos.y, atxPos.z + 0.03);

    const atxDetailGroup = registerZoneDetail('power_panel', new THREE.Group());
    atxGroup.add(atxDetailGroup);

    // Exposed 12x2 brass contacts inside ATX 24-pin housing
    for (let row = 0; row < 12; row += 1) {
      for (let col = 0; col < 2; col += 1) {
        const pin = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(0.03, 0.03, 0.095)),
          matGold,
        );
        pin.position.set(
          atxPos.x - 0.036 + col * 0.072,
          atxPos.y - 0.42 + row * 0.076,
          atxPos.z + 0.07,
        );
        atxDetailGroup.add(pin);
      }
    }

    const atxConnectedPos = new THREE.Vector3(atxPos.x, atxPos.y, atxPos.z + 0.14);
    const atxUnpluggedPos = new THREE.Vector3(atxPos.x + 0.36, atxPos.y, atxPos.z + 0.4);
    const atxPlugGroup = new THREE.Group();
    atxDetailGroup.add(atxPlugGroup);
    addBox(atxPlugGroup, 0.2, 0.94, 0.2, matPlugDark, 0, 0, 0);
    // 20+4 split seam, side retention latch lever & molded cable comb
    addBox(atxPlugGroup, 0.21, 0.02, 0.21, matCaseTrim, 0, -0.3, 0);
    addBox(atxPlugGroup, 0.04, 0.24, 0.16, matCaseTrim, 0.115, 0, -0.01);
    addBox(atxPlugGroup, 0.06, 0.84, 0.06, matCaseTrim, 0.32, 0, 0.19);
    addBox(atxPlugGroup, 0.34, 1.04, 0.34, matHitProxy, 0, 0, 0);
    addBox(atxDetailGroup, 0.34, 1.06, 0.32, matHitProxy, atxPos.x, atxPos.y, atxPos.z + 0.08);

    const atxWires = [
      matWireOrange,
      matWireRed,
      matWireBlack,
      matWireYellow,
      matWireGreen,
      matWirePurple,
      matWireBlack,
      matWireRed,
      matWireYellow,
    ];
    const atxWireMeshes = atxWires.map((wMat) => {
      const m = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), wMat));
      atxDetailGroup.add(m);
      return m;
    });

    const rebuildAtxWires = () => {
      const p = atxPlugGroup.position;
      atxWireMeshes.forEach((mesh, idx) => {
        const wy = p.y - 0.36 + idx * 0.09;
        const prev = mesh.geometry;
        mesh.geometry = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(p.x, wy, p.z + 0.08),
            new THREE.Vector3(p.x + 0.36, wy, p.z + 0.22),
            new THREE.Vector3(1.12, 0.46 + (idx - 4) * 0.04, -0.78),
          ]),
          12,
          0.018,
          6,
          false,
        );
        prev.dispose();
      });
    };

    const atxTween = registerTween(1, 0.26, (p) => {
      atxPlugGroup.position.lerpVectors(atxUnpluggedPos, atxConnectedPos, p);
      rebuildAtxWires();
    });

    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      atxTween.setTarget(nextState.cables.atx24Pin ? 1 : 0, animate && z === 'power_panel');
      if (z === 'power_panel') {
        const atxAction: RigAction = { type: 'TOGGLE_ATX_24PIN' };
        const atxTooltip = nextState.cables.atx24Pin
          ? 'ATX_PWR1 24-pin (подключён) — нажмите, чтобы отсоединить основное питание платы'
          : 'ATX_PWR1 24-pin (отключён) — нажмите, чтобы подключить 24-pin к плате';
        tagInteractive(atxGroup, 'svg-atx-24pin-plug', atxAction, undefined, atxTooltip);
        nextInteractive.push(atxGroup);

        nextHotspots.push({
          id: 'atx-24pin-plug',
          testId: 'svg-atx-24pin-plug',
          label: MOTHERBOARD_PORT_LABELS.atx24Pin.label,
          ariaLabel: 'Основной разъём питания материнской платы ATX_PWR1 24-pin — нажмите для подключения или снятия',
          tooltipRu: atxTooltip,
          worldPos: new THREE.Vector3(1.56, 0.88, -0.35),
          anchorWorldPos: (nextState.cables.atx24Pin
            ? atxConnectedPos
            : atxUnpluggedPos
          ).clone(),
          action: atxAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(nextState.cables.atx24Pin),
          },
        });
      }
    });

    // 4c. JFP1 / F_PANEL (9-pin Intel header) at lower-right of motherboard
    const fpPos = new THREE.Vector3(0.32, -0.78, -0.61);
    const fpGroup = new THREE.Group();
    powerGroup.add(fpGroup);

    // Header base block
    addBox(fpGroup, 0.72, 0.26, 0.08, matPlasticBlack, fpPos.x, fpPos.y, fpPos.z + 0.01);

    const fpDetailGroup = registerZoneDetail('power_panel', new THREE.Group());
    fpGroup.add(fpDetailGroup);

    // Subtle color-coded base strips under pins (Green PWR_LED, Blue PWR_SW, Orange HDD_LED, Red RESET_SW)
    addBox(fpDetailGroup, 0.24, 0.09, 0.02, matWireGreen, fpPos.x - 0.195, fpPos.y + 0.055, fpPos.z + 0.045);
    addBox(fpDetailGroup, 0.24, 0.09, 0.02, matWireBlue, fpPos.x + 0.065, fpPos.y + 0.055, fpPos.z + 0.045);
    addBox(fpDetailGroup, 0.24, 0.09, 0.02, matWireOrange, fpPos.x - 0.195, fpPos.y - 0.055, fpPos.z + 0.045);
    addBox(fpDetailGroup, 0.24, 0.09, 0.02, matWireRed, fpPos.x + 0.065, fpPos.y - 0.055, fpPos.z + 0.045);

    // 9 gleaming brass vertical pins (top: pins 2,4,6,8 + missing #10 key; bottom: 1,3,5,7,9)
    for (let col = 0; col < 5; col += 1) {
      const px = fpPos.x - 0.26 + col * 0.13;
      const botPin = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 8)),
        matGold,
      );
      botPin.rotation.x = Math.PI / 2;
      botPin.position.set(px, fpPos.y - 0.055, fpPos.z + 0.08);
      fpDetailGroup.add(botPin);

      if (col < 4) {
        const topPin = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 8)),
          matGold,
        );
        topPin.rotation.x = Math.PI / 2;
        topPin.position.set(px, fpPos.y + 0.055, fpPos.z + 0.08);
        fpDetailGroup.add(topPin);
      }
    }

    // Attached passive DuPont plugs with readable pinout labels (PWR_LED 2-4, HDD_LED 1-3, RESET_SW 5-7)
    const dupontSpecs = [
      {
        title: 'PWR_LED',
        pins: 'PINS 2-4',
        accent: '#16a34a',
        pos: new THREE.Vector3(fpPos.x - 0.195, fpPos.y + 0.055, fpPos.z + 0.11),
      },
      {
        title: 'HDD_LED',
        pins: 'PINS 1-3',
        accent: '#d97706',
        pos: new THREE.Vector3(fpPos.x - 0.195, fpPos.y - 0.055, fpPos.z + 0.11),
      },
      {
        title: 'RESET_SW',
        pins: 'PINS 5-7',
        accent: '#dc2626',
        pos: new THREE.Vector3(fpPos.x + 0.065, fpPos.y - 0.055, fpPos.z + 0.11),
      },
    ];
    for (const dp of dupontSpecs) {
      const dpTex = trackTex(createDupontLabelTexture(dp.title, dp.pins, dp.accent));
      const dpFrontMat = trackMat(
        new THREE.MeshStandardMaterial({ map: dpTex, roughness: 0.45 }),
      );
      const dpMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.22, 0.09, 0.16)),
        [matPlugDark, matPlugDark, dpFrontMat, matPlugDark, dpFrontMat, matPlugDark],
      );
      dpMesh.position.copy(dp.pos);
      fpDetailGroup.add(dpMesh);
    }

    // Clickable animated PWR_SW 2-pin DuPont plug (over pins 6 & 8 OR lifted clearly upward/forward!)
    const swConnectedPos = new THREE.Vector3(fpPos.x + 0.065, fpPos.y + 0.055, fpPos.z + 0.12);
    const swUnpluggedPos = new THREE.Vector3(fpPos.x + 0.08, fpPos.y + 0.28, fpPos.z + 0.36);
    const pwrSwPlugGroup = new THREE.Group();
    fpDetailGroup.add(pwrSwPlugGroup);

    const swLabelTex = trackTex(
      createDupontLabelTexture('PWR_SW', 'PINS 6-8', '#2864b8'),
    );
    const swFrontMat = trackMat(
      new THREE.MeshStandardMaterial({ map: swLabelTex, roughness: 0.45 }),
    );
    const swMesh = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.24, 0.1, 0.18)),
      [matPlugDark, matPlugDark, swFrontMat, matPlugDark, swFrontMat, matPlugDark],
    );
    pwrSwPlugGroup.add(swMesh);
    addBox(pwrSwPlugGroup, 0.36, 0.22, 0.28, matHitProxy, 0, 0, 0);
    addBox(fpDetailGroup, 0.84, 0.36, 0.28, matHitProxy, fpPos.x, fpPos.y, fpPos.z + 0.08);

    const fpBlueWire = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), matWireBlue));
    const fpWhiteWire = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), matWireWhite));
    fpDetailGroup.add(fpBlueWire, fpWhiteWire);

    const rebuildFpWires = () => {
      const sp = pwrSwPlugGroup.position;
      const prevB = fpBlueWire.geometry;
      fpBlueWire.geometry = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(sp.x + 0.04, sp.y + 0.015, sp.z + 0.08),
          new THREE.Vector3(sp.x + 0.35, sp.y - 0.04, sp.z + 0.18),
          new THREE.Vector3(1.04, -0.68, -0.78),
        ]),
        12,
        0.014,
        6,
        false,
      );
      prevB.dispose();

      const prevW = fpWhiteWire.geometry;
      fpWhiteWire.geometry = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(sp.x - 0.03, sp.y - 0.015, sp.z + 0.08),
          new THREE.Vector3(sp.x + 0.32, sp.y - 0.08, sp.z + 0.18),
          new THREE.Vector3(1.04, -0.74, -0.78),
        ]),
        12,
        0.014,
        6,
        false,
      );
      prevW.dispose();
    };

    const fpTween = registerTween(1, 0.24, (p) => {
      const clearZ = Math.sin(p * Math.PI) * 0.07;
      pwrSwPlugGroup.position.set(
        THREE.MathUtils.lerp(swUnpluggedPos.x, swConnectedPos.x, p),
        THREE.MathUtils.lerp(swUnpluggedPos.y, swConnectedPos.y, p),
        THREE.MathUtils.lerp(swUnpluggedPos.z, swConnectedPos.z, p) + clearZ,
      );
      rebuildFpWires();
    });

    const jfp1Legend = getJfp1PinoutLegend();
    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      fpTween.setTarget(nextState.cables.frontPanelPowerSw ? 1 : 0, animate && z === 'power_panel');
      if (z === 'power_panel') {
        const fpAction: RigAction = { type: 'TOGGLE_FPANEL_POWER_SW' };
        const fpTooltip = nextState.cables.frontPanelPowerSw
          ? 'JFP1 · PWR_SW (пины 6-8, подключён) — нажмите, чтобы снять фишку кнопки питания'
          : 'JFP1 · PWR_SW (пины 6-8, снят) — нажмите, чтобы надеть фишку на контакты 6-8';
        tagInteractive(fpGroup, 'svg-fpanel-pwr-plug', fpAction, undefined, fpTooltip);
        nextInteractive.push(fpGroup);

        nextHotspots.push({
          id: 'fpanel-pwr-plug',
          testId: 'svg-fpanel-pwr-plug',
          label: jfp1Legend.title,
          sublabel: 'PWR_SW (пины 6-8)',
          ariaLabel: 'Фишка кнопки питания POWER SW на колодке JFP1 / F_PANEL (пины 6 и 8) — нажмите для подключения или снятия',
          tooltipRu: fpTooltip,
          worldPos: new THREE.Vector3(1.38, -0.78, -0.35),
          anchorWorldPos: (nextState.cables.frontPanelPowerSw
            ? swConnectedPos
            : swUnpluggedPos
          ).clone(),
          action: fpAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(nextState.cables.frontPanelPowerSw),
          },
        });
      }
    });

    overviewInteractiveMeshes.push(powerGroup);
    subsystemUpdaters.push((_nextState, z) => {
      if (z === 'overview') {
        tagInteractive(powerGroup, 'case-node-power-panel', powerZoneAction, 'power_panel');
      }
    });
  }

  // ==================== 5. DISCRETE GPU & PCIE X16 SLOT ====================
  const gpuFanRotors: THREE.Object3D[] = [];
  const gpuGroup = new THREE.Group();
  root.add(gpuGroup);
  const gpuZoneAction: RigAction = { type: 'SET_ZOOM_ZONE', zone: 'gpu_pcie' };

  if (mb) {
    const pcieY = -0.14;
    const pcieSlot = new THREE.Group();
    gpuGroup.add(pcieSlot);

    // Reinforced PCIe x16 Slot on motherboard
    addBox(pcieSlot, 1.54, 0.13, 0.14, matPlasticBlack, -0.96, pcieY, -0.6);
    addBox(pcieSlot, 1.56, 0.02, 0.15, matBrushedAlum, -0.96, pcieY + 0.065, -0.6);
    addBox(pcieSlot, 1.56, 0.02, 0.15, matBrushedAlum, -0.96, pcieY - 0.065, -0.6);
    // Physical notch divider in PCIe slot
    addBox(pcieSlot, 0.05, 0.14, 0.15, matCaseTrim, -1.42, pcieY, -0.59);

    // Right hinged white PCIe retention latch (animated smoothly between closed & open!)
    const pcieLatchPivot = new THREE.Group();
    pcieLatchPivot.position.set(-0.16, pcieY, -0.59);
    addBox(pcieLatchPivot, 0.15, 0.17, 0.18, matLatchIvory, 0.06, 0, 0.06);
    pcieSlot.add(pcieLatchPivot);

    if (gpu) {
      const gpuEntranceWrap = new THREE.Group();
      gpuGroup.add(gpuEntranceWrap);
      applyEntranceSlide('gpu', gpuEntranceWrap, 0);

      const gpuPivot = new THREE.Group();
      gpuPivot.name = 'gpu-pivot';
      gpuPivot.position.set(-2.08, pcieY, -0.55);
      gpuEntranceWrap.add(gpuPivot);

      // Prominent segmented gleaming gold PCIe x16 edge connector centered squarely at local y=0 inside the PCIe x16 slot!
      const pcieGoldTex = trackTex(createGoldFingersTexture(false, 0.26));
      const matPcieGoldFace = trackMat(
        new THREE.MeshStandardMaterial({
          map: pcieGoldTex,
          emissive: 0x3b2704,
          emissiveIntensity: 0.34,
          roughness: 0.25,
          metalness: 0.74,
        }),
      );
      const pcieEdgeShort = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.27, 0.11, 0.24)),
        [
          matGold,
          matGold,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
        ],
      );
      pcieEdgeShort.name = 'gpu-pcie-edge-short';
      pcieEdgeShort.position.set(0.495, 0.0, -0.02);
      gpuPivot.add(pcieEdgeShort);

      const pcieEdgeLong = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(1.16, 0.11, 0.24)),
        [
          matGold,
          matGold,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
        ],
      );
      pcieEdgeLong.name = 'gpu-pcie-edge-long';
      pcieEdgeLong.position.set(1.29, 0.0, -0.02);
      gpuPivot.add(pcieEdgeLong);

      // Horizontal GPU PCB slab running straight & level into the dead center of the PCIe x16 slot (local y = 0)
      addBox(gpuPivot, 2.24, 0.04, 0.9, matPlasticBlack, 1.14, 0.0, 0.53);

      // Silver steel rear PCIe I/O expansion bracket + retaining thumbscrew
      addBox(gpuPivot, 0.05, 0.42, 0.92, matBrushedAlum, 0.0, -0.11, 0.46);
      const gpuScrew = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 12)),
        matChrome,
      );
      gpuScrew.rotation.z = Math.PI / 2;
      gpuScrew.position.set(-0.04, 0.05, 0.84);
      gpuPivot.add(gpuScrew);

      // Dark anodized top backplate directly above GPU PCB with subtle airflow vent strips
      addBox(gpuPivot, 2.26, 0.045, 0.94, matDarkHeatsink, 1.15, 0.045, 0.54);
      for (let gv = 0; gv < 4; gv += 1) {
        addBox(gpuPivot, 0.14, 0.05, 0.44, matPlasticBlack, 1.56 + gv * 0.16, 0.05, 0.54);
      }
      // Main graphite cooler shroud hanging cleanly below the GPU PCB (local y ∈ [-0.30, 0.0])
      const gpuLabelTex = trackTex(
        createGpuLabelTexture(
          shortGpuName(gpu.name),
          `${gpu.vramGb}GB ${gpu.vramType} · ${gpu.pcieInterface}`,
          gpuNeedsPower,
        ),
      );
      const gpuSideMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: gpuLabelTex,
          roughness: 0.7,
          metalness: 0.12,
        }),
      );
      const gpuShroud = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(2.26, 0.3, 0.92)),
        [
          matCaseOuter,
          matCaseOuter,
          matDarkHeatsink,
          matPlasticBlack,
          gpuSideMat,
          matCaseOuter,
        ],
      );
      gpuShroud.position.set(1.15, -0.15, 0.54);
      gpuPivot.add(gpuShroud);

      // Dual Axial Fans mounted on lower intake shroud (-Y face)
      for (const fx of [0.68, 1.56]) {
        const ring = new THREE.Mesh(
          trackGeom(new THREE.TorusGeometry(0.34, 0.03, 8, 24)),
          matCaseTrim,
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(fx, -0.31, 0.54);
        gpuPivot.add(ring);

        const gRotor = new THREE.Group();
        gRotor.position.set(fx, -0.31, 0.54);
        const gHub = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 14)),
          matCaseTrim,
        );
        gRotor.add(gHub);
        for (let b = 0; b < 7; b += 1) {
          const angle = (b / 7) * Math.PI * 2;
          const bWrap = new THREE.Group();
          bWrap.rotation.y = angle;
          const blade = new THREE.Mesh(
            trackGeom(new THREE.BoxGeometry(0.07, 0.02, 0.22)),
            matFanBlade,
          );
          blade.position.set(0.02, 0, 0.18);
          blade.rotation.z = 0.32;
          bWrap.add(blade);
          gRotor.add(bWrap);
        }
        gpuPivot.add(gRotor);
        gpuFanRotors.push(gRotor);
      }

      // External PCIe 6+2 / 8-pin Power Receptacle & Animated Cable (ONLY visible in gpu_pcie close-up!)
      let gpuPowerReceptacleGroup: THREE.Group | null = null;
      let pcieCableGroup: THREE.Group | null = null;
      let syncGpuPowerTransform: (() => void) | null = null;
      let gpuPwrTween: ReturnType<typeof registerTween> | null = null;
      const gpuPowerAction: RigAction = { type: 'TOGGLE_GPU_POWER' };
      const recX = 1.92;
      const recY = -0.04;
      const recZ = 1.01;
      const identityQuat = new THREE.Quaternion();

      if (gpuNeedsPower) {
        gpuPowerReceptacleGroup = registerZoneDetail('gpu_pcie', new THREE.Group()) as THREE.Group;
        gpuPivot.add(gpuPowerReceptacleGroup);

        addBox(gpuPowerReceptacleGroup, 0.34, 0.18, 0.1, matPlasticBlack, recX, recY, recZ);
        for (let c = 0; c < 4; c += 1) {
          for (let r = 0; r < 2; r += 1) {
            const p = new THREE.Mesh(
              trackGeom(new THREE.BoxGeometry(0.03, 0.03, 0.08)),
              matGold,
            );
            p.position.set(
              recX - 0.1 + c * 0.066,
              recY - 0.032 + r * 0.064,
              recZ + 0.025,
            );
            gpuPowerReceptacleGroup.add(p);
          }
        }
        addBox(
          gpuPowerReceptacleGroup,
          0.48,
          0.3,
          0.24,
          matHitProxy,
          recX,
          recY,
          recZ + 0.04,
        );

        pcieCableGroup = registerZoneDetail('gpu_pcie', new THREE.Group()) as THREE.Group;
        gpuGroup.add(pcieCableGroup);

        const gpuPlugPivot = new THREE.Group();
        pcieCableGroup.add(gpuPlugPivot);
        addBox(gpuPlugPivot, 0.32, 0.16, 0.18, matPlugDark, 0, 0, 0);
        addBox(gpuPlugPivot, 0.46, 0.28, 0.3, matHitProxy, 0, 0, 0);

        const gpuPwrWireSpecs = [
          { dx: -0.09, mat: matWireYellow },
          { dx: -0.03, mat: matWireBlack },
          { dx: 0.03, mat: matWireYellow },
          { dx: 0.09, mat: matWireBlack },
        ];
        const gpuPwrWireMeshes = gpuPwrWireSpecs.map((w) => {
          const m = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), w.mat));
          pcieCableGroup!.add(m);
          return m;
        });

        let latestGpuPwrProgress = 1;
        syncGpuPowerTransform = () => {
          gpuPivot.updateMatrix();
          const recLocal = new THREE.Vector3(recX, recY, recZ).applyMatrix4(gpuPivot.matrix);
          const recOutDir = new THREE.Vector3(0, 0, 1)
            .applyQuaternion(gpuPivot.quaternion)
            .normalize();
          const connPos = recLocal.clone().addScaledVector(recOutDir, 0.09);
          const discPos = recLocal
            .clone()
            .addScaledVector(recOutDir, 0.42)
            .add(new THREE.Vector3(0.32, -0.1, 0));

          gpuPlugPivot.position.lerpVectors(discPos, connPos, latestGpuPwrProgress);
          gpuPlugPivot.quaternion.slerpQuaternions(
            identityQuat,
            gpuPivot.quaternion,
            latestGpuPwrProgress,
          );

          const pw = gpuPlugPivot.position;
          gpuPwrWireSpecs.forEach((w, wi) => {
            const mesh = gpuPwrWireMeshes[wi];
            const prev = mesh.geometry;
            mesh.geometry = new THREE.TubeGeometry(
              new THREE.CatmullRomCurve3([
                new THREE.Vector3(pw.x + w.dx, pw.y, pw.z + 0.08),
                new THREE.Vector3(pw.x + 0.16 + w.dx, pw.y - 0.38, pw.z + 0.24),
                new THREE.Vector3(0.42 + w.dx * 0.7, -1.22, 0.35),
              ]),
              12,
              0.017,
              6,
              false,
            );
            prev.dispose();
          });
        };

        gpuPwrTween = registerTween(1, 0.26, (p) => {
          latestGpuPwrProgress = p;
          syncGpuPowerTransform?.();
        });
      }

      const gpuSeatTween = registerTween(1, 0.3, (p) => {
        pcieLatchPivot.rotation.y = THREE.MathUtils.lerp(0.98, 0, p);
        gpuPivot.position.set(
          -2.08,
          THREE.MathUtils.lerp(pcieY + 0.12, pcieY, p),
          THREE.MathUtils.lerp(-0.26, -0.55, p),
        );
        gpuPivot.rotation.set(
          THREE.MathUtils.lerp(-0.12, 0, p),
          THREE.MathUtils.lerp(-0.13, 0, p),
          THREE.MathUtils.lerp(0.06, 0, p),
        );
        syncGpuPowerTransform?.();
      });

      subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
        const targetSeated = z === 'gpu_pcie' ? (nextState.gpuSeated ? 1 : 0) : 1;
        gpuSeatTween.setTarget(targetSeated, animate && z === 'gpu_pcie');
        gpuPwrTween?.setTarget(nextState.cables.gpuPowerConnected ? 1 : 0, animate && z === 'gpu_pcie');

        if (z === 'gpu_pcie') {
          const seatAction: RigAction = { type: 'TOGGLE_GPU_SEATED' };
          const seatTooltip = nextState.gpuSeated
            ? 'Видеокарта в слоте PCIe x16 (защёлкнута) — нажмите, чтобы приподнять из слота'
            : 'Видеокарта в слоте PCIe x16 (не дожата) — нажмите, чтобы плотно защёлкнуть';
          const gpuPowerTooltip = nextState.cables.gpuPowerConnected
            ? 'PCIe 6+2 pin (подключён) — нажмите, чтобы отключить доп. питание GPU'
            : 'PCIe 6+2 pin (отключён) — нажмите, чтобы подключить доп. питание GPU';

          tagInteractive(gpuPivot, 'svg-gpu-seat', seatAction, undefined, seatTooltip);
          tagInteractive(pcieLatchPivot, 'svg-gpu-seat', seatAction, undefined, seatTooltip);

          if (gpuPowerReceptacleGroup && pcieCableGroup) {
            tagInteractive(
              gpuPowerReceptacleGroup,
              'svg-gpu-power-plug',
              gpuPowerAction,
              undefined,
              gpuPowerTooltip,
            );
            tagInteractive(
              pcieCableGroup,
              'svg-gpu-power-plug',
              gpuPowerAction,
              undefined,
              gpuPowerTooltip,
            );
            nextInteractive.push(pcieCableGroup, gpuPowerReceptacleGroup);

            // Compute settled target plug anchor position cleanly for pin placement
            const targetPivotPos = new THREE.Vector3(
              -2.08,
              nextState.gpuSeated ? pcieY : pcieY + 0.12,
              nextState.gpuSeated ? -0.55 : -0.26,
            );
            const targetPivotQuat = new THREE.Quaternion().setFromEuler(
              new THREE.Euler(
                nextState.gpuSeated ? 0 : -0.12,
                nextState.gpuSeated ? 0 : -0.13,
                nextState.gpuSeated ? 0 : 0.06,
              ),
            );
            const settledRec = new THREE.Vector3(recX, recY, recZ)
              .applyQuaternion(targetPivotQuat)
              .add(targetPivotPos);
            const settledOut = new THREE.Vector3(0, 0, 1)
              .applyQuaternion(targetPivotQuat)
              .normalize();
            const settledPlugWorld = nextState.cables.gpuPowerConnected
              ? settledRec.clone().addScaledVector(settledOut, 0.09)
              : settledRec
                  .clone()
                  .addScaledVector(settledOut, 0.42)
                  .add(new THREE.Vector3(0.32, -0.1, 0));

            nextHotspots.push({
              id: 'gpu-power-plug',
              testId: 'svg-gpu-power-plug',
              label: GPU_PORT_LABELS.pcie6Plus2.label,
              sublabel: GPU_PORT_LABELS.pcie6Plus2.sublabel,
              ariaLabel: 'Кабель дополнительного питания видеокарты PCIe 6+2 pin — нажмите для подключения или снятия',
              tooltipRu: gpuPowerTooltip,
              worldPos: new THREE.Vector3(
                settledPlugWorld.x + 0.54,
                settledPlugWorld.y - 0.24,
                settledPlugWorld.z + 0.1,
              ),
              anchorWorldPos: settledPlugWorld,
              action: gpuPowerAction,
              kind: 'connector',
              stateAttr: {
                name: 'data-connected',
                value: String(nextState.cables.gpuPowerConnected),
              },
            });
          }

          nextInteractive.push(gpuPivot, pcieLatchPivot);
          nextHotspots.push({
            id: 'gpu-seat',
            testId: 'svg-gpu-seat',
            label: GPU_PORT_LABELS.pcieX16Seat.label,
            ariaLabel: 'Видеокарта и фиксатор слота PCIe x16 — нажмите для проверки посадки',
            tooltipRu: seatTooltip,
            worldPos: new THREE.Vector3(-1.18, pcieY - 0.54, 0.24),
            anchorWorldPos: new THREE.Vector3(-0.22, pcieY, -0.45),
            action: seatAction,
            kind: 'connector',
            stateAttr: {
              name: 'data-seated',
              value: String(nextState.gpuSeated),
            },
          });
        }
      });
    }

    overviewInteractiveMeshes.push(gpuGroup);
    subsystemUpdaters.push((_nextState, z) => {
      if (z === 'overview') {
        tagInteractive(gpuGroup, 'case-node-gpu-pcie', gpuZoneAction, 'gpu_pcie');
      }
    });
  }

  // ==================== 6. STORAGE DRIVES (M.2 NVMe & SATA 2.5" SSD / 3.5" HDD) ====================
  const storageGroup = new THREE.Group();
  root.add(storageGroup);
  const storageZoneAction: RigAction = {
    type: 'SET_ZOOM_ZONE',
    zone: 'storage',
  };

  // 4-bay drive cage shelf brackets (0 = top 0.96, 1 = 0.40, 2 = 2nd from bottom -0.16, 3 = bottom -0.72)
  for (let bay = 0; bay < STORAGE_BAY_Y_COORDS.length; bay += 1) {
    const by = STORAGE_BAY_Y_COORDS[bay];
    addBox(
      storageGroup,
      0.94,
      0.036,
      1.12,
      matCaseTrim,
      1.64,
      by - 0.138,
      -0.06,
    );
  }

  // Full drive-bay overview click hitbox (hidden automatically outside overview!)
  const storageHitBox = addBox(
    overviewHitGroup,
    1.04,
    2.76,
    1.16,
    matHitProxy,
    1.64,
    0.16,
    -0.06,
  );
  tagInteractive(storageHitBox, 'case-node-storage', storageZoneAction, 'storage');
  overviewInteractiveMeshes.push(storageGroup, storageHitBox);
  subsystemUpdaters.push((_nextState, z) => {
    if (z === 'overview') {
      tagInteractive(storageGroup, 'case-node-storage', storageZoneAction, 'storage');
    }
  });

  // Precompute deterministic shelf bays for all SATA drives (SSD -> top shelf 0, HDD -> 2nd shelf from bottom 2!)
  const sataDriveSpecs: Array<{ interface: StorageInterface }> = [];
  for (const drive of state.drives) {
    const spec = getStorageById(drive.storageId);
    if (spec?.interface !== 'M2_NVME') {
      sataDriveSpecs.push({ interface: spec?.interface ?? 'SATA_25_SSD' });
    }
  }
  const sataBayIndices = assignSataDriveBayIndices(sataDriveSpecs);

  let m2RenderIdx = 0;
  let sataRenderIdx = 0;

  for (const drive of state.drives) {
    const spec = getStorageById(drive.storageId);
    const isM2 = spec?.interface === 'M2_NVME';
    const isHdd = spec?.interface === 'SATA_35_HDD';

    if (isM2 && mb) {
      // Primary M.2_1 mounted between CPU Cooler (y≈0.54) and GPU PCIe x16 (y=-0.14); secondary M.2_2 cleanly below GPU!
      const isPrimaryM2 = m2RenderIdx === 0;
      const m2X = isPrimaryM2 ? -0.98 : -0.02;
      const m2Y = isPrimaryM2 ? 0.24 : -0.52 - (m2RenderIdx - 1) * 0.24;
      m2RenderIdx += 1;

      const m2Group = new THREE.Group();
      m2Group.name = isPrimaryM2 ? 'm2-drive-primary' : `m2-drive-${m2RenderIdx}`;
      storageGroup.add(m2Group);
      applyEntranceSlide(`drive:${drive.instanceId}`, m2Group, 0);

      // Secondary M.2 socket housing & brass standoff (primary M.2_1 socket is permanently mounted on mbGroup!)
      if (!isPrimaryM2) {
        addBox(m2Group, 0.09, 0.21, 0.075, matPlasticBlack, m2X + 0.41, m2Y, -0.618);
        addBox(m2Group, 0.035, 0.155, 0.03, matGold, m2X + 0.365, m2Y, -0.605);
      }

      // Layer 1 (z = -0.592): Dark matte M.2 2280 PCB + gleaming gold M-Key contact fingers on right edge
      addBox(m2Group, 0.8, 0.19, 0.024, matPlugDark, m2X, m2Y, -0.592);
      addBox(m2Group, 0.055, 0.155, 0.026, matGold, m2X + 0.375, m2Y, -0.592);

      // Layer 2 (z = -0.574): Physical silver NVMe Controller IC + DRAM + dual dark NAND Flash ICs UNDERNEATH the sticker!
      // Controller peeks out cleanly on the right side near the socket; NAND packages peek slightly above & below sticker edges!
      const controllerChip = addBox(
        m2Group,
        0.13,
        0.158,
        0.018,
        matBrushedAlum,
        m2X + 0.255,
        m2Y,
        -0.574,
      );
      controllerChip.name = 'm2-controller-chip';
      addBox(m2Group, 0.075, 0.148, 0.018, matPlasticBlack, m2X + 0.125, m2Y, -0.574);
      addBox(m2Group, 0.18, 0.162, 0.018, matPlasticBlack, m2X - 0.05, m2Y, -0.574);
      addBox(m2Group, 0.18, 0.162, 0.018, matPlasticBlack, m2X - 0.245, m2Y, -0.574);

      // Layer 3 (z = -0.560, ON TOP OF ALL CHIPS!): Crisp 1:1 factory brand label sticker (100% unobstructed!)
      const m2StickerTex = trackTex(
        createM2StickerTexture(
          drive.slotLabel,
          spec?.name ?? drive.storageId,
          spec?.capacityGb ?? 0,
        ),
      );
      const m2StickerMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: m2StickerTex,
          roughness: 0.42,
          metalness: 0.08,
        }),
      );
      const stickerMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.58, 0.145, 0.008)),
        [
          matPlugDark,
          matPlugDark,
          matPlugDark,
          matPlugDark,
          m2StickerMat,
          matPlugDark,
        ],
      );
      stickerMesh.name = 'm2-brand-sticker';
      stickerMesh.position.set(m2X - 0.035, m2Y, -0.56);
      m2Group.add(stickerMesh);

      // Chrome Phillips retaining screw clamping left notch of M.2 2280 PCB onto standoff
      const screw = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.038, 0.038, 0.044, 14)),
        matChrome,
      );
      screw.rotation.x = Math.PI / 2;
      screw.position.set(m2X - 0.385, m2Y, -0.578);
      m2Group.add(screw);
      continue;
    }

    // 2.5" SATA SSD (slim anodized chassis) vs 3.5" SATA HDD (chunky die-cast desktop drive on bay 2 when mixed!)
    const bayIdx = sataBayIndices[sataRenderIdx] ?? (sataRenderIdx % STORAGE_BAY_Y_COORDS.length);
    const bayY = STORAGE_BAY_Y_COORDS[bayIdx] ?? (0.96 - sataRenderIdx * 0.56);
    const driveW = isHdd ? 0.94 : 0.78;
    const driveH = isHdd ? 0.27 : 0.165;
    const driveD = isHdd ? 1.02 : 0.84;
    const halfDriveW = driveW / 2;
    const driveCenterY = bayY - 0.12 + driveH / 2;
    const currentSataOrder = sataRenderIdx;
    sataRenderIdx += 1;

    const driveEntranceWrap = new THREE.Group();
    storageGroup.add(driveEntranceWrap);
    applyEntranceSlide(`drive:${drive.instanceId}`, driveEntranceWrap, 0);

    const driveUnit = new THREE.Group();
    driveUnit.position.set(1.62, driveCenterY, -0.05);
    // Slight angle toward open side so L-keyed 7-pin/15-pin connector edge faces cleanly toward viewer!
    driveUnit.rotation.y = -0.34;
    driveEntranceWrap.add(driveUnit);

    const sataSideTex = trackTex(createSataSideSilkscreenTexture());
    const sataSideMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: sataSideTex,
        roughness: 0.72,
        metalness: 0.08,
      }),
    );

    if (isHdd) {
      // Die-cast black aluminum lower chassis casting + stamped brushed-aluminum top cover!
      const hddTopTex = trackTex(
        createHddTopCoverTexture(
          drive.slotLabel,
          spec?.name ?? drive.storageId,
          spec?.capacityGb ?? 0,
        ),
      );
      const hddTopMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: hddTopTex,
          roughness: 0.56,
          metalness: 0.26,
        }),
      );
      // 1:1 aspect-matched 3.5" HDD front face (0.94 × 0.1836 = 5.12 -> 1312 × 256) with zero truncation!
      const hddFrontTex = trackTex(
        createLabelTexture(
          `[${drive.slotLabel}] ${spec?.name ?? drive.storageId}`,
          `3.5" HDD · 7200 RPM · ${spec?.capacityGb ?? 0} GB`,
          '#e2e8f0',
          '#0f172a',
          '#2563eb',
          1312,
          256,
        ),
      );
      const hddFrontMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: hddFrontTex,
          roughness: 0.66,
          metalness: 0.16,
        }),
      );

      // Lower die-cast black aluminum housing (bottom 68% of height)
      const lowerH = driveH * 0.68;
      const lowerMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(driveW, lowerH, driveD)),
        [
          matPlasticBlack,
          sataSideMat,
          matPlasticBlack,
          matPlasticBlack,
          hddFrontMat,
          matPlasticBlack,
        ],
      );
      lowerMesh.position.set(0, -driveH / 2 + lowerH / 2, 0);
      driveUnit.add(lowerMesh);

      // Stamped brushed-aluminum top lid cover (upper 32% of height)
      const lidH = driveH - lowerH;
      const lidMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(driveW - 0.03, lidH, driveD - 0.03)),
        [
          matBrushedAlum,
          matBrushedAlum,
          hddTopMat,
          matBrushedAlum,
          matBrushedAlum,
          matBrushedAlum,
        ],
      );
      lidMesh.position.set(0, driveH / 2 - lidH / 2, 0);
      driveUnit.add(lidMesh);

      // Physical 3D spindle motor boss + gleaming silver hub cap + actuator pivot + 4 corner Torx screws!
      const spindleBase = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.16, 0.18, 0.022, 24)),
        matDarkHeatsink,
      );
      spindleBase.position.set(0.06, driveH / 2 + 0.011, -0.06);
      driveUnit.add(spindleBase);

      const spindleCap = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 18)),
        matChrome,
      );
      spindleCap.position.set(0.06, driveH / 2 + 0.015, -0.06);
      driveUnit.add(spindleCap);

      const actuatorPivot = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.055, 0.06, 0.02, 16)),
        matCaseTrim,
      );
      actuatorPivot.position.set(-0.24, driveH / 2 + 0.01, 0.08);
      driveUnit.add(actuatorPivot);

      for (const sx of [-driveW * 0.41, driveW * 0.41]) {
        for (const sz of [-driveD * 0.41, driveD * 0.41]) {
          const torx = new THREE.Mesh(
            trackGeom(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 8)),
            matChrome,
          );
          torx.position.set(sx, driveH / 2 + 0.008, sz);
          driveUnit.add(torx);
        }
      }
    } else {
      // Sleek, slim anodized dark-gunmetal 2.5" SATA SSD with 1:1 front banner (1280×272) & dedicated square top cover (768×832)!
      const ssdFrontTex = trackTex(
        createLabelTexture(
          `[${drive.slotLabel}] ${spec?.name ?? drive.storageId}`,
          `2.5" SATA SSD · ${spec?.capacityGb ?? 0} GB`,
          '#27303c',
          '#f8fafc',
          '#d99626',
          1280,
          272,
        ),
      );
      const ssdFrontMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: ssdFrontTex,
          roughness: 0.68,
          metalness: 0.14,
        }),
      );
      const ssdTopTex = trackTex(
        createSsdTopCoverTexture(
          drive.slotLabel,
          spec?.name ?? drive.storageId,
          spec?.capacityGb ?? 0,
        ),
      );
      const ssdTopMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: ssdTopTex,
          roughness: 0.54,
          metalness: 0.24,
        }),
      );
      const bodyMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(driveW, driveH, driveD)),
        [
          matSsdChassis,
          sataSideMat,
          ssdTopMat,
          matSsdChassis,
          ssdFrontMat,
          matSsdChassis,
        ],
      );
      driveUnit.add(bodyMesh);
      // Slim chamfered silver edge highlight around 2.5" SSD body
      addBox(
        driveUnit,
        driveW + 0.012,
        0.016,
        driveD + 0.012,
        matBrushedAlum,
        0,
        driveH / 2 - 0.006,
        0,
      );
    }

    // Physical animated SATA Data (7-pin) & SATA Power (15-pin) Cables ONLY visible in storage close-up!
    const driveMatrix = new THREE.Matrix4().compose(
      driveUnit.position,
      driveUnit.quaternion,
      driveUnit.scale,
    );
    const invDriveMatrix = driveMatrix.clone().invert();
    const portEdgeX = -halfDriveW - 0.01;
    const bladeEdgeX = -halfDriveW - 0.03;
    const plugConnectedX = -halfDriveW - 0.07;
    const plugUnpluggedX = -halfDriveW - 0.42;
    const drivePinLabels = getStorageDrivePinLabels(drive.slotLabel);

    // 1) Upper/Front Narrow 7-pin L-Keyed SATA Data Port (z = +0.22)
    const dataGroup = registerZoneDetail('storage', new THREE.Group()) as THREE.Group;
    driveUnit.add(dataGroup);
    addBox(dataGroup, 0.07, 0.075, 0.19, matPlasticBlack, portEdgeX, 0, 0.22);
    addBox(dataGroup, 0.095, 0.032, 0.14, matGold, bladeEdgeX, 0, 0.22);
    addBox(dataGroup, 0.095, 0.055, 0.022, matGold, bladeEdgeX, 0.012, 0.29);
    addBox(dataGroup, 0.56, 0.22, 0.28, matHitProxy, (plugUnpluggedX + portEdgeX) / 2, 0, 0.22);

    const dataPlugGroup = new THREE.Group();
    dataGroup.add(dataPlugGroup);
    addBox(dataPlugGroup, 0.17, 0.09, 0.21, matPlugDark, 0, 0, 0.22);
    // Gleaming silver spring-steel locking clip on SATA Data plug
    addBox(dataPlugGroup, 0.08, 0.1, 0.09, matChrome, 0.02, 0.012, 0.22);

    const mbSataTargetLocal = new THREE.Vector3(
      0.91,
      -0.28 - (currentSataOrder % 4) * 0.12,
      -0.59,
    ).applyMatrix4(invDriveMatrix);
    const redCableMesh = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), matWireRed));
    dataGroup.add(redCableMesh);

    const sataDataTween = registerTween(1, 0.25, (p) => {
      const px = THREE.MathUtils.lerp(plugUnpluggedX, plugConnectedX, p);
      dataPlugGroup.position.x = px;
      const prev = redCableMesh.geometry;
      redCableMesh.geometry = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(px - 0.06, 0, 0.22),
          new THREE.Vector3(px - 0.34, -0.02, 0.12),
          new THREE.Vector3(
            (px - 0.34 + mbSataTargetLocal.x) * 0.5,
            (mbSataTargetLocal.y - 0.04) * 0.5,
            mbSataTargetLocal.z * 0.55,
          ),
          mbSataTargetLocal,
        ]),
        14,
        0.022,
        6,
        false,
      );
      prev.dispose();
    });

    // 2) Lower/Rear Wide 15-pin L-Keyed SATA Power Port (z = -0.14)
    const pwrGroup = registerZoneDetail('storage', new THREE.Group()) as THREE.Group;
    driveUnit.add(pwrGroup);
    addBox(pwrGroup, 0.07, 0.08, 0.35, matPlasticBlack, portEdgeX, 0, -0.14);
    addBox(pwrGroup, 0.095, 0.032, 0.29, matGold, bladeEdgeX, 0, -0.14);
    addBox(pwrGroup, 0.095, 0.055, 0.024, matGold, bladeEdgeX, 0.012, -0.28);
    addBox(pwrGroup, 0.56, 0.22, 0.44, matHitProxy, (plugUnpluggedX + portEdgeX) / 2, 0, -0.14);

    const pwrPlugGroup = new THREE.Group();
    pwrGroup.add(pwrPlugGroup);
    addBox(pwrPlugGroup, 0.17, 0.095, 0.37, matPlugDark, 0, 0, -0.14);

    const sataPwrWires = [
      matWireOrange,
      matWireBlack,
      matWireRed,
      matWireBlack,
      matWireYellow,
    ];
    const shroudExitLocal = new THREE.Vector3(1.06, -1.24, -0.34).applyMatrix4(invDriveMatrix);
    const sataPwrWireMeshes = sataPwrWires.map((wMat) => {
      const m = registerDynamicMesh(new THREE.Mesh(new THREE.BufferGeometry(), wMat));
      pwrGroup.add(m);
      return m;
    });

    const sataPwrTween = registerTween(1, 0.25, (p) => {
      const px = THREE.MathUtils.lerp(plugUnpluggedX, plugConnectedX, p);
      pwrPlugGroup.position.x = px;
      sataPwrWireMeshes.forEach((mesh, wi) => {
        const dz = -0.26 + wi * 0.06;
        const prev = mesh.geometry;
        mesh.geometry = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(px - 0.06, 0, dz),
            new THREE.Vector3(px - 0.28, -0.14, dz - 0.04),
            new THREE.Vector3(
              shroudExitLocal.x,
              shroudExitLocal.y,
              shroudExitLocal.z + (wi - 2) * 0.028,
            ),
          ]),
          10,
          0.014,
          5,
          false,
        );
        prev.dispose();
      });
    });

    const driveInstanceId = drive.instanceId;
    const driveSlotLabel = drive.slotLabel;
    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      const liveDrive = nextState.drives.find((d) => d.instanceId === driveInstanceId);
      const dataConn = liveDrive?.sataDataConnected ?? false;
      const pwrConn = liveDrive?.sataPowerConnected ?? false;
      sataDataTween.setTarget(dataConn ? 1 : 0, animate && z === 'storage');
      sataPwrTween.setTarget(pwrConn ? 1 : 0, animate && z === 'storage');

      if (z === 'storage' && liveDrive) {
        const dataAction: RigAction = {
          type: 'TOGGLE_SATA_DATA',
          instanceId: driveInstanceId,
        };
        const dataTooltip = dataConn
          ? `${driveSlotLabel} · 7-pin SATA Data (подключён) — нажмите, чтобы отключить шлейф`
          : `${driveSlotLabel} · 7-pin SATA Data (отключён) — нажмите, чтобы подключить шлейф`;
        tagInteractive(
          dataGroup,
          `svg-sata-data-${driveInstanceId}`,
          dataAction,
          undefined,
          dataTooltip,
        );
        nextInteractive.push(dataGroup);

        const dataPlugX = dataConn ? plugConnectedX : plugUnpluggedX;
        const dataAnchorWorld = new THREE.Vector3(dataPlugX, 0.01, 0.22).applyMatrix4(driveMatrix);
        nextHotspots.push({
          id: `sata-data-${driveInstanceId}`,
          testId: `svg-sata-data-${driveInstanceId}`,
          label: drivePinLabels.dataLabel,
          sublabel: drivePinLabels.dataSublabel,
          ariaLabel: drivePinLabels.dataAriaLabel,
          tooltipRu: dataTooltip,
          worldPos: new THREE.Vector3(0.56, driveCenterY + 0.16, 0.14),
          anchorWorldPos: dataAnchorWorld,
          action: dataAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(dataConn),
          },
        });

        const pwrAction: RigAction = {
          type: 'TOGGLE_SATA_POWER',
          instanceId: driveInstanceId,
        };
        const pwrTooltip = pwrConn
          ? `${driveSlotLabel} · 15-pin SATA Power (подключён) — нажмите, чтобы отключить питание`
          : `${driveSlotLabel} · 15-pin SATA Power (отключён) — нажмите, чтобы подключить питание`;
        tagInteractive(
          pwrGroup,
          `svg-sata-power-${driveInstanceId}`,
          pwrAction,
          undefined,
          pwrTooltip,
        );
        nextInteractive.push(pwrGroup);

        const pwrPlugX = pwrConn ? plugConnectedX : plugUnpluggedX;
        const pwrAnchorWorld = new THREE.Vector3(pwrPlugX, 0.0, -0.14).applyMatrix4(driveMatrix);
        nextHotspots.push({
          id: `sata-power-${driveInstanceId}`,
          testId: `svg-sata-power-${driveInstanceId}`,
          label: drivePinLabels.powerLabel,
          sublabel: drivePinLabels.powerSublabel,
          ariaLabel: drivePinLabels.powerAriaLabel,
          tooltipRu: pwrTooltip,
          worldPos: new THREE.Vector3(0.46, driveCenterY - 0.14, -0.06),
          anchorWorldPos: pwrAnchorWorld,
          action: pwrAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(pwrConn),
          },
        });
      }
    });
  }

  // ==================== 7. PSU SHROUD INTERIOR & REAL 3D REAR PANEL (-X) ====================
  const psuIoGroup = new THREE.Group();
  root.add(psuIoGroup);
  const psuZoneAction: RigAction = { type: 'SET_ZOOM_ZONE', zone: 'psu_io' };

  // PSU Box visible inside bottom shroud window on Overview (1:1 aspect ratio 1.62 × 0.86 = 1.884 -> 1024 × 544)
  if (psu) {
    const psuTex = trackTex(
      createLabelTexture(
        `${psu.wattage}W PSU`,
        psu.efficiencyRating,
        '#1b2028',
        '#f5f2eb',
        '#1f7a4c',
        1024,
        544,
      ),
    );
    const psuFrontMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: psuTex,
        roughness: 0.72,
        metalness: 0.1,
      }),
    );
    const psuBox = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(1.62, 0.86, 1.38)),
      [
        matCaseOuter,
        matCaseOuter,
        matCaseOuter,
        matCaseOuter,
        psuFrontMat,
        matCaseOuter,
      ],
    );
    psuBox.position.set(-1.34, -1.75, -0.02);
    psuIoGroup.add(psuBox);
    applyEntranceSlide('psu', psuBox, -0.02);

    overviewInteractiveMeshes.push(psuBox);
    subsystemUpdaters.push((_nextState, z) => {
      if (z === 'overview') {
        tagInteractive(psuBox, 'case-node-psu-io', psuZoneAction, 'psu_io');
      }
    });
  } else {
    // Empty PSU bay silhouette clickable on Overview (hidden outside overview!)
    const emptyPsu = addBox(
      overviewHitGroup,
      1.5,
      0.76,
      1.2,
      matCaseInner,
      -1.34,
      -1.75,
      -0.02,
    );
    tagInteractive(emptyPsu, 'case-node-psu-io', psuZoneAction, 'psu_io');
    overviewInteractiveMeshes.push(emptyPsu);
  }

  // REAL 3D REAR PANEL ON -X EXTERIOR WALL (x = -2.31), revealed when camera orbits to psu_io!
  const rearWall = new THREE.Group();
  rearWall.position.set(-2.31, 0, 0);
  psuIoGroup.add(rearWall);

  // Dedicated zone-detail root container for psu_io (keeps child tween visibility isolated from zone toggling!)
  const psuIoDetailRoot = registerZoneDetail('psu_io', new THREE.Group()) as THREE.Group;
  root.add(psuIoDetailRoot);

  // 7a. Motherboard Rear I/O Shield (top-left of rear face: y ∈ [+0.58, +1.88], z ∈ [-0.68, -0.02])
  const rearIoShieldTex = trackTex(
    createRearIoShieldTexture(moboPortShortLabels),
  );
  const rearIoShieldExtMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rearIoShieldTex,
      roughness: 0.7,
      metalness: 0.16,
    }),
  );
  const rearIoShieldMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.04, 1.3, 0.66)),
    [
      matBrushedAlum,
      rearIoShieldExtMat,
      matBrushedAlum,
      matBrushedAlum,
      matBrushedAlum,
      matBrushedAlum,
    ],
  );
  rearIoShieldMesh.position.set(0, 1.23, -0.35);
  rearWall.add(rearIoShieldMesh);

  // Rear 120mm exhaust fan grille decorative cutout (right side of rear upper panel)
  addBox(rearWall, 0.03, 1.18, 0.78, matPlasticBlack, 0, 1.23, 0.44);
  for (let gx = -3; gx <= 3; gx += 1) {
    addBox(rearWall, 0.04, 1.14, 0.03, matCaseOuter, -0.01, 1.23, 0.44 + gx * 0.11);
  }

  // Shared high-DPI realistic Rear I/O & GPU port face materials (HDMI & DisplayPort ONLY)
  const rearHdmiTex = trackTex(createRearVideoFaceTexture('HDMI'));
  const rearHdmiMat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearHdmiTex, roughness: 0.42 }),
  );
  const rearDpTex = trackTex(createRearVideoFaceTexture('DisplayPort'));
  const rearDpMat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearDpTex, roughness: 0.42 }),
  );
  const rearUsb2Tex = trackTex(createRearUsbFaceTexture(false));
  const rearUsb2Mat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearUsb2Tex, roughness: 0.36 }),
  );
  const rearUsb3Tex = trackTex(createRearUsbFaceTexture(true));
  const rearUsb3Mat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearUsb3Tex, roughness: 0.36 }),
  );

  const buildRealisticRearVideoSocket = (
    parent: THREE.Object3D,
    port: MonitorInput,
    x: number,
    y: number,
    z: number,
    h = 0.145,
    w = 0.24,
  ) => {
    const faceMat = port === 'HDMI' ? rearHdmiMat : rearDpMat;
    const socket = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.08, h, w)),
      [matChrome, faceMat, matChrome, matChrome, matChrome, matChrome],
    );
    socket.position.set(x, y, z);
    parent.add(socket);
  };

  // Helper: subtle grounded contact shadow under loose cables resting on workbench desk (y = -2.42)
  const addDeskShadow = (
    parent: THREE.Object3D,
    x: number,
    z: number,
    sx: number,
    sz: number,
  ) => {
    const s = new THREE.Mesh(
      trackGeom(new THREE.PlaneGeometry(sx, sz)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      ),
    );
    s.rotation.x = -Math.PI / 2;
    s.position.set(x, -2.413, z);
    parent.add(s);
  };

  // Motherboard onboard digital video output ports on Rear I/O shield (HDMI & DisplayPort)
  const moboPorts = mb?.onboardVideoOutputs ?? [];
  moboPorts.slice(0, 2).forEach((port, idx) => {
    const py = 1.56 - idx * 0.42;
    const pz = -0.49;
    const shortName = formatVideoPortLabel(port, true);

    const pGroup = new THREE.Group();
    rearWall.add(pGroup);
    buildRealisticRearVideoSocket(pGroup, port, -0.03, py, pz, 0.145, 0.235);
    registerZoneDetail(
      'psu_io',
      addBox(pGroup, 0.22, 0.3, 0.32, matHitProxy, -0.05, py + 0.02, pz),
    );

    subsystemUpdaters.push((nextState, z, _animate, _nextHotspots, nextInteractive) => {
      if (z !== 'psu_io') return;
      const isPlugged =
        nextState.cables.monitorCable.target === 'mobo' &&
        nextState.cables.monitorCable.port === port;
      const pAction: RigAction = isPlugged
        ? { type: 'SET_MONITOR_CABLE', target: 'none', port: null }
        : {
            type: 'SET_MONITOR_CABLE',
            target: 'mobo',
            port,
          };
      const pTooltip = isPlugged
        ? `Материнская плата · ${shortName} (видеокабель подключён) — нажмите, чтобы отключить`
        : `Материнская плата · ${shortName} — нажмите, чтобы подключить видеокабель`;
      tagInteractive(pGroup, `rear-mobo-port-${port}`, pAction, undefined, pTooltip);
      nextInteractive.push(pGroup);
    });
  });

  // 3 Clickable Animated USB-A Ports on Rear I/O shield (Keyboard USB 2.0, Mouse USB 2.0, Bootable USB 3.0)
  const usbSpecs: Array<{
    id: string;
    testId: string;
    label: string;
    sublabel: string;
    ariaLabel: string;
    tooltipConnected: string;
    tooltipDisconnected: string;
    looseTooltip: string;
    y: number;
    pinY: number;
    getConnected: (s: RigState) => boolean;
    isFlashDrive?: boolean;
    looseKind: 'kbd' | 'mouse' | 'flash';
    action: RigAction;
  }> = [
    {
      id: 'usb-kbd',
      testId: 'svg-usb-keyboard',
      label: REAR_IO_PORT_LABELS.usbKeyboard.label,
      sublabel: 'USB 2.0',
      ariaLabel: 'Порт USB 2.0 Клавиатура — нажмите для подключения или отключения',
      tooltipConnected: 'USB 2.0 Клавиатура (подключена) — нажмите, чтобы отключить',
      tooltipDisconnected: 'USB 2.0 Клавиатура (отключена) — нажмите, чтобы подключить клавиатуру',
      looseTooltip: 'Кабель USB-клавиатуры (отключён, лежит рядом на столе) — нажмите, чтобы подключить',
      y: 1.65,
      pinY: 1.68,
      getConnected: (s) => s.cables.usbKeyboardConnected,
      looseKind: 'kbd',
      action: { type: 'TOGGLE_USB_KEYBOARD' },
    },
    {
      id: 'usb-mouse',
      testId: 'svg-usb-mouse',
      label: REAR_IO_PORT_LABELS.usbMouse.label,
      sublabel: 'USB 2.0',
      ariaLabel: 'Порт USB 2.0 Мышь — нажмите для подключения или отключения',
      tooltipConnected: 'USB 2.0 Мышь (подключена) — нажмите, чтобы отключить',
      tooltipDisconnected: 'USB 2.0 Мышь (отключена) — нажмите, чтобы подключить мышь',
      looseTooltip: 'Кабель USB-мыши (отключён, лежит рядом на столе) — нажмите, чтобы подключить',
      y: 1.32,
      pinY: 1.08,
      getConnected: (s) => s.cables.usbMouseConnected,
      looseKind: 'mouse',
      action: { type: 'TOGGLE_USB_MOUSE' },
    },
    {
      id: 'usb-boot',
      testId: 'svg-bootable-usb',
      label: REAR_IO_PORT_LABELS.usbFlash.label,
      sublabel: 'USB 3.0',
      ariaLabel: 'Порт USB 3.0 Загрузочная флешка — нажмите для подключения или извлечения',
      tooltipConnected: 'USB 3.0 Загрузочная флешка (вставлена) — нажмите, чтобы извлечь',
      tooltipDisconnected: 'USB 3.0 Загрузочная флешка (не вставлена) — нажмите, чтобы вставить флешку',
      looseTooltip: 'Загрузочная USB-флешка (лежит рядом на столе) — нажмите, чтобы вставить в USB 3.0',
      y: 0.99,
      pinY: 0.48,
      getConnected: (s) => s.cables.bootableUsbConnected,
      isFlashDrive: true,
      looseKind: 'flash',
      action: { type: 'TOGGLE_BOOTABLE_USB' },
    },
  ];

  for (const u of usbSpecs) {
    const uGroup = new THREE.Group();
    rearWall.add(uGroup);
    const uz = -0.16;

    // Realistic metallic USB-A sleeve with black (USB 2.0) or cobalt-blue (USB 3.0) face texture
    const usbFaceMat = u.isFlashDrive ? rearUsb3Mat : rearUsb2Mat;
    const usbMesh = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.07, 0.12, 0.19)),
      [matChrome, usbFaceMat, matChrome, matChrome, matChrome, matChrome],
    );
    usbMesh.position.set(-0.025, u.y, uz);
    uGroup.add(usbMesh);

    const uDetailGroup = registerZoneDetail('psu_io', new THREE.Group()) as THREE.Group;
    uGroup.add(uDetailGroup);
    addBox(uDetailGroup, 0.44, 0.22, 0.27, matHitProxy, -0.18, u.y, uz);

    // Animated plugged USB connector / flash drive sliding smoothly along -X into socket!
    const pluggedUsbWrap = new THREE.Group();
    uDetailGroup.add(pluggedUsbWrap);
    if (u.isFlashDrive) {
      addBox(pluggedUsbWrap, 0.12, 0.1, 0.15, matChrome, -0.1, u.y, uz);
      addBox(pluggedUsbWrap, 0.36, 0.13, 0.19, matUsbBlue, -0.33, u.y, uz);
      addBox(pluggedUsbWrap, 0.045, 0.05, 0.07, matCyanLed, -0.51, u.y, uz);
    } else {
      addBox(pluggedUsbWrap, 0.2, 0.115, 0.165, matPlugDark, -0.12, u.y, uz);
      addBox(pluggedUsbWrap, 0.08, 0.075, 0.1, matCaseTrim, -0.24, u.y, uz);
      const cord = createTube(
        [
          new THREE.Vector3(-0.26, u.y, uz),
          new THREE.Vector3(-0.48, u.y - 0.14, uz + 0.08),
          new THREE.Vector3(-0.74, u.y - 0.45, uz + 0.18),
        ],
        0.018,
        matWireBlack,
        trackGeom,
      );
      pluggedUsbWrap.add(cord);
    }

    // Animated loose desk resting cable / flash drive (child of psuIoDetailRoot so hidden outside psu_io!)
    const looseUsbGroup = new THREE.Group();
    psuIoDetailRoot.add(looseUsbGroup);
    if (u.looseKind === 'flash') {
      const flashBody = new THREE.Group();
      flashBody.position.set(-2.34, -2.36, 1.48);
      flashBody.rotation.y = -0.5;
      looseUsbGroup.add(flashBody);

      const flashTex = trackTex(createCableBadgeTexture('USB 3.0', '#38bdf8', '#1d4ed8'));
      const flashLabelMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: flashTex,
          roughness: 0.34,
          metalness: 0.22,
        }),
      );
      const stickMain = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.38, 0.1, 0.19)),
        [matUsbBlue, matUsbBlue, flashLabelMat, matUsbBlue, matUsbBlue, flashLabelMat],
      );
      flashBody.add(stickMain);
      addBox(flashBody, 0.15, 0.068, 0.135, matChrome, -0.255, 0, 0);
      addBox(flashBody, 0.045, 0.072, 0.036, matPlasticBlack, -0.27, 0, -0.028);
      addBox(flashBody, 0.045, 0.072, 0.036, matPlasticBlack, -0.27, 0, 0.028);
      addBox(flashBody, 0.055, 0.088, 0.15, matCyanLed, 0.21, 0, 0);
      const ring = new THREE.Mesh(
        trackGeom(new THREE.TorusGeometry(0.045, 0.01, 8, 16)),
        matChrome,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0.27, 0, 0);
      flashBody.add(ring);
      addDeskShadow(looseUsbGroup, -2.34, 1.48, 0.68, 0.38);
      addBox(looseUsbGroup, 0.7, 0.28, 0.42, matHitProxy, -2.34, -2.3, 1.48);
    } else if (u.looseKind === 'kbd') {
      const kbdPlug = new THREE.Group();
      kbdPlug.position.set(-2.5, -2.355, 1.74);
      kbdPlug.rotation.y = -0.52;
      looseUsbGroup.add(kbdPlug);

      const kbdTex = trackTex(createCableBadgeTexture('KBD', '#38bdf8'));
      const kbdMat = trackMat(
        new THREE.MeshStandardMaterial({ map: kbdTex, roughness: 0.45 }),
      );
      const kbdHousing = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.24, 0.105, 0.175)),
        [matPlugDark, matPlugDark, kbdMat, matPlugDark, matPlugDark, kbdMat],
      );
      kbdPlug.add(kbdHousing);
      addBox(kbdPlug, 0.14, 0.068, 0.13, matChrome, -0.185, 0, 0);
      addBox(kbdPlug, 0.11, 0.072, 0.095, matCaseTrim, 0.17, 0, 0);
      const kbdCord = createTube(
        [
          new THREE.Vector3(-2.31, -2.365, 1.85),
          new THREE.Vector3(-2.02, -2.39, 2.12),
          new THREE.Vector3(-1.66, -2.39, 2.26),
          new THREE.Vector3(-1.2, -2.39, 2.12),
        ],
        0.022,
        matWireBlack,
        trackGeom,
      );
      looseUsbGroup.add(kbdCord);
      addDeskShadow(looseUsbGroup, -2.5, 1.74, 0.62, 0.42);
      addBox(looseUsbGroup, 0.66, 0.3, 0.56, matHitProxy, -2.48, -2.3, 1.78);
    } else {
      const mousePlug = new THREE.Group();
      mousePlug.position.set(-2.22, -2.355, 2.08);
      mousePlug.rotation.y = -0.56;
      looseUsbGroup.add(mousePlug);

      const mouseTex = trackTex(createCableBadgeTexture('MOUSE', '#f59e0b'));
      const mouseMat = trackMat(
        new THREE.MeshStandardMaterial({ map: mouseTex, roughness: 0.45 }),
      );
      const mouseHousing = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.24, 0.105, 0.175)),
        [matPlugDark, matPlugDark, mouseMat, matPlugDark, matPlugDark, mouseMat],
      );
      mousePlug.add(mouseHousing);
      addBox(mousePlug, 0.14, 0.068, 0.13, matChrome, -0.185, 0, 0);
      addBox(mousePlug, 0.11, 0.072, 0.095, matCaseTrim, 0.17, 0, 0);
      const mouseCord = createTube(
        [
          new THREE.Vector3(-2.03, -2.365, 2.2),
          new THREE.Vector3(-1.74, -2.395, 2.46),
          new THREE.Vector3(-1.38, -2.395, 2.58),
          new THREE.Vector3(-0.98, -2.395, 2.42),
        ],
        0.018,
        matCaseOuter,
        trackGeom,
      );
      looseUsbGroup.add(mouseCord);
      addDeskShadow(looseUsbGroup, -2.22, 2.08, 0.62, 0.42);
      addBox(looseUsbGroup, 0.66, 0.3, 0.56, matHitProxy, -2.2, -2.3, 2.12);
    }
    tagInteractive(looseUsbGroup, u.testId, u.action, undefined, u.looseTooltip);

    const usbTween = registerTween(1, 0.26, (p) => {
      pluggedUsbWrap.visible = p > 0.02;
      pluggedUsbWrap.position.x = THREE.MathUtils.lerp(-0.44, 0, p);
      looseUsbGroup.visible = 1 - p > 0.02;
      looseUsbGroup.position.y = p * 0.22;
    });

    subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
      const isConn = u.getConnected(nextState);
      usbTween.setTarget(isConn ? 1 : 0, animate && z === 'psu_io');

      if (z === 'psu_io') {
        const uTooltip = isConn ? u.tooltipConnected : u.tooltipDisconnected;
        tagInteractive(uGroup, u.testId, u.action, undefined, uTooltip);
        nextInteractive.push(uGroup);
        if (!isConn) {
          nextInteractive.push(looseUsbGroup);
        }

        nextHotspots.push({
          id: u.id,
          testId: u.testId,
          label: u.label,
          sublabel: u.sublabel,
          ariaLabel: u.ariaLabel,
          tooltipRu: uTooltip,
          worldPos: new THREE.Vector3(-2.35, u.pinY, 2.02),
          anchorWorldPos: new THREE.Vector3(-2.36, u.y, uz),
          action: u.action,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(isConn),
          },
        });
      }
    });
  }

  // Interactive Animated Ethernet RJ-45 Port + Plugged Blue-Slate Cat6 Cable (spoiler-free neutral on overview!)
  const matCat6Blue = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b6ea5,
      roughness: 0.46,
      metalness: 0.14,
    }),
  );
  const matRj45Crystal = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.22,
      metalness: 0.28,
      transparent: true,
      opacity: 0.84,
    }),
  );
  const matLinkGreenLed = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      emissive: 0x16a34a,
      emissiveIntensity: 0,
      roughness: 0.25,
    }),
  );
  const matLinkAmberLed = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      emissive: 0xd97706,
      emissiveIntensity: 0,
      roughness: 0.25,
    }),
  );

  const ethGroup = new THREE.Group();
  rearWall.add(ethGroup);

  const rj45TexConnected = trackTex(createRj45PortFaceTexture(true));
  const rj45TexDisconnected = trackTex(createRj45PortFaceTexture(false));
  const rj45FaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rj45TexDisconnected,
      roughness: 0.36,
      metalness: 0.34,
    }),
  );
  const rj45Body = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.08, 0.18, 0.18)),
    [matChrome, rj45FaceMat, matChrome, matChrome, matChrome, matChrome],
  );
  rj45Body.position.set(-0.025, 0.76, -0.16);
  ethGroup.add(rj45Body);

  // Physical glowing green + amber Ethernet link/activity LED pips ramped smoothly when plugged in psu_io!
  addBox(ethGroup, 0.09, 0.028, 0.036, matLinkGreenLed, -0.035, 0.822, -0.21);
  addBox(ethGroup, 0.09, 0.028, 0.036, matLinkAmberLed, -0.035, 0.822, -0.11);

  const ethDetailGroup = registerZoneDetail('psu_io', new THREE.Group()) as THREE.Group;
  ethGroup.add(ethDetailGroup);
  addBox(ethDetailGroup, 0.44, 0.24, 0.28, matHitProxy, -0.18, 0.76, -0.16);

  const pluggedEthWrap = new THREE.Group();
  ethDetailGroup.add(pluggedEthWrap);
  addBox(pluggedEthWrap, 0.11, 0.115, 0.135, matRj45Crystal, -0.09, 0.76, -0.16);
  addBox(pluggedEthWrap, 0.04, 0.04, 0.085, matGold, -0.06, 0.785, -0.16);
  addBox(pluggedEthWrap, 0.19, 0.125, 0.15, matCat6Blue, -0.22, 0.76, -0.16);
  addBox(pluggedEthWrap, 0.09, 0.08, 0.095, matCaseTrim, -0.34, 0.76, -0.16);
  const ethCord = createTube(
    [
      new THREE.Vector3(-0.37, 0.76, -0.16),
      new THREE.Vector3(-0.62, 0.62, 0.18),
      new THREE.Vector3(-0.84, 0.24, 0.64),
    ],
    0.024,
    matCat6Blue,
    trackGeom,
  );
  pluggedEthWrap.add(ethCord);

  // Disconnected Blue-Slate Cat6 Ethernet RJ-45 Cable resting on the workbench right beside the PC tower!
  const looseEthGroup = new THREE.Group();
  psuIoDetailRoot.add(looseEthGroup);
  const ethPlug = new THREE.Group();
  ethPlug.position.set(-2.62, -2.345, 0.94);
  ethPlug.rotation.y = -0.44;
  looseEthGroup.add(ethPlug);

  const ethBadgeTex = trackTex(createCableBadgeTexture('LAN', '#38bdf8', '#1e3a5f'));
  const ethBadgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: ethBadgeTex,
      roughness: 0.62,
      metalness: 0.1,
    }),
  );
  const ethBootMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.26, 0.12, 0.175)),
    [matCat6Blue, matCat6Blue, ethBadgeMat, matCat6Blue, matCat6Blue, ethBadgeMat],
  );
  ethPlug.add(ethBootMesh);
  addBox(ethPlug, 0.145, 0.095, 0.145, matRj45Crystal, -0.2, 0, 0);
  addBox(ethPlug, 0.055, 0.035, 0.105, matGold, -0.235, 0.03, 0);
  addBox(ethPlug, 0.12, 0.024, 0.055, matRj45Crystal, -0.19, 0.06, 0);
  addBox(ethPlug, 0.12, 0.08, 0.1, matCat6Blue, 0.185, 0, 0);
  const looseEthCord = createTube(
    [
      new THREE.Vector3(-2.42, -2.355, 1.1),
      new THREE.Vector3(-2.12, -2.39, 1.32),
      new THREE.Vector3(-1.74, -2.39, 1.46),
      new THREE.Vector3(-1.26, -2.39, 1.36),
    ],
    0.026,
    matCat6Blue,
    trackGeom,
  );
  looseEthGroup.add(looseEthCord);
  addDeskShadow(looseEthGroup, -2.62, 0.94, 0.68, 0.42);
  addBox(looseEthGroup, 0.72, 0.34, 0.56, matHitProxy, -2.6, -2.28, 0.96);
  tagInteractive(
    looseEthGroup,
    'svg-ethernet',
    { type: 'TOGGLE_ETHERNET' },
    undefined,
    'Сетевой кабель Ethernet Cat6 RJ-45 (отключён, лежит рядом на столе) — нажмите, чтобы подключить в LAN RJ-45',
  );

  let ethFaceLit = false;
  const ethTween = registerTween(0, 0.26, (p) => {
    pluggedEthWrap.visible = p > 0.02;
    pluggedEthWrap.position.x = THREE.MathUtils.lerp(-0.44, 0, p);
    looseEthGroup.visible = 1 - p > 0.02;
    looseEthGroup.position.y = p * 0.22;

    const lit = p > 0.45;
    if (lit !== ethFaceLit) {
      ethFaceLit = lit;
      rj45FaceMat.map = lit ? rj45TexConnected : rj45TexDisconnected;
      rj45FaceMat.needsUpdate = true;
    }
    matLinkGreenLed.color.setHex(lit ? 0x22c55e : 0x3b424c);
    matLinkGreenLed.emissiveIntensity = p * 1.2;
    matLinkAmberLed.color.setHex(lit ? 0xf59e0b : 0x3b424c);
    matLinkAmberLed.emissiveIntensity = p * 1.1;
  });

  subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
    const targetEth = z === 'psu_io' && nextState.cables.ethernetConnected ? 1 : 0;
    ethTween.setTarget(targetEth, animate && z === 'psu_io');

    if (z === 'psu_io') {
      const ethAction: RigAction = { type: 'TOGGLE_ETHERNET' };
      const ethTooltip = nextState.cables.ethernetConnected
        ? 'Ethernet LAN RJ-45 (сетевой кабель подключён) — нажмите, чтобы отключить'
        : 'Ethernet LAN RJ-45 (кабель отключён) — нажмите, чтобы подключить сетевой кабель';
      tagInteractive(ethGroup, 'svg-ethernet', ethAction, undefined, ethTooltip);
      nextInteractive.push(ethGroup);
      if (!nextState.cables.ethernetConnected) {
        nextInteractive.push(looseEthGroup);
      }

      nextHotspots.push({
        id: 'ethernet-rj45',
        testId: 'svg-ethernet',
        label: 'Ethernet RJ-45',
        sublabel: 'LAN 1 Гбит/с',
        ariaLabel: 'Сетевой порт Ethernet LAN RJ-45 — нажмите для подключения или отключения кабеля',
        tooltipRu: ethTooltip,
        worldPos: new THREE.Vector3(-2.35, -0.14, 2.02),
        anchorWorldPos: new THREE.Vector3(-2.36, 0.76, -0.16),
        action: ethAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(nextState.cables.ethernetConnected),
        },
      });
    }
  });

  // 3 Color-Coded 3.5mm Audio Jacks (Green Line-Out, Pink Mic, Blue Line-In)
  const audioColors = [matWireGreen, matAudioPink, matWireBlue];
  audioColors.forEach((aMat, ai) => {
    const jz = -0.58 + ai * 0.12;
    const jack = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.044, 0.044, 0.07, 14)),
      aMat,
    );
    jack.rotation.z = Math.PI / 2;
    jack.position.set(-0.03, 0.76, jz);
    rearWall.add(jack);
    const hole = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.022, 0.022, 0.076, 12)),
      matPlasticBlack,
    );
    hole.rotation.z = Math.PI / 2;
    hole.position.set(-0.033, 0.76, jz);
    rearWall.add(hole);
  });

  // 7b. GPU Rear Expansion Bracket (middle of rear wall: y = -0.16, HDMI + DisplayPort ONLY)
  addBox(rearWall, 0.04, 0.58, 1.2, matCaseTrim, 0, -0.16, -0.02);
  const visibleGpuOutputs = gpu ? gpu.videoOutputs.slice(0, 2) : [];
  if (gpu) {
    const gpuBracketTex = trackTex(createGpuBracketTexture(gpuPortShortLabels));
    const gpuBracketExtMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: gpuBracketTex,
        roughness: 0.7,
        metalness: 0.16,
      }),
    );
    const gpuBracketMesh = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.06, 0.46, 1.12)),
      [
        matBrushedAlum,
        gpuBracketExtMat,
        matBrushedAlum,
        matBrushedAlum,
        matBrushedAlum,
        matBrushedAlum,
      ],
    );
    gpuBracketMesh.position.set(-0.02, -0.16, -0.02);
    rearWall.add(gpuBracketMesh);

    // Exhaust vent louvers across lower slot half of GPU bracket
    for (let lv = 0; lv < 8; lv += 1) {
      addBox(
        rearWall,
        0.068,
        0.065,
        0.082,
        matPlasticBlack,
        -0.025,
        -0.31,
        -0.44 + lv * 0.12,
      );
    }

    visibleGpuOutputs.forEach((port, idx) => {
      const pz = getGpuBracketPortZ(idx, visibleGpuOutputs.length);
      const py = -0.13;
      const shortName = formatVideoPortLabel(port, true);

      const gpGroup = new THREE.Group();
      rearWall.add(gpGroup);
      buildRealisticRearVideoSocket(gpGroup, port, -0.05, py, pz, 0.145, 0.25);
      registerZoneDetail(
        'psu_io',
        addBox(gpGroup, 0.24, 0.34, 0.36, matHitProxy, -0.07, py + 0.04, pz),
      );

      subsystemUpdaters.push((nextState, z, _animate, _nextHotspots, nextInteractive) => {
        if (z !== 'psu_io') return;
        const isPlugged =
          nextState.cables.monitorCable.target === 'gpu' &&
          nextState.cables.monitorCable.port === port;
        const gpAction: RigAction = isPlugged
          ? { type: 'SET_MONITOR_CABLE', target: 'none', port: null }
          : {
              type: 'SET_MONITOR_CABLE',
              target: 'gpu',
              port,
            };
        const gpTooltip = isPlugged
          ? `Видеокарта (GPU) · ${shortName} (видеокабель подключён) — нажмите, чтобы отключить`
          : `Видеокарта (GPU) · ${shortName} — нажмите, чтобы подключить видеокабель`;
        tagInteractive(gpGroup, `rear-gpu-port-${port}`, gpAction, undefined, gpTooltip);
        nextInteractive.push(gpGroup);
      });
    });
  }

  // Physical Animated 3D Video Cable: plugged into Rear I/O / GPU OR lying visibly on desk (ONLY in psu_io!)
  const resolveActiveVideoAnchor = (
    nextState: RigState,
  ): { pos: THREE.Vector3; port: MonitorInput; target: 'mobo' | 'gpu' } | null => {
    const t = nextState.cables.monitorCable.target;
    const p = nextState.cables.monitorCable.port;
    if (t === 'mobo') {
      const idx = moboPorts.slice(0, 2).indexOf(p as MonitorInput);
      if (idx >= 0) {
        return {
          pos: new THREE.Vector3(-2.36, 1.56 - idx * 0.42, -0.49),
          port: p as MonitorInput,
          target: 'mobo',
        };
      }
      if (moboPorts.length > 0) {
        return {
          pos: new THREE.Vector3(-2.36, 1.56, -0.49),
          port: p ?? moboPorts[0],
          target: 'mobo',
        };
      }
    } else if (t === 'gpu' && gpu && visibleGpuOutputs.length > 0) {
      const idx = visibleGpuOutputs.indexOf(p as MonitorInput);
      const safeIdx = idx >= 0 ? idx : 0;
      const pz = getGpuBracketPortZ(safeIdx, visibleGpuOutputs.length);
      return {
        pos: new THREE.Vector3(-2.38, -0.13, pz),
        port: p ?? visibleGpuOutputs[0],
        target: 'gpu',
      };
    }
    return null;
  };

  const pluggedVideoWrap = new THREE.Group();
  psuIoDetailRoot.add(pluggedVideoWrap);

  const videoPlugHitGroup = new THREE.Group();
  pluggedVideoWrap.add(videoPlugHitGroup);
  const videoBootMesh = addBox(
    videoPlugHitGroup,
    0.25,
    0.14,
    0.22,
    matPlugDark,
    -0.13,
    0,
    0,
  );
  videoBootMesh.name = 'rear-video-cable-boot';
  addBox(videoPlugHitGroup, 0.045, 0.105, 0.175, matGold, -0.01, 0, 0);
  const dpLatchMesh = addBox(videoPlugHitGroup, 0.09, 0.03, 0.11, matChrome, -0.12, 0.075, 0);
  addBox(videoPlugHitGroup, 0.34, 0.24, 0.28, matHitProxy, -0.16, 0, 0);

  const pluggedVideoCordMesh = registerDynamicMesh(
    new THREE.Mesh(new THREE.BufferGeometry(), matWireBlack),
  );
  pluggedVideoWrap.add(pluggedVideoCordMesh);

  // Unplugged digital video cable lying cleanly on workbench surface to the far-left of the PC case!
  const looseVideoGroup = new THREE.Group();
  psuIoDetailRoot.add(looseVideoGroup);

  const looseVideoAnchor = new THREE.Group();
  looseVideoAnchor.position.set(-2.36, -2.33, -1.68);
  looseVideoAnchor.rotation.y = 0.52;
  looseVideoGroup.add(looseVideoAnchor);

  const initialBadgeText = formatVideoPortLabel(state.monitor.inputSource, true);
  let lastLooseVideoBadge = initialBadgeText;
  const vidBadgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: trackTex(
        createCableBadgeTexture(
          initialBadgeText,
          getPortAccentHex(initialBadgeText),
          '#141820',
        ),
      ),
      roughness: 0.68,
      metalness: 0.08,
    }),
  );
  const vidPlugBody = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.28, 0.125, 0.22)),
    [matPlugDark, matPlugDark, vidBadgeMat, matPlugDark, vidBadgeMat, matPlugDark],
  );
  looseVideoAnchor.add(vidPlugBody);
  addBox(looseVideoAnchor, 0.11, 0.085, 0.16, matGold, -0.195, 0, 0);
  addBox(looseVideoAnchor, 0.12, 0.085, 0.11, matCaseTrim, 0.19, 0, 0);

  const looseVideoCord = createTube(
    [
      new THREE.Vector3(-2.15, -2.345, -1.8),
      new THREE.Vector3(-1.92, -2.38, -2.1),
      new THREE.Vector3(-1.54, -2.38, -2.22),
      new THREE.Vector3(-1.12, -2.38, -2.02),
    ],
    0.034,
    matWireBlack,
    trackGeom,
  );
  looseVideoGroup.add(looseVideoCord);
  addDeskShadow(looseVideoGroup, -2.36, -1.68, 0.72, 0.52);
  addBox(looseVideoGroup, 0.84, 0.42, 0.78, matHitProxy, -2.34, -2.26, -1.7);

  let videoCurrentTarget: 'mobo' | 'gpu' = 'gpu';
  let videoAnchorPos = new THREE.Vector3(-2.38, -0.13, -0.2);
  let videoConnVal = 0;

  const updateVideoCableGeometry = () => {
    pluggedVideoWrap.visible = videoConnVal > 0.02;
    looseVideoGroup.visible = 1 - videoConnVal > 0.02;
    looseVideoGroup.position.y = videoConnVal * 0.24;

    const pullOffset = THREE.MathUtils.lerp(-0.46, 0, videoConnVal);
    const px = videoAnchorPos.x + pullOffset;
    const py = videoAnchorPos.y;
    const pz = videoAnchorPos.z;
    videoPlugHitGroup.position.set(px, py, pz);

    const sweepDir = videoCurrentTarget === 'mobo' ? -1 : pz < 0 ? -1 : 1;
    const prev = pluggedVideoCordMesh.geometry;
    pluggedVideoCordMesh.geometry = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(px - 0.25, py, pz),
        new THREE.Vector3(px - 0.48, py - 0.22, pz + sweepDir * 0.2),
        new THREE.Vector3(px - 0.64, py - 0.62, pz + sweepDir * 0.56),
      ]),
      14,
      0.034,
      7,
      false,
    );
    prev.dispose();
  };

  const vidConnTween = registerTween(0, 0.26, (p) => {
    videoConnVal = p;
    updateVideoCableGeometry();
  });
  const vidPosXTween = registerTween(-2.38, 0.26, (v) => {
    videoAnchorPos.x = v;
    updateVideoCableGeometry();
  });
  const vidPosYTween = registerTween(-0.13, 0.26, (v) => {
    videoAnchorPos.y = v;
    updateVideoCableGeometry();
  });
  const vidPosZTween = registerTween(-0.2, 0.26, (v) => {
    videoAnchorPos.z = v;
    updateVideoCableGeometry();
  });

  subsystemUpdaters.push((nextState, z, animate, _nextHotspots, nextInteractive) => {
    const activeAnchor = resolveActiveVideoAnchor(nextState);
    const shouldAnimate = animate && z === 'psu_io';
    const wasConnected = vidConnTween.getValue() > 0.08;

    const nextBadgeText = formatVideoPortLabel(nextState.monitor.inputSource, true);
    if (nextBadgeText !== lastLooseVideoBadge) {
      lastLooseVideoBadge = nextBadgeText;
      vidBadgeMat.map = trackTex(
        createCableBadgeTexture(
          nextBadgeText,
          getPortAccentHex(nextBadgeText),
          '#141820',
        ),
      );
      vidBadgeMat.needsUpdate = true;
    }

    if (activeAnchor) {
      videoCurrentTarget = activeAnchor.target;
      dpLatchMesh.visible = activeAnchor.port === 'DisplayPort';
      // Smoothly glide socket-to-socket when already plugged, or snap straight to target socket when plugging from desk!
      const glideSocket = shouldAnimate && wasConnected;
      vidPosXTween.setTarget(activeAnchor.pos.x, glideSocket);
      vidPosYTween.setTarget(activeAnchor.pos.y, glideSocket);
      vidPosZTween.setTarget(activeAnchor.pos.z, glideSocket);
      vidConnTween.setTarget(1, shouldAnimate);
    } else {
      vidConnTween.setTarget(0, shouldAnimate);
    }

    if (z === 'psu_io') {
      if (activeAnchor) {
        const shortPort = formatVideoPortLabel(activeAnchor.port, true);
        const targetNameRu =
          activeAnchor.target === 'gpu' ? 'Видеокарта' : 'Материнская плата';
        const detachAction: RigAction = {
          type: 'SET_MONITOR_CABLE',
          target: 'none',
          port: null,
        };
        tagInteractive(
          videoPlugHitGroup,
          'rear-video-cable',
          detachAction,
          undefined,
          `Видеокабель (${targetNameRu} · ${shortPort}) — нажмите, чтобы отключить`,
        );
        nextInteractive.push(videoPlugHitGroup);
      } else {
        const attachTarget = gpu ? 'gpu' : 'mobo';
        const resolvedAttach = resolveMonitorCableSelection(
          attachTarget,
          nextState.cables.monitorCable.port,
          nextState.monitor.inputSource,
          mb,
          gpu,
        );
        const attachAction: RigAction = {
          type: 'SET_MONITOR_CABLE',
          target: resolvedAttach.target,
          port: resolvedAttach.port,
        };
        tagInteractive(
          looseVideoGroup,
          'rear-video-cable',
          attachAction,
          undefined,
          `Видеокабель монитора (${nextBadgeText}, лежит на столе) — нажмите, чтобы подключить к ${gpu ? 'видеокарте' : 'материнской плате'}`,
        );
        nextInteractive.push(looseVideoGroup);
      }
    }
  });

  // 7c. PSU Rear Wall (bottom of rear face: y = -1.74): Honeycomb Mesh + IEC C14 220V Inlet + Physical Rocker Switch I / O
  const psuRearTex = trackTex(
    createPsuRearSilkscreenTexture(psu?.wattage ?? null),
  );
  const psuRearExtMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: psuRearTex,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const psuRearPlateMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.05, 0.9, 1.44)),
    [
      matPlasticBlack,
      psuRearExtMat,
      matPlasticBlack,
      matPlasticBlack,
      matPlasticBlack,
      matPlasticBlack,
    ],
  );
  psuRearPlateMesh.position.set(-0.01, -1.74, -0.02);
  rearWall.add(psuRearPlateMesh);

  // Clickable Animated IEC C14 220V Inlet & AC Cord Plug (z = -0.44)
  const acGroup = new THREE.Group();
  rearWall.add(acGroup);
  addBox(acGroup, 0.08, 0.38, 0.46, matBrushedAlum, -0.03, -1.74, -0.44);
  addBox(acGroup, 0.09, 0.29, 0.37, matPlasticBlack, -0.04, -1.74, -0.44);

  const acDetailGroup = registerZoneDetail('psu_io', new THREE.Group()) as THREE.Group;
  acGroup.add(acDetailGroup);
  addBox(acDetailGroup, 0.32, 0.44, 0.52, matHitProxy, -0.14, -1.74, -0.44);

  // 3 unmistakable flat gleaming brass IEC C14 prongs revealed inside inlet when unplugged or mid-slide!
  const acProngsGroup = new THREE.Group();
  acDetailGroup.add(acProngsGroup);
  addBox(acProngsGroup, 0.11, 0.105, 0.034, matGold, -0.075, -1.77, -0.53);
  addBox(acProngsGroup, 0.11, 0.105, 0.034, matGold, -0.075, -1.69, -0.44);
  addBox(acProngsGroup, 0.11, 0.105, 0.034, matGold, -0.075, -1.77, -0.35);

  // Plugged IEC C13 AC cord plug with ribbed strain relief & heavy 220V power cable sliding smoothly into inlet!
  const pluggedAcWrap = new THREE.Group();
  acDetailGroup.add(pluggedAcWrap);
  addBox(pluggedAcWrap, 0.32, 0.26, 0.34, matPlugDark, -0.19, -1.74, -0.44);
  addBox(pluggedAcWrap, 0.14, 0.14, 0.16, matCaseTrim, -0.39, -1.74, -0.44);
  const acCord = createTube(
    [
      new THREE.Vector3(-0.44, -1.74, -0.44),
      new THREE.Vector3(-0.74, -1.86, -0.48),
      new THREE.Vector3(-0.92, -2.32, -0.54),
    ],
    0.044,
    matWireBlack,
    trackGeom,
  );
  pluggedAcWrap.add(acCord);

  // Disconnected 220V IEC C13 Power Cord lying clearly on the workbench surface to the LEFT of the PC case!
  const looseAcGroup = new THREE.Group();
  psuIoDetailRoot.add(looseAcGroup);

  const c13Plug = new THREE.Group();
  c13Plug.position.set(-2.46, -2.3, -1.24);
  c13Plug.rotation.y = 0.55;
  c13Plug.rotation.z = -0.05;
  looseAcGroup.add(c13Plug);

  const c13FaceTex = trackTex(createIecC13FaceTexture());
  const c13FaceMat = trackMat(
    new THREE.MeshStandardMaterial({ map: c13FaceTex, roughness: 0.44 }),
  );
  const acTagTex = trackTex(createCableBadgeTexture('220V', '#f59e0b'));
  const acTagMat = trackMat(
    new THREE.MeshStandardMaterial({ map: acTagTex, roughness: 0.48 }),
  );
  const c13Head = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.36, 0.23, 0.31)),
    [matPlugDark, c13FaceMat, acTagMat, matPlugDark, acTagMat, matPlugDark],
  );
  c13Plug.add(c13Head);
  addBox(c13Plug, 0.15, 0.135, 0.16, matCaseTrim, 0.24, -0.02, 0);
  addBox(c13Plug, 0.05, 0.155, 0.18, matPlasticBlack, 0.2, -0.02, 0);

  const looseAcCord = createTube(
    [
      new THREE.Vector3(-2.22, -2.34, -1.39),
      new THREE.Vector3(-1.98, -2.375, -1.68),
      new THREE.Vector3(-1.58, -2.375, -1.82),
      new THREE.Vector3(-1.12, -2.375, -1.58),
    ],
    0.044,
    matWireBlack,
    trackGeom,
  );
  looseAcGroup.add(looseAcCord);
  addDeskShadow(looseAcGroup, -2.44, -1.24, 0.82, 0.6);
  addBox(looseAcGroup, 0.82, 0.38, 0.78, matHitProxy, -2.42, -2.26, -1.34);
  tagInteractive(
    looseAcGroup,
    'svg-ac-cord',
    { type: 'TOGGLE_AC_CORD' },
    undefined,
    'Шнур питания 220В IEC C13 (не вставлен, лежит слева от блока) — нажмите, чтобы подключить к БП',
  );

  const acTween = registerTween(1, 0.26, (p) => {
    pluggedAcWrap.visible = p > 0.02;
    pluggedAcWrap.position.x = THREE.MathUtils.lerp(-0.48, 0, p);
    acProngsGroup.visible = p < 0.86;
    looseAcGroup.visible = 1 - p > 0.02;
    looseAcGroup.position.y = p * 0.24;
  });

  // Clickable Animated Physical 3D PSU Rocker Switch (I / O) at z = -0.04
  const switchGroup = new THREE.Group();
  rearWall.add(switchGroup);
  addBox(switchGroup, 0.08, 0.38, 0.28, matBrushedAlum, -0.03, -1.74, -0.04);

  const switchHitBox = registerZoneDetail(
    'psu_io',
    addBox(switchGroup, 0.26, 0.44, 0.36, matHitProxy, -0.1, -1.74, -0.04),
  );
  switchHitBox.name = 'psu-switch-hit';

  const rockerPivot = new THREE.Group();
  rockerPivot.name = 'psu-rocker-pivot';
  rockerPivot.position.set(-0.07, -1.74, -0.04);
  switchGroup.add(rockerPivot);

  const texI = trackTex(createRockerLabelTexture('I'));
  const texO = trackTex(createRockerLabelTexture('O'));
  const matI = trackMat(
    new THREE.MeshStandardMaterial({
      map: texI,
      roughness: 0.38,
      emissive: 0x16a34a,
      emissiveIntensity: 0,
    }),
  );
  const matO = trackMat(
    new THREE.MeshStandardMaterial({
      map: texO,
      roughness: 0.38,
      emissive: 0xdc2626,
      emissiveIntensity: 0,
    }),
  );

  const halfI = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.1, 0.14, 0.2)),
    [matPlugDark, matI, matPlugDark, matPlugDark, matPlugDark, matPlugDark],
  );
  halfI.position.set(-0.02, 0.072, 0);
  rockerPivot.add(halfI);

  const halfO = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.1, 0.14, 0.2)),
    [matPlugDark, matO, matPlugDark, matPlugDark, matPlugDark, matPlugDark],
  );
  halfO.position.set(-0.02, -0.072, 0);
  rockerPivot.add(halfO);

  let rockerVisibleInZone = false;
  const rockerTween = registerTween(1, 0.22, (p) => {
    if (!rockerVisibleInZone) {
      rockerPivot.rotation.z = 0;
      matI.emissiveIntensity = 0;
      matO.emissiveIntensity = 0;
      return;
    }
    // Rear wall faces -X: rotation.z = -0.28 presses upper half 'I' (y > 0) INWARD (+X); +0.28 presses 'O' (y < 0) INWARD!
    rockerPivot.rotation.z = THREE.MathUtils.lerp(0.28, -0.28, p);
    matI.emissiveIntensity = p * 0.68;
    matO.emissiveIntensity = (1 - p) * 0.68;
  });

  subsystemUpdaters.push((nextState, z, animate, nextHotspots, nextInteractive) => {
    const inPsuIo = z === 'psu_io';
    acTween.setTarget(nextState.cables.acCordConnected ? 1 : 0, animate && inPsuIo);

    rockerVisibleInZone = inPsuIo;
    const rockerTarget = nextState.cables.psuSwitchOn ? 1 : 0;
    rockerTween.setTarget(rockerTarget, animate && inPsuIo);
    if (!inPsuIo) {
      rockerPivot.rotation.z = 0;
      matI.emissiveIntensity = 0;
      matO.emissiveIntensity = 0;
    } else if (!animate) {
      // Ensure emissives and tilt reflect exact state immediately on zone entry!
      rockerPivot.rotation.z = THREE.MathUtils.lerp(0.28, -0.28, rockerTarget);
      matI.emissiveIntensity = rockerTarget * 0.68;
      matO.emissiveIntensity = (1 - rockerTarget) * 0.68;
    }

    if (inPsuIo) {
      const acAction: RigAction = { type: 'TOGGLE_AC_CORD' };
      const acTooltip = nextState.cables.acCordConnected
        ? '220V IEC C14 (шнур питания подключён) — нажмите, чтобы вынуть кабель 220В'
        : '220V IEC C14 (пустое гнездо) — нажмите, чтобы вставить шнур питания 220В';
      tagInteractive(acGroup, 'svg-ac-cord', acAction, undefined, acTooltip);
      nextInteractive.push(acGroup);
      if (!nextState.cables.acCordConnected) {
        nextInteractive.push(looseAcGroup);
      }

      nextHotspots.push({
        id: 'ac-cord',
        testId: 'svg-ac-cord',
        label: PSU_PORT_LABELS.iecC14.label,
        ariaLabel: 'Гнездо питания 220В IEC C14 — нажмите для подключения или снятия шнура',
        tooltipRu: acTooltip,
        worldPos: new THREE.Vector3(-2.35, -1.25, -2.0),
        anchorWorldPos: new THREE.Vector3(-2.38, -1.74, -0.44),
        action: acAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(nextState.cables.acCordConnected),
        },
      });

      const swAction: RigAction = { type: 'TOGGLE_PSU_SWITCH' };
      const swTooltip = nextState.cables.psuSwitchOn
        ? 'Тумблер БП (положение I · включён) — нажмите, чтобы выключить (O)'
        : 'Тумблер БП (положение O · выключен) — нажмите, чтобы включить (I)';
      tagInteractive(switchGroup, 'svg-psu-switch', swAction, undefined, swTooltip);
      nextInteractive.push(switchGroup);

      nextHotspots.push({
        id: 'psu-switch',
        testId: 'svg-psu-switch',
        label: PSU_PORT_LABELS.rockerSwitch.label,
        ariaLabel: 'Тумблер блока питания I / O — нажмите для переключения',
        tooltipRu: swTooltip,
        worldPos: new THREE.Vector3(-2.35, -1.22, 2.02),
        anchorWorldPos: new THREE.Vector3(-2.4, -1.74, -0.04),
        action: swAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-on',
          value: String(nextState.cables.psuSwitchOn),
        },
      });
    }
  });

  // ==================== 8. IN-PLACE STATE SYNC, ANIMATION STEPPER & DISPOSAL ====================
  const getActiveAnimationCount = (): number => {
    let count = 0;
    for (let i = 0; i < tweens.length; i += 1) {
      if (tweens[i].active) count += 1;
    }
    return count;
  };

  const stepAnimations = (dtSec: number): boolean => {
    const dt = Math.min(Math.max(dtSec, 0), 0.1);
    let activeCount = 0;
    for (let i = 0; i < tweens.length; i += 1) {
      const t = tweens[i];
      if (!t.active) continue;
      t.elapsed += dt;
      const rawT = t.duration > 0 ? Math.min(1, t.elapsed / t.duration) : 1;
      const eased = easeOutCubic(rawT);
      t.value = t.start + (t.target - t.start) * eased;
      if (rawT >= 1) {
        t.value = t.target;
        t.active = false;
      } else {
        activeCount += 1;
      }
      t.onUpdate(t.value);
    }
    return activeCount > 0;
  };

  const built: BuiltPcScene = {
    root,
    cpuFanRotor,
    cpuFanRotors,
    gpuFanRotors,
    standbyLedMat,
    standbyLedWorldPos,
    interactiveMeshes: [],
    hotspots: [],
    portTags,
    applyRigState: (nextState: RigState, animate = false): ApplyRigStateResult => {
      const nextZone = nextState.activeZoomZone;
      const isNextOverview = nextZone === 'overview';

      overviewHitGroup.visible = isNextOverview;
      (Object.keys(zoneDetailGroups) as InspectableCaseZoneId[]).forEach((zKey) => {
        const visible = !isNextOverview && zKey === nextZone;
        const list = zoneDetailGroups[zKey];
        for (let i = 0; i < list.length; i += 1) {
          list[i].visible = visible;
        }
      });

      const nextHotspots: SceneHotspotAnchor[] = [];
      const nextInteractive: THREE.Object3D[] = [];

      for (let i = 0; i < subsystemUpdaters.length; i += 1) {
        subsystemUpdaters[i](nextState, nextZone, animate, nextHotspots, nextInteractive);
      }

      if (isNextOverview) {
        for (let i = 0; i < overviewInteractiveMeshes.length; i += 1) {
          nextInteractive.push(overviewInteractiveMeshes[i]);
        }
        const summary = getCaseOverviewSummary(nextState);
        nextHotspots.push(
          {
            id: 'overview-cpu-ram',
            testId: CASE_NODE_DESCRIPTORS.cpu_ram.testId,
            label: CASE_NODE_DESCRIPTORS.cpu_ram.titleRu,
            sublabel: `${summary.cpuName ? truncateText(shortCpuName(summary.cpuName), 13) : 'Пусто'} · ОЗУ ${summary.ramTotalGb} ГБ`,
            ariaLabel: CASE_NODE_DESCRIPTORS.cpu_ram.ariaLabelRu,
            worldPos: new THREE.Vector3(-0.42, 1.88, 0.2),
            action: cpuZoneAction,
            zoneHover: 'cpu_ram',
            kind: 'overview-node',
          },
          {
            id: 'overview-power-panel',
            testId: CASE_NODE_DESCRIPTORS.power_panel.testId,
            label: CASE_NODE_DESCRIPTORS.power_panel.titleRu,
            sublabel: 'ATX · EPS · F_PANEL',
            ariaLabel: CASE_NODE_DESCRIPTORS.power_panel.ariaLabelRu,
            worldPos: new THREE.Vector3(0.68, 0.56, -0.1),
            action: powerZoneAction,
            zoneHover: 'power_panel',
            kind: 'overview-node',
          },
          {
            id: 'overview-gpu-pcie',
            testId: CASE_NODE_DESCRIPTORS.gpu_pcie.testId,
            label: CASE_NODE_DESCRIPTORS.gpu_pcie.titleRu,
            sublabel: summary.gpuName
              ? `${truncateText(shortGpuName(summary.gpuName), 14)} · ${summary.gpuVramGb} ГБ`
              : 'Слот PCIe пуст',
            ariaLabel: CASE_NODE_DESCRIPTORS.gpu_pcie.ariaLabelRu,
            worldPos: new THREE.Vector3(-0.88, -0.62, 0.52),
            action: gpuZoneAction,
            zoneHover: 'gpu_pcie',
            kind: 'overview-node',
          },
          {
            id: 'overview-storage',
            testId: CASE_NODE_DESCRIPTORS.storage.testId,
            label: CASE_NODE_DESCRIPTORS.storage.titleRu,
            sublabel:
              summary.drives.length > 0
                ? summary.drives
                    .slice(0, 2)
                    .map((d) => `${d.slotLabel} (${d.capacityGb} ГБ)`)
                    .join(' · ')
                : 'Отсеки пусты',
            ariaLabel: CASE_NODE_DESCRIPTORS.storage.ariaLabelRu,
            worldPos: new THREE.Vector3(1.66, -0.78, 0.42),
            action: storageZoneAction,
            zoneHover: 'storage',
            kind: 'overview-node',
          },
          {
            id: 'overview-psu-io',
            testId: CASE_NODE_DESCRIPTORS.psu_io.testId,
            label: CASE_NODE_DESCRIPTORS.psu_io.titleRu,
            sublabel: summary.psuName
              ? `${summary.psuWattage} Вт · Rear I/O`
              : 'БП не уст. · Rear I/O',
            ariaLabel: CASE_NODE_DESCRIPTORS.psu_io.ariaLabelRu,
            worldPos: new THREE.Vector3(0.18, -1.78, 0.78),
            action: psuZoneAction,
            zoneHover: 'psu_io',
            kind: 'overview-node',
          },
        );
      }

      built.hotspots = nextHotspots;
      built.interactiveMeshes = nextInteractive;

      return {
        hotspots: nextHotspots,
        interactiveMeshes: nextInteractive,
        hasActiveAnimations: getActiveAnimationCount() > 0,
      };
    },
    stepAnimations,
    getActiveAnimationCount,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const fn of dynamicDisposers) fn();
      for (const m of materials) m.dispose();
      for (const t of uncachedTextures) t.dispose();
    },
  };

  // Populate initial state synchronously so all meshes, hotspots, and hitboxes are ready on frame 0
  built.applyRigState(initialState, false);

  return built;
}
