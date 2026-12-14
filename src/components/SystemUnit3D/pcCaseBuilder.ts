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
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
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

function createMotherboardTexture(
  mbName: string | null,
  slotCount = 4,
): THREE.CanvasTexture {
  return createCanvasTexture(2048, 2048, (ctx, w, h) => {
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
    // 1) CPU_FAN 4-pin (above top header at x=-0.34, clear of VRM heatsink ending at x=-0.51)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.cpuFan4Pin.silkscreen,
      mbXToPx(-0.37),
      mbYToPy(1.85),
      30,
    );

    // 2) CPU_PWR1 8-pin (top-right of EPS header at x=-0.18, clear of DIMM latches)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.silkscreen,
      mbXToPx(0.08),
      mbYToPy(1.85),
      30,
    );

    // 3) ATX_PWR1 24-pin (above right 24-pin header at x=0.76, y=0.56, clear of plug/grommet)
    drawSilkBadge('ATX_PWR1', mbXToPx(0.72), mbYToPy(1.23), 30);
    drawSilkBadge('24-pin', mbXToPx(0.72), mbYToPy(1.13), 28);

    // 4) DIMM slots bank header + individual slot labels below slots
    const dimmNames = getDimmSlotNames(slotCount);
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.dimm.silkscreen,
      mbXToPx(0.21),
      mbYToPy(1.71),
      30,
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

    // 6) M.2 beside M.2 socket (clear of chipset heatsink & CMOS battery)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.m2.silkscreen,
      mbXToPx(-0.02),
      mbYToPy(-0.31),
      32,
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
  });
}

function createDupontLabelTexture(
  title: string,
  pins: string,
  accent: string,
): THREE.CanvasTexture {
  return createCanvasTexture(512, 224, (ctx, w, h) => {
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
  return createCanvasTexture(1792, 256, (ctx, w, h) => {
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
  return createCanvasTexture(1280, 256, (ctx, w, h) => {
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
  return createCanvasTexture(width, height, (ctx, w, h) => {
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

/** Dedicated 1:1 square-ish anodized top cover for 2.5" SATA SSD (face 0.78 × 0.84 -> 768 × 832) */
function createSsdTopCoverTexture(
  slotLabel: string,
  name: string,
  capacityGb: number,
): THREE.CanvasTexture {
  return createCanvasTexture(768, 832, (ctx, w, h) => {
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
  return createCanvasTexture(512, 512, (ctx, w, h) => {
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
  return createCanvasTexture(512, 512, (ctx, w, h) => {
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
  return createCanvasTexture(512, 512, (ctx, w, h) => {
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
  return createCanvasTexture(944, 1024, (ctx, w, h) => {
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
  return createCanvasTexture(256, 256, (ctx, w, h) => {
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
  return createCanvasTexture(366, 256, (ctx, w, h) => {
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

/** 1:1 aspect-matched rear wall silkscreen (face 1.82 × 4.56 = 0.3991; canvas 1636 × 4096 = 0.3994) */
function createRearWallLabelTexture(
  moboPorts: string[],
  gpuPorts: string[],
  psuWatts: number | null,
): THREE.CanvasTexture {
  return createCanvasTexture(1636, 4096, (ctx, w, h) => {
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
  });
}

/** 1:1 aspect-matched Rear I/O shield (face 0.66 × 1.30 = 0.5077; canvas 1040 × 2048 = 0.5078) */
function createRearIoShieldTexture(moboPorts: string[]): THREE.CanvasTexture {
  return createCanvasTexture(1040, 2048, (ctx, w, h) => {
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
  });
}

/** 1:1 aspect-matched GPU expansion bracket (face 1.12 × 0.46 = 2.435; canvas 1248 × 512 = 2.4375) */
function createGpuBracketTexture(gpuPorts: string[]): THREE.CanvasTexture {
  return createCanvasTexture(1248, 512, (ctx, w, h) => {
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
  return createCanvasTexture(1280, 800, (ctx, w, h) => {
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
  return createCanvasTexture(vertical ? 128 : 512, vertical ? 512 : 128, (ctx, w, h) => {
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
  return createCanvasTexture(512, 224, (ctx, w, h) => {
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
  return createCanvasTexture(384, 192, (ctx, w, h) => {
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
  return createCanvasTexture(256, 256, (ctx, w, h) => {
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
  return createCanvasTexture(512, 256, (ctx, w, h) => {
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
    if (zoneHover) {
      child.userData.zoneHover = zoneHover;
    }
    if (tooltipRu) {
      child.userData.tooltipRu = tooltipRu;
    }
  });
}

/**
 * Builds the complete procedural 3D open-side PC tower, motherboard, installed hardware,
 * and (ONLY when zoomed into a specific close-up zone) realistic 3D cables, plugs, gold pins,
 * hinged retention latches, and rear ports.
 *
 * Strict spoiler-free guarantee:
 * When `state.activeZoomZone === 'overview'`, ZERO cables, ZERO tilted RAM/GPU sticks,
 * ZERO open latches, and ZERO exposed connector pins are rendered.
 */
export function buildPcCaseScene(state: RigState): BuiltPcScene {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const interactiveMeshes: THREE.Object3D[] = [];
  const hotspots: SceneHotspotAnchor[] = [];
  const portTags: ScenePortTagAnchor[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const zone: ZoomZoneId = state.activeZoomZone;
  const isOverview = zone === 'overview';
  const summary = getCaseOverviewSummary(state);

  const mb = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;
  const gpuNeedsPower = gpu ? getRequiredGpuPcieConnectors(gpu) > 0 : false;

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

  // Subtle grounded contact shadow beneath the PC case
  const shadowTex = trackTex(
    createCanvasTexture(256, 256, (ctx, w, h) => {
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
    addBox(mbGroup, 0.82, 0.18, 0.22, matDarkHeatsink, -0.92, 1.72, -0.54);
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
    // BAT1 · CR2032 3V BIOS CMOS Battery Holder & Removable Lithium Coin Cell
    // Spoiler-free: ALWAYS show neutral seated CR2032 coin on overview; reveal removed state ONLY in power_panel!
    const cmosPos = new THREE.Vector3(-0.52, -0.82, -0.63);
    const showCmosRemoved = zone === 'power_panel' && !state.cmosBatteryInstalled;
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

    const cmosCoinTex = trackTex(createCmosBatteryTexture());
    const cmosCoinTopMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: cmosCoinTex,
        roughness: 0.34,
        metalness: 0.62,
      }),
    );

    if (!showCmosRemoved) {
      // Seated gleaming silver CR2032 3V coin cell inside holder
      const cmosCoin = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.128, 0.128, 0.038, 24)),
        [matChrome, cmosCoinTopMat, matBrushedAlum],
      );
      cmosCoin.rotation.x = Math.PI / 2;
      cmosCoin.position.set(cmosPos.x, cmosPos.y, cmosPos.z + 0.022);
      cmosGroup.add(cmosCoin);
    } else {
      // EMPTY CR2032 HOLDER: unmistakable gleaming gold center contact pad & angled spring terminal!
      const goldPad = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.058, 0.058, 0.016, 18)),
        matGold,
      );
      goldPad.rotation.x = Math.PI / 2;
      goldPad.position.set(cmosPos.x, cmosPos.y, cmosPos.z + 0.018);
      cmosGroup.add(goldPad);

      const springTab = addBox(
        cmosGroup,
        0.09,
        0.026,
        0.028,
        matGold,
        cmosPos.x - 0.04,
        cmosPos.y + 0.02,
        cmosPos.z + 0.026,
      );
      springTab.rotation.z = 0.25;

      // Removed silver CR2032 3V lithium coin resting visibly on the upper PSU shroud / lower edge well above bottom HUD!
      const looseCoinPos = new THREE.Vector3(-0.92, -0.82, -0.36);
      const looseCoin = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.138, 0.138, 0.038, 24)),
        [matChrome, cmosCoinTopMat, matBrushedAlum],
      );
      // Tilt cleanly toward the power_panel camera so the upright 'CR2032 3V' engraving gleams clearly!
      looseCoin.rotation.set(1.22, 0, -0.18);
      looseCoin.position.copy(looseCoinPos);
      cmosGroup.add(looseCoin);

      // Generous invisible click hitbox over the removed coin beside the empty holder
      addBox(
        cmosGroup,
        0.38,
        0.36,
        0.34,
        matHitProxy,
        looseCoinPos.x,
        looseCoinPos.y,
        looseCoinPos.z,
      );
    }

    if (zone === 'power_panel') {
      const cmosAction: RigAction = { type: 'TOGGLE_CMOS_BATTERY' };
      const cmosTooltip = state.cmosBatteryInstalled
        ? 'Батарейка BIOS CR2032 3V (установлена) — нажмите, чтобы извлечь'
        : 'Батарейка BIOS CR2032 3V (извлечена, лежит рядом с держателем) — нажмите, чтобы вставить в BAT1';
      addBox(
        cmosGroup,
        0.44,
        0.44,
        0.28,
        matHitProxy,
        cmosPos.x,
        cmosPos.y,
        cmosPos.z + 0.08,
      );
      tagInteractive(cmosGroup, 'svg-cmos-battery', cmosAction, undefined, cmosTooltip);
      interactiveMeshes.push(cmosGroup);

      hotspots.push({
        id: 'cmos-battery',
        testId: 'svg-cmos-battery',
        label: 'Батарейка CR2032',
        sublabel: 'BAT1 · 3V',
        ariaLabel: 'Батарейка BIOS CR2032 3V — нажмите, чтобы извлечь или установить',
        tooltipRu: cmosTooltip,
        worldPos: new THREE.Vector3(-1.62, -0.94, -0.24),
        anchorWorldPos: showCmosRemoved
          ? new THREE.Vector3(-0.92, -0.82, -0.34)
          : new THREE.Vector3(cmosPos.x, cmosPos.y, cmosPos.z + 0.06),
        action: cmosAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-installed',
          value: String(state.cmosBatteryInstalled),
        },
      });
    }

    // Physical 5VSB Standby SMD LED
    standbyLedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: summary.hasStandbyPower ? 0x22c55e : 0x3b424c,
        emissive: summary.hasStandbyPower ? 0x16a34a : 0x000000,
        emissiveIntensity: summary.hasStandbyPower ? 1.4 : 0,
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

    // Physical 3D right-angle SATA1..4 header block on lower-right motherboard PCB
    const sataHeaderGroup = new THREE.Group();
    mbGroup.add(sataHeaderGroup);
    addBox(sataHeaderGroup, 0.14, 0.52, 0.12, matPlasticBlack, 0.85, -0.46, -0.59);
    for (let sIdx = 0; sIdx < 4; sIdx += 1) {
      const sy = -0.28 - sIdx * 0.12;
      addBox(sataHeaderGroup, 0.05, 0.08, 0.09, matCaseInner, 0.91, sy, -0.59);
      if (zone === 'storage') {
        addBox(sataHeaderGroup, 0.06, 0.028, 0.065, matGold, 0.915, sy, -0.59);
      }
    }
  }

  // ==================== 3. CPU SOCKET, THERMAL PASTE, 4 COOLER STYLES, CPU_FAN & DIMM RAM ====================
  let cpuFanRotor: THREE.Object3D | null = null;
  const cpuFanRotors: CpuFanRotorEntry[] = [];
  const cpuRamGroup = new THREE.Group();
  root.add(cpuRamGroup);

  const cpuCenterX = -0.88;
  const cpuCenterY = 1.02;
  const cpuZoneAction: RigAction = { type: 'SET_ZOOM_ZONE', zone: 'cpu_ram' };

  // Spoiler-free: NEVER reveal lifted cooler, unseated CPU, or missing paste on Overview!
  const showCoolerUnmounted = zone === 'cpu_ram' && Boolean(cooler && !state.coolerMounted);
  const showCpuUnseated = zone === 'cpu_ram' && Boolean(cpu && !state.cpuSeated);
  const showCpuExposed = !cooler || showCoolerUnmounted;
  const showPaste =
    zone === 'cpu_ram' &&
    Boolean(cpu && state.cpuSeated && state.thermalPasteApplied && showCpuExposed);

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

  if (mb) {
    // Detailed CPU Socket + Metallic ILM Frame + Gleaming LGA Gold Pad Cavity + Hinged Side Retention Lever
    const socketGroup = new THREE.Group();
    socketGroup.position.set(cpuCenterX, cpuCenterY, -0.62);
    cpuRamGroup.add(socketGroup);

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

    // Hinged chrome ILM loading retention lever along right edge (opens wide when !cpuSeated!)
    const leverPivot = new THREE.Group();
    leverPivot.position.set(0.42, -0.32, 0.03);
    leverPivot.rotation.x = showCpuUnseated ? -1.12 : 0;
    leverPivot.rotation.z = showCpuUnseated ? -0.22 : 0;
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

    if (isOverview) {
      tagInteractive(socketGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
      interactiveMeshes.push(socketGroup);
    }

    // Exposed CPU IHS (always built when cpu installed and either no cooler or cooler unmounted in cpu_ram)
    if (cpu && showCpuExposed) {
      const cpuGroup = new THREE.Group();
      cpuGroup.position.set(
        cpuCenterX,
        cpuCenterY + (showCpuUnseated ? 0.05 : 0),
        showCpuUnseated ? -0.45 : -0.58,
      );
      cpuGroup.rotation.x = showCpuUnseated ? 0.3 : 0;
      cpuGroup.rotation.y = showCpuUnseated ? -0.18 : 0;
      cpuRamGroup.add(cpuGroup);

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

      // Realistic 3D metallic silver-grey thermal paste (center pea + subtle X-pattern) on IHS!
      if (showPaste) {
        const pasteGroup = new THREE.Group();
        pasteGroup.position.set(0, 0, 0.062);
        cpuGroup.add(pasteGroup);

        const pea = new THREE.Mesh(
          trackGeom(new THREE.SphereGeometry(0.088, 16, 12)),
          matThermalPaste,
        );
        pea.scale.set(1.08, 1.0, 0.34);
        pasteGroup.add(pea);

        // Subtle X-pattern thermal compound beads radiating neatly across IHS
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
      }

      if (isOverview) {
        tagInteractive(cpuGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
        interactiveMeshes.push(cpuGroup);
      } else if (zone === 'cpu_ram') {
        const seatAction: RigAction = { type: 'TOGGLE_CPU_SEATED' };
        const seatTooltip = state.cpuSeated
          ? `Сокет CPU · ${shortCpuName(cpu.name)} (зафиксирован) — нажмите, чтобы открыть защёлку сокета`
          : `Сокет CPU · ${shortCpuName(cpu.name)} (не зафиксирован в сокете) — нажмите, чтобы установить и закрыть защёлку`;

        if (!state.cpuSeated) {
          // When CPU is unseated, clicking anywhere on the tilted CPU or open lever seats it immediately!
          addBox(cpuGroup, 0.72, 0.72, 0.22, matHitProxy, 0, 0, 0.06);
          tagInteractive(cpuGroup, 'svg-cpu-seat', seatAction, undefined, seatTooltip);
          interactiveMeshes.push(cpuGroup);
        } else {
          // When CPU is seated and exposed, clicking directly on the CPU IHS applies/wipes thermal paste!
          const pasteAction: RigAction = { type: 'TOGGLE_THERMAL_PASTE' };
          const pasteTooltip = state.thermalPasteApplied
            ? 'Термопаста на крышке CPU (нанесена) — нажмите, чтобы очистить'
            : 'Термопаста на крышке CPU (отсутствует, крышка сухая) — нажмите, чтобы нанести';
          addBox(cpuGroup, 0.56, 0.56, 0.16, matHitProxy, 0, 0, 0.06);
          tagInteractive(cpuGroup, 'svg-thermal-paste', pasteAction, undefined, pasteTooltip);
          interactiveMeshes.push(cpuGroup);

          hotspots.push({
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
              value: String(state.thermalPasteApplied),
            },
          });
        }

        // Socket frame & hinged lever always clickable for TOGGLE_CPU_SEATED when CPU is exposed!
        addBox(socketGroup, 0.22, 0.84, 0.22, matHitProxy, 0.42, 0, 0.08);
        tagInteractive(socketGroup, 'svg-cpu-seat', seatAction, undefined, seatTooltip);
        interactiveMeshes.push(socketGroup);

        hotspots.push({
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
            value: String(state.cpuSeated),
          },
        });
      }
    }
  } else if (isOverview) {
    // Invisible clickable tray area for empty-case overview clicks
    const emptyCpuHit = addBox(
      cpuRamGroup,
      1.6,
      1.2,
      0.1,
      matHitProxy,
      -0.55,
      1.05,
      -0.68,
    );
    tagInteractive(emptyCpuHit, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
    interactiveMeshes.push(emptyCpuHit);
  }

  // Track cooler anchor position for PWM fan cable routing (updates cleanly if cooler is lifted!)
  let coolerWireOrigin = new THREE.Vector3(cpuCenterX + 0.36, cpuCenterY + 0.38, -0.04);

  if (cooler) {
    const coolerStyle: CoolerStyle = cooler.coolerStyle ?? 'tower_single';
    const coolerAssembly = new THREE.Group();
    if (showCoolerUnmounted) {
      // Park lifted cooler cleanly aside in lower-left foreground so exposed CPU IHS + paste are 100% visible!
      coolerAssembly.position.set(-1.58, 0.16, 0.04);
      coolerAssembly.rotation.set(-0.22, 0.42, 0.06);
    } else {
      coolerAssembly.position.set(cpuCenterX, cpuCenterY, -0.58);
    }
    cpuRamGroup.add(coolerAssembly);

    if (coolerStyle === 'box_low_profile') {
      // 1) Compact circular radial brushed-aluminum fin ring + copper slug + low-profile top-down 92mm fan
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

      // 16 sculpted radial aluminum fin slots around circumference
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

      // 4 push-pin mounting legs
      for (const mx of [-0.36, 0.36]) {
        for (const my of [-0.36, 0.36]) {
          addBox(coolerAssembly, 0.08, 0.08, 0.07, matPlasticBlack, mx, my, 0.05);
        }
      }

      // Compact circular low-profile 92mm top-down fan shroud & spinning rotor
      const shroud = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.39, 0.39, 0.09, 28, 1, true)),
        matPlasticBlack,
      );
      shroud.rotation.x = Math.PI / 2;
      shroud.position.set(0, 0, 0.25);
      coolerAssembly.add(shroud);
      createAxialFanUnit(coolerAssembly, 0.68, 0.08, 'z', 0, 0, 0.26);
      coolerWireOrigin = coolerAssembly.position.clone().add(new THREE.Vector3(0.28, 0.28, 0.22));
    } else if (coolerStyle === 'tower_single') {
      // 2) Classic single vertical aluminum fin tower + 4 copper heatpipes + side-clipped 120mm intake fan!
      addBox(coolerAssembly, 0.48, 0.48, 0.08, matCopper, 0, 0, 0.04);

      // 4 copper heatpipes sweeping from coldplate through fin stack to top tips
      for (const hy of [-0.24, -0.08, 0.08, 0.24]) {
        const pipe = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.024, 0.024, 0.72, 10)),
          matCopper,
        );
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(-0.04, hy, 0.38);
        coolerAssembly.add(pipe);

        // Gleaming domed copper tip protruding on top cap (+Z)
        const capTip = new THREE.Mesh(
          trackGeom(new THREE.SphereGeometry(0.028, 10, 8)),
          matCopper,
        );
        capTip.position.set(-0.04, hy, 0.74);
        coolerAssembly.add(capTip);
      }

      // 11 thin stacked silver aluminum cooling fins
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
      // Satin dark-anodized top cover cap facing open side (+Z)
      addBox(coolerAssembly, 0.5, 0.9, 0.042, matDarkHeatsink, -0.05, 0, 0.71);
      addBox(coolerAssembly, 0.06, 0.86, 0.046, matBrushedAlum, -0.26, 0, 0.712);

      // Side-clipped black 120mm intake fan on +X right face of fin tower (blowing air left toward rear exhaust)
      createAxialFanUnit(coolerAssembly, 0.8, 0.14, 'x', 0.28, 0, 0.4);
      // Silver wire fan retention clips
      addBox(coolerAssembly, 0.18, 0.018, 0.018, matChrome, 0.24, 0.36, 0.72);
      addBox(coolerAssembly, 0.18, 0.018, 0.018, matChrome, 0.24, -0.36, 0.72);
      coolerWireOrigin = coolerAssembly.position.clone().add(new THREE.Vector3(0.32, 0.42, 0.4));
    } else if (coolerStyle === 'tower_dual') {
      // 3) Massive wide dual-tower split aluminum heatsink + 12 copper heatpipe caps + DUAL 120mm fans!
      addBox(coolerAssembly, 0.54, 0.54, 0.09, matCopper, 0, 0, 0.045);

      // Left tower (-0.30) & Right tower (+0.20) with unmistakable central split channel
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
        // Brushed dark-slate dual top caps
        addBox(coolerAssembly, 0.34, 0.96, 0.044, matDarkHeatsink, tx, 0, 0.78);
        // 6 gleaming copper heatpipe tips per tower (12 total!)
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

      // Twin 120mm fans: one wedged inside the center split gap + one clipped on right +X intake side!
      createAxialFanUnit(coolerAssembly, 0.84, 0.14, 'x', -0.05, 0, 0.44);
      createAxialFanUnit(coolerAssembly, 0.84, 0.14, 'x', 0.45, 0, 0.44);
      coolerWireOrigin = coolerAssembly.position.clone().add(new THREE.Vector3(0.46, 0.44, 0.44));
    } else {
      // 4) 'aio_liquid': Sleek circular copper-base pump waterblock + twin curved braided hoses + top 240mm radiator!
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

      // Satin brushed aluminum outer bezel ring + subtle glowing cyan-slate infinity accent ring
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

      // Subtle spinning micro-impeller emblem on waterblock center
      const pumpEmblem = new THREE.Group();
      pumpEmblem.position.set(0, 0, 0.28);
      addBox(pumpEmblem, 0.14, 0.024, 0.01, matChrome, 0, 0, 0);
      addBox(pumpEmblem, 0.024, 0.14, 0.01, matChrome, 0, 0, 0);
      coolerAssembly.add(pumpEmblem);
      cpuFanRotors.push({ rotor: pumpEmblem, axis: 'z' });
      if (!cpuFanRotor) cpuFanRotor = pumpEmblem;

      // Twin right-angle metallic swivel fittings on right edge of waterblock
      for (const fy of [-0.08, 0.08]) {
        const fitting = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.038, 0.038, 0.11, 12)),
          matCaseTrim,
        );
        fitting.rotation.z = Math.PI / 2;
        fitting.position.set(0.34, fy, 0.18);
        coolerAssembly.add(fitting);
      }

      // Stationary top-mounted 240mm radiator + twin downward-facing 120mm fans along case roof!
      const radGroup = new THREE.Group();
      radGroup.position.set(-0.35, 2.08, 0.02);
      cpuRamGroup.add(radGroup);
      // Dark radiator fin core + aluminum end tanks + top mounting rail
      addBox(radGroup, 2.24, 0.18, 0.88, matPlasticBlack, 0, 0, 0);
      addBox(radGroup, 2.28, 0.04, 0.9, matCaseTrim, 0, 0.08, 0);
      addBox(radGroup, 0.18, 0.2, 0.9, matDarkHeatsink, 1.04, -0.01, 0);
      addBox(radGroup, 0.14, 0.2, 0.9, matDarkHeatsink, -1.06, -0.01, 0);
      // Subtle fin louver lines along front radiator side
      for (let rf = 0; rf < 18; rf += 1) {
        addBox(radGroup, 0.02, 0.12, 0.02, matDarkHeatsink, -0.88 + rf * 0.1, 0, 0.445);
      }

      // Two 120mm black fans mounted underneath the 240mm radiator spinning around Y!
      createAxialFanUnit(radGroup, 0.84, 0.13, 'y', -0.5, -0.16, 0);
      createAxialFanUnit(radGroup, 0.84, 0.13, 'y', 0.48, -0.16, 0);

      // Twin curved black braided coolant hoses connecting swivel barbs on waterblock -> top radiator end tank!
      coolerAssembly.updateMatrixWorld(true);
      const barb1 = new THREE.Vector3(0.38, 0.08, 0.18).applyMatrix4(coolerAssembly.matrixWorld);
      const barb2 = new THREE.Vector3(0.38, -0.08, 0.18).applyMatrix4(coolerAssembly.matrixWorld);
      const radInlet1 = new THREE.Vector3(0.68, 1.98, 0.14);
      const radInlet2 = new THREE.Vector3(0.76, 1.98, -0.02);

      const hose1 = createTube(
        [
          barb1,
          new THREE.Vector3(barb1.x + 0.44, barb1.y + 0.18, barb1.z + 0.34),
          new THREE.Vector3(0.74, 1.38, 0.32),
          radInlet1,
        ],
        0.04,
        matAioHose,
        trackGeom,
      );
      const hose2 = createTube(
        [
          barb2,
          new THREE.Vector3(barb2.x + 0.52, barb2.y + 0.04, barb2.z + 0.28),
          new THREE.Vector3(0.84, 1.24, 0.18),
          radInlet2,
        ],
        0.04,
        matAioHose,
        trackGeom,
      );
      cpuRamGroup.add(hose1, hose2);

      if (isOverview) {
        tagInteractive(radGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
        interactiveMeshes.push(radGroup);
      }
      coolerWireOrigin = coolerAssembly.position.clone().add(new THREE.Vector3(0.18, 0.32, 0.22));
    }

    if (isOverview) {
      tagInteractive(
        coolerAssembly,
        'case-node-cpu-ram',
        cpuZoneAction,
        'cpu_ram',
      );
      interactiveMeshes.push(coolerAssembly);
    } else if (zone === 'cpu_ram') {
      const mountAction: RigAction = { type: 'TOGGLE_COOLER_MOUNTED' };
      const mountTooltip = state.coolerMounted
        ? `Кулер CPU (${truncateText(cooler.name, 26)}, установлен) — нажмите, чтобы снять с процессора`
        : `Кулер CPU (${truncateText(cooler.name, 26)}, снят) — нажмите, чтобы установить на процессор`;
      addBox(coolerAssembly, 0.96, 0.96, 0.88, matHitProxy, 0, 0, 0.38);
      tagInteractive(coolerAssembly, 'svg-cooler-mount', mountAction, undefined, mountTooltip);
      interactiveMeshes.push(coolerAssembly);

      hotspots.push({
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
        worldPos: showCoolerUnmounted
          ? new THREE.Vector3(-1.66, 0.04, 0.18)
          : new THREE.Vector3(-1.58, 1.48, -0.22),
        anchorWorldPos: coolerAssembly.position
          .clone()
          .add(new THREE.Vector3(0, 0.14, 0.36)),
        action: mountAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-mounted',
          value: String(state.coolerMounted),
        },
      });
    }
  }

  // CPU_FAN 4-pin PWM Header & Plug (cable/plug shown ONLY in cpu_ram close-up!)
  const cpuFanPos = new THREE.Vector3(-0.34, 1.66, -0.61);
  if (mb && zone === 'cpu_ram') {
    const fanHeaderGroup = new THREE.Group();
    cpuRamGroup.add(fanHeaderGroup);

    // White plastic 4-pin header base + key tab
    addBox(
      fanHeaderGroup,
      0.34,
      0.13,
      0.08,
      matLatchIvory,
      cpuFanPos.x,
      cpuFanPos.y,
      cpuFanPos.z,
    );
    addBox(
      fanHeaderGroup,
      0.24,
      0.04,
      0.14,
      matLatchIvory,
      cpuFanPos.x,
      cpuFanPos.y + 0.06,
      cpuFanPos.z + 0.03,
    );
    // 4 gleaming brass vertical pins
    for (let p = 0; p < 4; p += 1) {
      const pin = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8)),
        matGold,
      );
      pin.rotation.x = Math.PI / 2;
      pin.position.set(cpuFanPos.x - 0.105 + p * 0.07, cpuFanPos.y, cpuFanPos.z + 0.07);
      fanHeaderGroup.add(pin);
    }

    if (cooler) {
      const plugPos = state.cables.cpuFanConnected
        ? new THREE.Vector3(cpuFanPos.x, cpuFanPos.y, cpuFanPos.z + 0.1)
        : new THREE.Vector3(cpuFanPos.x + 0.24, cpuFanPos.y + 0.12, cpuFanPos.z + 0.34);

      addBox(
        fanHeaderGroup,
        0.32,
        0.13,
        0.14,
        matPlugDark,
        plugPos.x,
        plugPos.y,
        plugPos.z,
      );

      // 3-wire curved PWM fan cable from cooler frame to plug
      const wireColors = [matWireBlack, matWireYellow, matWireBlue];
      wireColors.forEach((wMat, wi) => {
        const dy = (wi - 1) * 0.025;
        const wire = createTube(
          [
            new THREE.Vector3(coolerWireOrigin.x, coolerWireOrigin.y + dy, coolerWireOrigin.z),
            new THREE.Vector3(
              (coolerWireOrigin.x + plugPos.x) / 2,
              Math.max(coolerWireOrigin.y, plugPos.y) + 0.14 + dy,
              (coolerWireOrigin.z + plugPos.z) / 2 + 0.08,
            ),
            new THREE.Vector3(plugPos.x, plugPos.y + dy, plugPos.z + 0.06),
          ],
          0.011,
          wMat,
          trackGeom,
        );
        fanHeaderGroup.add(wire);
      });

      const fanAction: RigAction = { type: 'TOGGLE_CPU_FAN' };
      const fanTooltip = state.cables.cpuFanConnected
        ? 'CPU_FAN 4-pin (подключён) — нажмите, чтобы отсоединить вентилятор'
        : 'CPU_FAN 4-pin (отключён) — нажмите, чтобы подключить кулер CPU';
      addBox(
        fanHeaderGroup,
        0.56,
        0.3,
        0.46,
        matHitProxy,
        (cpuFanPos.x + plugPos.x) / 2,
        (cpuFanPos.y + plugPos.y) / 2,
        (cpuFanPos.z + plugPos.z) / 2,
      );
      tagInteractive(fanHeaderGroup, 'svg-cpu-fan-plug', fanAction, undefined, fanTooltip);
      interactiveMeshes.push(fanHeaderGroup);

      hotspots.push({
        id: 'cpu-fan-plug',
        testId: 'svg-cpu-fan-plug',
        label: MOTHERBOARD_PORT_LABELS.cpuFan4Pin.label,
        ariaLabel: 'Разъём вентилятора CPU_FAN 4-pin — нажмите для подключения или снятия',
        tooltipRu: fanTooltip,
        worldPos: new THREE.Vector3(-0.34, 1.98, -0.42),
        anchorWorldPos: plugPos.clone(),
        action: fanAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(state.cables.cpuFanConnected),
        },
      });
    }
  }

  // DIMM RAM Slots & Installed Sticks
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

    const startX = slotCount === 2 ? 0.06 : -0.06;
    const stepX = slotCount === 2 ? 0.26 : 0.175;

    for (let idx = 0; idx < slotCount; idx += 1) {
      const sx = startX + idx * stepX;
      const stick = state.ramSticks.find((s) => s.slotIndex === idx);
      const spec = stick ? getRamById(stick.ramId) : undefined;
      // Spoiler-free: in overview, NEVER tilt or open latch!
      const showUnseated = zone === 'cpu_ram' && Boolean(stick && !stick.seated);

      const slotGroup = new THREE.Group();
      slotGroup.position.set(sx, 1.0, -0.61);
      dimmGroup.add(slotGroup);

      // Black DIMM slot housing with dark recessed channel
      addBox(slotGroup, 0.078, 1.16, 0.11, matPlasticBlack, 0, 0, 0.02);
      // Key divider notch inside slot
      addBox(slotGroup, 0.082, 0.05, 0.12, matCaseTrim, 0, -0.06, 0.025);

      // Bottom white hinged retention latch (closed)
      addBox(slotGroup, 0.084, 0.1, 0.145, matLatchIvory, 0, -0.61, 0.04);

      // Top white hinged retention latch — swings wide open when unseated in cpu_ram close-up!
      const topLatchPivot = new THREE.Group();
      topLatchPivot.position.set(0, 0.58, showUnseated ? 0.04 : 0.02);
      topLatchPivot.rotation.x = showUnseated ? -1.18 : 0;
      addBox(topLatchPivot, 0.09, 0.125, 0.165, matLatchIvory, 0, 0.055, 0.03);
      // Sculpted top thumb tab lip
      addBox(topLatchPivot, 0.092, 0.036, 0.06, matLatchIvory, 0, 0.115, 0.095);
      slotGroup.add(topLatchPivot);

      if (stick && spec) {
        // Pivot around bottom end of RAM stick so unseated stick lifts & tilts unmistakably outward!
        const stickPivot = new THREE.Group();
        stickPivot.position.set(
          0,
          showUnseated ? -0.45 : -0.52,
          showUnseated ? 0.2 : 0.04,
        );
        stickPivot.rotation.x = showUnseated ? 0.34 : 0;
        slotGroup.add(stickPivot);

        // Realistic segmented gleaming gold contact fingers wrapping both faces along -Z insertion edge!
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
        // Dark green/charcoal RAM PCB body
        addBox(stickPivot, 0.038, 1.08, 0.34, matRamPcb, 0, 0.52, 0.25);
        // 8 black DRAM IC chips on facing side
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
        // Brushed metallic heatspreader spine along top edge
        addBox(stickPivot, 0.048, 1.08, 0.058, matDarkHeatsink, 0, 0.52, 0.425);
        addBox(stickPivot, 0.05, 1.06, 0.018, matBrushedAlum, 0, 0.52, 0.455);

        if (zone === 'cpu_ram') {
          const ramAction: RigAction = {
            type: 'TOGGLE_RAM_SEATED',
            slotIndex: idx,
          };
          const ramTooltip = stick.seated
            ? `${slotNames[idx]} (${spec.capacityGb} ГБ, защёлкнут) — нажмите, чтобы освободить модуль`
            : `${slotNames[idx]} (${spec.capacityGb} ГБ, не дожат) — нажмите, чтобы защёлкнуть в слот`;
          tagInteractive(slotGroup, `svg-ram-slot-${idx}`, ramAction, undefined, ramTooltip);
          interactiveMeshes.push(slotGroup);

          // Place label cleanly BELOW the bottom DIMM latches with leader line up to stick!
          hotspots.push({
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
              showUnseated ? 1.44 : 1.0,
              showUnseated ? -0.22 : -0.34,
            ),
            action: ramAction,
            kind: 'connector',
            stateAttr: {
              name: 'data-seated',
              value: String(stick.seated),
            },
          });
        }
      }
    }

    if (isOverview) {
      tagInteractive(dimmGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
      interactiveMeshes.push(dimmGroup);
    }
  }

  // ==================== 4. POWER HEADERS (ATX 24-PIN, EPS 8-PIN) & F_PANEL ====================
  const powerGroup = new THREE.Group();
  root.add(powerGroup);
  const powerZoneAction: RigAction = {
    type: 'SET_ZOOM_ZONE',
    zone: 'power_panel',
  };

  if (mb) {
    // 4a. CPU_PWR1 (4+4 pin EPS 12V) at top-right of CPU VRM
    const epsPos = new THREE.Vector3(-0.18, 1.66, -0.61);
    const epsGroup = new THREE.Group();
    powerGroup.add(epsGroup);
    addBox(epsGroup, 0.42, 0.18, 0.12, matPlasticBlack, epsPos.x, epsPos.y, epsPos.z + 0.02);

    if (zone === 'power_panel') {
      // Exposed 8 brass pins inside 2x4 EPS housing (only shown when actively inspecting power_panel!)
      for (let col = 0; col < 4; col += 1) {
        for (let row = 0; row < 2; row += 1) {
          const pin = new THREE.Mesh(
            trackGeom(new THREE.BoxGeometry(0.032, 0.032, 0.1)),
            matGold,
          );
          pin.position.set(
            epsPos.x - 0.135 + col * 0.09,
            epsPos.y - 0.036 + row * 0.072,
            epsPos.z + 0.06,
          );
          epsGroup.add(pin);
        }
      }
      const epsPlugPos = state.cables.epsCpuPower
        ? new THREE.Vector3(epsPos.x, epsPos.y, epsPos.z + 0.12)
        : new THREE.Vector3(epsPos.x + 0.44, epsPos.y + 0.08, epsPos.z + 0.36);

      addBox(
        epsGroup,
        0.4,
        0.18,
        0.18,
        matPlugDark,
        epsPlugPos.x,
        epsPlugPos.y,
        epsPlugPos.z,
      );
      // Molded 4+4 split seam & side retention locking clip on EPS plug
      addBox(
        epsGroup,
        0.016,
        0.19,
        0.185,
        matCaseTrim,
        epsPlugPos.x,
        epsPlugPos.y,
        epsPlugPos.z,
      );
      addBox(
        epsGroup,
        0.14,
        0.04,
        0.16,
        matCaseTrim,
        epsPlugPos.x,
        epsPlugPos.y + 0.1,
        epsPlugPos.z - 0.01,
      );
      // Yellow (+12V) & Black (GND) 4+4 wire bundle routing toward top grommet
      [
        { dy: 0.04, mat: matWireYellow },
        { dy: 0.01, mat: matWireYellow },
        { dy: -0.02, mat: matWireBlack },
        { dy: -0.05, mat: matWireBlack },
      ].forEach((w) => {
        const tube = createTube(
          [
            new THREE.Vector3(epsPlugPos.x + 0.04, epsPlugPos.y + w.dy, epsPlugPos.z + 0.06),
            new THREE.Vector3(epsPlugPos.x + 0.45, epsPlugPos.y + 0.1 + w.dy, epsPlugPos.z + 0.16),
            new THREE.Vector3(1.04, 1.52 + w.dy, -0.78),
          ],
          0.017,
          w.mat,
          trackGeom,
        );
        epsGroup.add(tube);
      });

      const epsAction: RigAction = { type: 'TOGGLE_EPS_CPU' };
      const epsTooltip = state.cables.epsCpuPower
        ? 'CPU_PWR1 8-pin (подключён) — нажмите, чтобы отключить питание CPU'
        : 'CPU_PWR1 8-pin (отключён) — нажмите, чтобы подключить 4+4 EPS';
      addBox(
        epsGroup,
        0.56,
        0.32,
        0.38,
        matHitProxy,
        epsPos.x,
        epsPos.y,
        epsPos.z + 0.08,
      );
      addBox(
        epsGroup,
        0.52,
        0.3,
        0.34,
        matHitProxy,
        epsPlugPos.x,
        epsPlugPos.y,
        epsPlugPos.z,
      );
      tagInteractive(epsGroup, 'svg-eps-cpu-plug', epsAction, undefined, epsTooltip);
      interactiveMeshes.push(epsGroup);

      hotspots.push({
        id: 'eps-cpu-plug',
        testId: 'svg-eps-cpu-plug',
        label: MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.label,
        sublabel: MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.sublabel,
        ariaLabel: 'Разъём питания процессора CPU_PWR1 8-pin (4+4 EPS) — нажмите для подключения или снятия',
        tooltipRu: epsTooltip,
        worldPos: new THREE.Vector3(-0.74, 1.98, -0.45),
        anchorWorldPos: epsPlugPos.clone(),
        action: epsAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(state.cables.epsCpuPower),
        },
      });
    }

    // 4b. ATX_PWR1 (24-pin main motherboard power) along right board edge
    const atxPos = new THREE.Vector3(0.76, 0.56, -0.61);
    const atxGroup = new THREE.Group();
    powerGroup.add(atxGroup);
    addBox(atxGroup, 0.2, 0.96, 0.14, matPlasticBlack, atxPos.x, atxPos.y, atxPos.z + 0.03);
    // Socket side latch catch
    addBox(atxGroup, 0.03, 0.22, 0.12, matCaseTrim, atxPos.x + 0.11, atxPos.y, atxPos.z + 0.03);

    if (zone === 'power_panel') {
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
          atxGroup.add(pin);
        }
      }
      const atxPlugPos = state.cables.atx24Pin
        ? new THREE.Vector3(atxPos.x, atxPos.y, atxPos.z + 0.14)
        : new THREE.Vector3(atxPos.x + 0.36, atxPos.y, atxPos.z + 0.4);

      addBox(
        atxGroup,
        0.2,
        0.94,
        0.2,
        matPlugDark,
        atxPlugPos.x,
        atxPlugPos.y,
        atxPlugPos.z,
      );
      // 20+4 split seam, side retention latch lever & molded cable comb
      addBox(
        atxGroup,
        0.21,
        0.02,
        0.21,
        matCaseTrim,
        atxPlugPos.x,
        atxPlugPos.y - 0.3,
        atxPlugPos.z,
      );
      addBox(
        atxGroup,
        0.04,
        0.24,
        0.16,
        matCaseTrim,
        atxPlugPos.x + 0.115,
        atxPlugPos.y,
        atxPlugPos.z - 0.01,
      );
      addBox(
        atxGroup,
        0.06,
        0.84,
        0.06,
        matCaseTrim,
        atxPlugPos.x + 0.32,
        atxPlugPos.y,
        atxPlugPos.z + 0.19,
      );
      // Iconic multi-colored ATX 24-pin wire ribbon curving into right cable grommet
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
      atxWires.forEach((wMat, idx) => {
        const wy = atxPlugPos.y - 0.36 + idx * 0.09;
        const tube = createTube(
          [
            new THREE.Vector3(atxPlugPos.x, wy, atxPlugPos.z + 0.08),
            new THREE.Vector3(atxPlugPos.x + 0.36, wy, atxPlugPos.z + 0.22),
            new THREE.Vector3(1.12, 0.46 + (idx - 4) * 0.04, -0.78),
          ],
          0.018,
          wMat,
          trackGeom,
        );
        atxGroup.add(tube);
      });

      const atxAction: RigAction = { type: 'TOGGLE_ATX_24PIN' };
      const atxTooltip = state.cables.atx24Pin
        ? 'ATX_PWR1 24-pin (подключён) — нажмите, чтобы отсоединить основное питание платы'
        : 'ATX_PWR1 24-pin (отключён) — нажмите, чтобы подключить 24-pin к плате';
      addBox(
        atxGroup,
        0.34,
        1.06,
        0.32,
        matHitProxy,
        atxPos.x,
        atxPos.y,
        atxPos.z + 0.08,
      );
      addBox(
        atxGroup,
        0.34,
        1.04,
        0.34,
        matHitProxy,
        atxPlugPos.x,
        atxPlugPos.y,
        atxPlugPos.z,
      );
      tagInteractive(atxGroup, 'svg-atx-24pin-plug', atxAction, undefined, atxTooltip);
      interactiveMeshes.push(atxGroup);

      hotspots.push({
        id: 'atx-24pin-plug',
        testId: 'svg-atx-24pin-plug',
        label: MOTHERBOARD_PORT_LABELS.atx24Pin.label,
        ariaLabel: 'Основной разъём питания материнской платы ATX_PWR1 24-pin — нажмите для подключения или снятия',
        tooltipRu: atxTooltip,
        worldPos: new THREE.Vector3(1.56, 0.88, -0.35),
        anchorWorldPos: atxPlugPos.clone(),
        action: atxAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(state.cables.atx24Pin),
        },
      });
    }

    // 4c. JFP1 / F_PANEL (9-pin Intel header) at lower-right of motherboard
    const fpPos = new THREE.Vector3(0.32, -0.78, -0.61);
    const fpGroup = new THREE.Group();
    powerGroup.add(fpGroup);

    // Header base block
    addBox(fpGroup, 0.72, 0.26, 0.08, matPlasticBlack, fpPos.x, fpPos.y, fpPos.z + 0.01);

    if (zone === 'power_panel') {
      // Subtle color-coded base strips under pins (Green PWR_LED, Blue PWR_SW, Orange HDD_LED, Red RESET_SW)
      addBox(fpGroup, 0.24, 0.09, 0.02, matWireGreen, fpPos.x - 0.195, fpPos.y + 0.055, fpPos.z + 0.045);
      addBox(fpGroup, 0.24, 0.09, 0.02, matWireBlue, fpPos.x + 0.065, fpPos.y + 0.055, fpPos.z + 0.045);
      addBox(fpGroup, 0.24, 0.09, 0.02, matWireOrange, fpPos.x - 0.195, fpPos.y - 0.055, fpPos.z + 0.045);
      addBox(fpGroup, 0.24, 0.09, 0.02, matWireRed, fpPos.x + 0.065, fpPos.y - 0.055, fpPos.z + 0.045);
      // 9 gleaming brass vertical pins (top: pins 2,4,6,8 + missing #10 key; bottom: 1,3,5,7,9)
      for (let col = 0; col < 5; col += 1) {
        const px = fpPos.x - 0.26 + col * 0.13;
        const botPin = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 8)),
          matGold,
        );
        botPin.rotation.x = Math.PI / 2;
        botPin.position.set(px, fpPos.y - 0.055, fpPos.z + 0.08);
        fpGroup.add(botPin);

        if (col < 4) {
          const topPin = new THREE.Mesh(
            trackGeom(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 8)),
            matGold,
          );
          topPin.rotation.x = Math.PI / 2;
          topPin.position.set(px, fpPos.y + 0.055, fpPos.z + 0.08);
          fpGroup.add(topPin);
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
        fpGroup.add(dpMesh);
      }

      // Clickable PWR_SW 2-pin DuPont plug (over pins 6 & 8 OR lifted clearly upward/forward!)
      const pwrSwGroup = new THREE.Group();
      fpGroup.add(pwrSwGroup);
      const swPos = state.cables.frontPanelPowerSw
        ? new THREE.Vector3(fpPos.x + 0.065, fpPos.y + 0.055, fpPos.z + 0.12)
        : new THREE.Vector3(fpPos.x + 0.08, fpPos.y + 0.28, fpPos.z + 0.36);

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
      swMesh.position.copy(swPos);
      pwrSwGroup.add(swMesh);

      // Blue + white twisted front-panel wires leading off toward case front button
      const blueWire = createTube(
        [
          new THREE.Vector3(swPos.x + 0.04, swPos.y + 0.015, swPos.z + 0.08),
          new THREE.Vector3(swPos.x + 0.35, swPos.y - 0.04, swPos.z + 0.18),
          new THREE.Vector3(1.04, -0.68, -0.78),
        ],
        0.014,
        matWireBlue,
        trackGeom,
      );
      const whiteWire = createTube(
        [
          new THREE.Vector3(swPos.x - 0.03, swPos.y - 0.015, swPos.z + 0.08),
          new THREE.Vector3(swPos.x + 0.32, swPos.y - 0.08, swPos.z + 0.18),
          new THREE.Vector3(1.04, -0.74, -0.78),
        ],
        0.014,
        matWireWhite,
        trackGeom,
      );
      pwrSwGroup.add(blueWire, whiteWire);

      // Tag the entire F_PANEL header + pins + POWER SW plug so clicking either the empty pins 6-8 OR the floating plug works!
      const fpAction: RigAction = { type: 'TOGGLE_FPANEL_POWER_SW' };
      const fpTooltip = state.cables.frontPanelPowerSw
        ? 'JFP1 · PWR_SW (пины 6-8, подключён) — нажмите, чтобы снять фишку кнопки питания'
        : 'JFP1 · PWR_SW (пины 6-8, снят) — нажмите, чтобы надеть фишку на контакты 6-8';
      addBox(fpGroup, 0.84, 0.36, 0.28, matHitProxy, fpPos.x, fpPos.y, fpPos.z + 0.08);
      addBox(pwrSwGroup, 0.36, 0.22, 0.28, matHitProxy, swPos.x, swPos.y, swPos.z);
      tagInteractive(fpGroup, 'svg-fpanel-pwr-plug', fpAction, undefined, fpTooltip);
      interactiveMeshes.push(fpGroup);

      const jfp1Legend = getJfp1PinoutLegend();
      hotspots.push({
        id: 'fpanel-pwr-plug',
        testId: 'svg-fpanel-pwr-plug',
        label: jfp1Legend.title,
        sublabel: 'PWR_SW (пины 6-8)',
        ariaLabel: 'Фишка кнопки питания POWER SW на колодке JFP1 / F_PANEL (пины 6 и 8) — нажмите для подключения или снятия',
        tooltipRu: fpTooltip,
        // Offset cleanly to the right open margin so JFP1 and BAT1 CR2032 occupy clean opposite quadrants!
        worldPos: new THREE.Vector3(1.38, -0.78, -0.35),
        anchorWorldPos: swPos.clone(),
        action: fpAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(state.cables.frontPanelPowerSw),
        },
      });
    }

    if (isOverview) {
      tagInteractive(powerGroup, 'case-node-power-panel', powerZoneAction, 'power_panel');
      interactiveMeshes.push(powerGroup);
    }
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

    const showGpuUnseated = zone === 'gpu_pcie' && Boolean(gpu && !state.gpuSeated);

    // Right hinged white PCIe retention latch (swings wide open when GPU unseated in close-up!)
    const pcieLatchPivot = new THREE.Group();
    pcieLatchPivot.position.set(-0.16, pcieY, -0.59);
    pcieLatchPivot.rotation.y = showGpuUnseated ? 0.98 : 0;
    addBox(pcieLatchPivot, 0.15, 0.17, 0.18, matLatchIvory, 0.06, 0, 0.06);
    pcieSlot.add(pcieLatchPivot);

    if (gpu) {
      const gpuPivot = new THREE.Group();
      // Pivot around rear bracket screw end (x = -2.08) so unseated GPU lifts & tilts unmistakably exposing gleaming gold PCIe x16 edge fingers!
      gpuPivot.position.set(
        -2.08,
        showGpuUnseated ? pcieY + 0.18 : pcieY,
        showGpuUnseated ? -0.18 : -0.55,
      );
      gpuPivot.rotation.y = showGpuUnseated ? -0.16 : 0;
      gpuPivot.rotation.z = showGpuUnseated ? 0.12 : 0;
      gpuPivot.rotation.x = showGpuUnseated ? -0.14 : 0;
      gpuGroup.add(gpuPivot);

      // Prominent segmented gleaming gold PCIe x16 edge connector along -Z back/bottom edge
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
        trackGeom(new THREE.BoxGeometry(0.36, 0.15, 0.32)),
        [
          matGold,
          matGold,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
        ],
      );
      pcieEdgeShort.position.set(0.5, -0.14, -0.04);
      gpuPivot.add(pcieEdgeShort);

      const pcieEdgeLong = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(1.12, 0.15, 0.32)),
        [
          matGold,
          matGold,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
          matPcieGoldFace,
        ],
      );
      pcieEdgeLong.position.set(1.32, -0.14, -0.04);
      gpuPivot.add(pcieEdgeLong);

      // Silver steel rear PCIe I/O expansion bracket + retaining thumbscrew
      addBox(gpuPivot, 0.05, 0.44, 0.92, matBrushedAlum, 0.0, -0.1, 0.46);
      const gpuScrew = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 12)),
        matChrome,
      );
      gpuScrew.rotation.z = Math.PI / 2;
      gpuScrew.position.set(-0.04, 0.06, 0.84);
      gpuPivot.add(gpuScrew);

      // Dark anodized top backplate with subtle airflow vent strips
      addBox(gpuPivot, 2.26, 0.05, 0.94, matDarkHeatsink, 1.15, 0.09, 0.54);
      for (let gv = 0; gv < 4; gv += 1) {
        addBox(gpuPivot, 0.14, 0.055, 0.44, matPlasticBlack, 1.56 + gv * 0.16, 0.095, 0.54);
      }
      // Main graphite shroud body with PCIe 6+2 pin silkscreen next to 8-pin receptacle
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
        trackGeom(new THREE.BoxGeometry(2.26, 0.32, 0.92)),
        [
          matCaseOuter,
          matCaseOuter,
          matDarkHeatsink,
          matPlasticBlack,
          gpuSideMat,
          matCaseOuter,
        ],
      );
      gpuShroud.position.set(1.15, -0.09, 0.54);
      gpuPivot.add(gpuShroud);

      // Dual Axial Fans mounted on lower intake shroud (-Y face)
      for (const fx of [0.68, 1.56]) {
        const ring = new THREE.Mesh(
          trackGeom(new THREE.TorusGeometry(0.34, 0.03, 8, 24)),
          matCaseTrim,
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(fx, -0.26, 0.54);
        gpuPivot.add(ring);

        const gRotor = new THREE.Group();
        gRotor.position.set(fx, -0.26, 0.54);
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

      // External PCIe 6+2 / 8-pin Power Receptacle & Cable (ONLY in gpu_pcie close-up!)
      let gpuPowerReceptacleGroup: THREE.Group | null = null;
      const gpuPowerAction: RigAction = { type: 'TOGGLE_GPU_POWER' };

      if (zone === 'gpu_pcie' && gpuNeedsPower) {
        // Dedicated child group so clicking the empty 8-pin socket directly on the GPU connects power instead of unseating the GPU!
        gpuPowerReceptacleGroup = new THREE.Group();
        gpuPivot.add(gpuPowerReceptacleGroup);

        const recX = 1.92;
        const recY = 0.02;
        const recZ = 1.01;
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

        // Compute exact rotated world position of the GPU's PCIe 8-pin receptacle so a connected plug NEVER detaches on tilt!
        gpuPivot.updateMatrixWorld(true);
        const recWorld = new THREE.Vector3(recX, recY, recZ).applyMatrix4(
          gpuPivot.matrixWorld,
        );
        const recOutDir = new THREE.Vector3(0, 0, 1)
          .applyQuaternion(gpuPivot.quaternion)
          .normalize();
        const plugWorld = state.cables.gpuPowerConnected
          ? recWorld.clone().addScaledVector(recOutDir, 0.09)
          : recWorld
              .clone()
              .addScaledVector(recOutDir, 0.42)
              .add(new THREE.Vector3(0.32, -0.1, 0));

        const pcieCableGroup = new THREE.Group();
        gpuGroup.add(pcieCableGroup);
        const plugBox = addBox(
          pcieCableGroup,
          0.32,
          0.16,
          0.18,
          matPlugDark,
          plugWorld.x,
          plugWorld.y,
          plugWorld.z,
        );
        if (state.cables.gpuPowerConnected) {
          plugBox.quaternion.copy(gpuPivot.quaternion);
        }

        // Yellow + Black braided PCIe 6+2 power harness looping neatly down into PSU shroud
        [
          { dx: -0.09, mat: matWireYellow },
          { dx: -0.03, mat: matWireBlack },
          { dx: 0.03, mat: matWireYellow },
          { dx: 0.09, mat: matWireBlack },
        ].forEach((w) => {
          const tube = createTube(
            [
              new THREE.Vector3(plugWorld.x + w.dx, plugWorld.y, plugWorld.z + 0.08),
              new THREE.Vector3(plugWorld.x + 0.16 + w.dx, plugWorld.y - 0.38, plugWorld.z + 0.24),
              new THREE.Vector3(0.42 + w.dx * 0.7, -1.22, 0.35),
            ],
            0.017,
            w.mat,
            trackGeom,
          );
          pcieCableGroup.add(tube);
        });

        const gpuPowerTooltip = state.cables.gpuPowerConnected
          ? 'PCIe 6+2 pin (подключён) — нажмите, чтобы отключить доп. питание GPU'
          : 'PCIe 6+2 pin (отключён) — нажмите, чтобы подключить доп. питание GPU';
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
        addBox(
          pcieCableGroup,
          0.46,
          0.28,
          0.3,
          matHitProxy,
          plugWorld.x,
          plugWorld.y,
          plugWorld.z,
        );
        tagInteractive(
          pcieCableGroup,
          'svg-gpu-power-plug',
          gpuPowerAction,
          undefined,
          gpuPowerTooltip,
        );
        interactiveMeshes.push(pcieCableGroup);

        hotspots.push({
          id: 'gpu-power-plug',
          testId: 'svg-gpu-power-plug',
          label: GPU_PORT_LABELS.pcie6Plus2.label,
          sublabel: GPU_PORT_LABELS.pcie6Plus2.sublabel,
          ariaLabel: 'Кабель дополнительного питания видеокарты PCIe 6+2 pin — нажмите для подключения или снятия',
          tooltipRu: gpuPowerTooltip,
          worldPos: new THREE.Vector3(
            plugWorld.x + 0.54,
            plugWorld.y - 0.24,
            plugWorld.z + 0.1,
          ),
          anchorWorldPos: plugWorld.clone(),
          action: gpuPowerAction,
          kind: 'connector',
          stateAttr: {
            name: 'data-connected',
            value: String(state.cables.gpuPowerConnected),
          },
        });
      }

      if (zone === 'gpu_pcie') {
        const seatAction: RigAction = { type: 'TOGGLE_GPU_SEATED' };
        const seatTooltip = state.gpuSeated
          ? 'Видеокарта в слоте PCIe x16 (защёлкнута) — нажмите, чтобы приподнять из слота'
          : 'Видеокарта в слоте PCIe x16 (не дожата) — нажмите, чтобы плотно защёлкнуть';
        const gpuPowerTooltip = state.cables.gpuPowerConnected
          ? 'PCIe 6+2 pin (подключён) — нажмите, чтобы отключить доп. питание GPU'
          : 'PCIe 6+2 pin (отключён) — нажмите, чтобы подключить доп. питание GPU';
        tagInteractive(gpuPivot, 'svg-gpu-seat', seatAction, undefined, seatTooltip);
        tagInteractive(pcieLatchPivot, 'svg-gpu-seat', seatAction, undefined, seatTooltip);
        // Re-tag the 8-pin receptacle AFTER gpuPivot so direct clicks on the GPU's empty power socket trigger TOGGLE_GPU_POWER!
        if (gpuPowerReceptacleGroup) {
          tagInteractive(
            gpuPowerReceptacleGroup,
            'svg-gpu-power-plug',
            gpuPowerAction,
            undefined,
            gpuPowerTooltip,
          );
          interactiveMeshes.push(gpuPowerReceptacleGroup);
        }
        interactiveMeshes.push(gpuPivot, pcieLatchPivot);

        hotspots.push({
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
            value: String(state.gpuSeated),
          },
        });
      }
    }

    if (isOverview) {
      tagInteractive(gpuGroup, 'case-node-gpu-pcie', gpuZoneAction, 'gpu_pcie');
      interactiveMeshes.push(gpuGroup);
    }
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
    const tray = addBox(
      storageGroup,
      0.94,
      0.036,
      1.12,
      matCaseTrim,
      1.64,
      by - 0.138,
      -0.06,
    );
    if (isOverview) {
      tagInteractive(tray, 'case-node-storage', storageZoneAction, 'storage');
      interactiveMeshes.push(tray);
    }
  }

  // Full drive-bay overview click hitbox so bare-mesh clicks anywhere inside the storage cage open storage
  if (isOverview) {
    const storageHitBox = addBox(
      storageGroup,
      1.04,
      2.76,
      1.16,
      matHitProxy,
      1.64,
      0.16,
      -0.06,
    );
    tagInteractive(storageHitBox, 'case-node-storage', storageZoneAction, 'storage');
    interactiveMeshes.push(storageHitBox);
  }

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
      // M.2 2280 NVMe mounted cleanly on lower-center motherboard PCB (zero overlap with chipset heatsink or CMOS battery, clearly visible in storage close-up!)
      const m2Y = -0.48 - m2RenderIdx * 0.22;
      m2RenderIdx += 1;
      const m2X = -0.02;

      const m2Group = new THREE.Group();
      storageGroup.add(m2Group);
      // M.2 M-Key socket + gold pins + realistic controller & NAND flash packages
      addBox(m2Group, 0.09, 0.19, 0.08, matPlasticBlack, m2X + 0.34, m2Y, -0.61);
      addBox(m2Group, 0.04, 0.14, 0.03, matGold, m2X + 0.3, m2Y, -0.585);
      // M.2 stick body (1:1 aspect ratio 0.68 × 0.16 = 4.25 -> 1088 × 256)
      const m2LabelTex = trackTex(
        createLabelTexture(
          drive.slotLabel,
          `${spec?.capacityGb ?? 0}GB NVMe`,
          '#1b2028',
          '#f8fafc',
          '#1f7a4c',
          1088,
          256,
        ),
      );
      const m2Mat = trackMat(
        new THREE.MeshStandardMaterial({ map: m2LabelTex, roughness: 0.45 }),
      );
      const stickMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.68, 0.16, 0.035)),
        [matPlugDark, matPlugDark, matPlugDark, matPlugDark, m2Mat, matPlugDark],
      );
      stickMesh.position.set(m2X, m2Y, -0.585);
      m2Group.add(stickMesh);
      // Silver NVMe controller chip + twin dark NAND packages
      addBox(m2Group, 0.1, 0.11, 0.015, matBrushedAlum, m2X + 0.16, m2Y, -0.562);
      addBox(m2Group, 0.15, 0.12, 0.015, matPlasticBlack, m2X - 0.04, m2Y, -0.562);
      addBox(m2Group, 0.15, 0.12, 0.015, matPlasticBlack, m2X - 0.22, m2Y, -0.562);
      // Retaining standoff screw on left
      const screw = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.038, 0.038, 0.055, 12)),
        matChrome,
      );
      screw.rotation.x = Math.PI / 2;
      screw.position.set(m2X - 0.34, m2Y, -0.578);
      m2Group.add(screw);

      if (isOverview) {
        tagInteractive(m2Group, 'case-node-storage', storageZoneAction, 'storage');
        interactiveMeshes.push(m2Group);
      }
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

    const driveUnit = new THREE.Group();
    driveUnit.position.set(1.62, driveCenterY, -0.05);
    // Slight angle toward open side so L-keyed 7-pin/15-pin connector edge faces cleanly toward viewer!
    driveUnit.rotation.y = -0.34;
    storageGroup.add(driveUnit);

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

    // Physical SATA Data (7-pin) & SATA Power (15-pin) Cables ONLY in storage close-up!
    if (zone === 'storage') {
      const driveMatrix = new THREE.Matrix4().compose(
        driveUnit.position,
        driveUnit.quaternion,
        driveUnit.scale,
      );
      const invDriveMatrix = driveMatrix.clone().invert();
      const portEdgeX = -halfDriveW - 0.01;
      const bladeEdgeX = -halfDriveW - 0.03;

      // 1) Upper/Front Narrow 7-pin L-Keyed SATA Data Port (z = +0.22)
      const dataGroup = new THREE.Group();
      driveUnit.add(dataGroup);
      // Black plastic L-shroud + gleaming 7-pin gold contact blade
      addBox(dataGroup, 0.07, 0.075, 0.19, matPlasticBlack, portEdgeX, 0, 0.22);
      addBox(dataGroup, 0.095, 0.032, 0.14, matGold, bladeEdgeX, 0, 0.22);
      // L-key vertical alignment tab
      addBox(dataGroup, 0.095, 0.055, 0.022, matGold, bladeEdgeX, 0.012, 0.29);

      const dataPlugX = drive.sataDataConnected
        ? -halfDriveW - 0.07
        : -halfDriveW - 0.42;
      addBox(dataGroup, 0.17, 0.09, 0.21, matPlugDark, dataPlugX, 0, 0.22);
      // Gleaming silver spring-steel locking clip on SATA Data plug
      addBox(dataGroup, 0.08, 0.1, 0.09, matChrome, dataPlugX + 0.02, 0.012, 0.22);

      // Vivid red flat SATA Data ribbon cable curving cleanly into its own motherboard SATA1..4 header port!
      const mbSataTargetLocal = new THREE.Vector3(
        0.91,
        -0.28 - (currentSataOrder % 4) * 0.12,
        -0.59,
      ).applyMatrix4(invDriveMatrix);
      const redCable = createTube(
        [
          new THREE.Vector3(dataPlugX - 0.06, 0, 0.22),
          new THREE.Vector3(dataPlugX - 0.34, -0.02, 0.12),
          new THREE.Vector3(
            (dataPlugX - 0.34 + mbSataTargetLocal.x) * 0.5,
            (mbSataTargetLocal.y - 0.04) * 0.5,
            mbSataTargetLocal.z * 0.55,
          ),
          mbSataTargetLocal,
        ],
        0.022,
        matWireRed,
        trackGeom,
      );
      dataGroup.add(redCable);

      const dataAction: RigAction = {
        type: 'TOGGLE_SATA_DATA',
        instanceId: drive.instanceId,
      };
      const dataTooltip = drive.sataDataConnected
        ? `${drive.slotLabel} · 7-pin SATA Data (подключён) — нажмите, чтобы отключить шлейф`
        : `${drive.slotLabel} · 7-pin SATA Data (отключён) — нажмите, чтобы подключить шлейф`;
      addBox(
        dataGroup,
        0.56,
        0.22,
        0.28,
        matHitProxy,
        (dataPlugX + portEdgeX) / 2,
        0,
        0.22,
      );
      tagInteractive(
        dataGroup,
        `svg-sata-data-${drive.instanceId}`,
        dataAction,
        undefined,
        dataTooltip,
      );
      interactiveMeshes.push(dataGroup);

      const dataAnchorWorld = new THREE.Vector3(
        dataPlugX,
        0.01,
        0.22,
      ).applyMatrix4(driveMatrix);
      // Clean shelf-aligned world pin position so Data & Power pins sit neatly beside each drive with zero bunching!
      const dataWorldPos = new THREE.Vector3(0.56, driveCenterY + 0.16, 0.14);
      const drivePinLabels = getStorageDrivePinLabels(drive.slotLabel);
      hotspots.push({
        id: `sata-data-${drive.instanceId}`,
        testId: `svg-sata-data-${drive.instanceId}`,
        label: drivePinLabels.dataLabel,
        sublabel: drivePinLabels.dataSublabel,
        ariaLabel: drivePinLabels.dataAriaLabel,
        tooltipRu: dataTooltip,
        worldPos: dataWorldPos,
        anchorWorldPos: dataAnchorWorld,
        action: dataAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(drive.sataDataConnected),
        },
      });

      // 2) Lower/Rear Wide 15-pin L-Keyed SATA Power Port (z = -0.14)
      const pwrGroup = new THREE.Group();
      driveUnit.add(pwrGroup);
      addBox(pwrGroup, 0.07, 0.08, 0.35, matPlasticBlack, portEdgeX, 0, -0.14);
      addBox(pwrGroup, 0.095, 0.032, 0.29, matGold, bladeEdgeX, 0, -0.14);
      // L-key vertical alignment tab
      addBox(pwrGroup, 0.095, 0.055, 0.024, matGold, bladeEdgeX, 0.012, -0.28);

      const pwrPlugX = drive.sataPowerConnected
        ? -halfDriveW - 0.07
        : -halfDriveW - 0.42;
      addBox(pwrGroup, 0.17, 0.095, 0.37, matPlugDark, pwrPlugX, 0, -0.14);

      // Authentic 5-wire SATA Power harness routed neatly downward to PSU shroud pass-through
      const sataPwrWires = [
        matWireOrange,
        matWireBlack,
        matWireRed,
        matWireBlack,
        matWireYellow,
      ];
      const shroudExitLocal = new THREE.Vector3(1.06, -1.24, -0.34).applyMatrix4(
        invDriveMatrix,
      );
      sataPwrWires.forEach((wMat, wi) => {
        const dz = -0.26 + wi * 0.06;
        const tube = createTube(
          [
            new THREE.Vector3(pwrPlugX - 0.06, 0, dz),
            new THREE.Vector3(pwrPlugX - 0.28, -0.14, dz - 0.04),
            new THREE.Vector3(
              shroudExitLocal.x,
              shroudExitLocal.y,
              shroudExitLocal.z + (wi - 2) * 0.028,
            ),
          ],
          0.014,
          wMat,
          trackGeom,
        );
        pwrGroup.add(tube);
      });

      const pwrAction: RigAction = {
        type: 'TOGGLE_SATA_POWER',
        instanceId: drive.instanceId,
      };
      const pwrTooltip = drive.sataPowerConnected
        ? `${drive.slotLabel} · 15-pin SATA Power (подключён) — нажмите, чтобы отключить питание`
        : `${drive.slotLabel} · 15-pin SATA Power (отключён) — нажмите, чтобы подключить питание`;
      addBox(
        pwrGroup,
        0.56,
        0.22,
        0.44,
        matHitProxy,
        (pwrPlugX + portEdgeX) / 2,
        0,
        -0.14,
      );
      tagInteractive(
        pwrGroup,
        `svg-sata-power-${drive.instanceId}`,
        pwrAction,
        undefined,
        pwrTooltip,
      );
      interactiveMeshes.push(pwrGroup);

      const pwrAnchorWorld = new THREE.Vector3(
        pwrPlugX,
        0.0,
        -0.14,
      ).applyMatrix4(driveMatrix);
      const pwrWorldPos = new THREE.Vector3(0.46, driveCenterY - 0.14, -0.06);
      hotspots.push({
        id: `sata-power-${drive.instanceId}`,
        testId: `svg-sata-power-${drive.instanceId}`,
        label: drivePinLabels.powerLabel,
        sublabel: drivePinLabels.powerSublabel,
        ariaLabel: drivePinLabels.powerAriaLabel,
        tooltipRu: pwrTooltip,
        worldPos: pwrWorldPos,
        anchorWorldPos: pwrAnchorWorld,
        action: pwrAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(
            state.drives.find((d) => d.instanceId === drive.instanceId)
              ?.sataPowerConnected ?? false,
          ),
        },
      });
    }

    if (isOverview) {
      tagInteractive(driveUnit, 'case-node-storage', storageZoneAction, 'storage');
      interactiveMeshes.push(driveUnit);
    }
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

    if (isOverview) {
      tagInteractive(psuBox, 'case-node-psu-io', psuZoneAction, 'psu_io');
      interactiveMeshes.push(psuBox);
    }
  } else if (isOverview) {
    // Empty PSU bay silhouette clickable on Overview
    const emptyPsu = addBox(
      psuIoGroup,
      1.5,
      0.76,
      1.2,
      matCaseInner,
      -1.34,
      -1.75,
      -0.02,
    );
    tagInteractive(emptyPsu, 'case-node-psu-io', psuZoneAction, 'psu_io');
    interactiveMeshes.push(emptyPsu);
  }

  // REAL 3D REAR PANEL ON -X EXTERIOR WALL (x = -2.31), revealed when camera orbits to psu_io!
  const rearWall = new THREE.Group();
  rearWall.position.set(-2.31, 0, 0);
  psuIoGroup.add(rearWall);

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

    // BoxGeometry face 1 (-X) faces the exterior rear camera!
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
  const cableTarget = state.cables.monitorCable.target;
  const cablePort = state.cables.monitorCable.port;
  const activeCableRef: { pos: THREE.Vector3 | null; port: MonitorInput | null } = {
    pos: null,
    port: null,
  };

  moboPorts.slice(0, 2).forEach((port, idx) => {
    const py = 1.56 - idx * 0.42;
    const pz = -0.49;
    const isPlugged = cableTarget === 'mobo' && cablePort === port;
    const shortName = formatVideoPortLabel(port, true);

    const pGroup = new THREE.Group();
    rearWall.add(pGroup);
    buildRealisticRearVideoSocket(pGroup, port, -0.03, py, pz, 0.145, 0.235);

    if (isPlugged) {
      activeCableRef.pos = new THREE.Vector3(-2.36, py, pz);
      activeCableRef.port = port;
    }

    if (zone === 'psu_io') {
      addBox(pGroup, 0.22, 0.3, 0.32, matHitProxy, -0.05, py + 0.02, pz);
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
      tagInteractive(
        pGroup,
        `rear-mobo-port-${port}`,
        pAction,
        undefined,
        pTooltip,
      );
      interactiveMeshes.push(pGroup);
    }
  });

  // 3 Clickable USB-A Ports on Rear I/O shield (Keyboard USB 2.0, Mouse USB 2.0, Bootable USB 3.0)
  const usbSpecs: Array<{
    id: string;
    testId: string;
    label: string;
    sublabel: string;
    ariaLabel: string;
    tooltipConnected: string;
    tooltipDisconnected: string;
    y: number;
    pinY: number;
    connected: boolean;
    isFlashDrive?: boolean;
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
      y: 1.65,
      pinY: 1.68,
      connected: state.cables.usbKeyboardConnected,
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
      y: 1.32,
      pinY: 1.08,
      connected: state.cables.usbMouseConnected,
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
      y: 0.99,
      pinY: 0.48,
      connected: state.cables.bootableUsbConnected,
      isFlashDrive: true,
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

    // Show protruding rear USB connectors & flash drive ONLY in psu_io rear close-up
    if (zone === 'psu_io' && u.connected) {
      if (u.isFlashDrive) {
        // Authentic brushed-metal collar + cobalt-blue USB 3.0 flash drive body + glowing cyan activity LED!
        addBox(uGroup, 0.12, 0.1, 0.15, matChrome, -0.1, u.y, uz);
        addBox(uGroup, 0.36, 0.13, 0.19, matUsbBlue, -0.33, u.y, uz);
        addBox(uGroup, 0.045, 0.05, 0.07, matCyanLed, -0.51, u.y, uz);
      } else {
        // Molded black USB-A plug with strain-relief boot + peripheral cord curving away
        addBox(uGroup, 0.2, 0.115, 0.165, matPlugDark, -0.12, u.y, uz);
        addBox(uGroup, 0.08, 0.075, 0.1, matCaseTrim, -0.24, u.y, uz);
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
        uGroup.add(cord);
      }
    }

    if (zone === 'psu_io') {
      const uTooltip = u.connected ? u.tooltipConnected : u.tooltipDisconnected;
      addBox(
        uGroup,
        u.connected ? 0.42 : 0.22,
        0.22,
        0.27,
        matHitProxy,
        u.connected ? -0.18 : -0.05,
        u.y,
        uz,
      );
      tagInteractive(uGroup, u.testId, u.action, undefined, uTooltip);
      interactiveMeshes.push(uGroup);

      // Clean clickable margin pin on the right open workbench margin with leader line straight to USB socket!
      hotspots.push({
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
          value: String(u.connected),
        },
      });
    }
  }

  // Interactive Ethernet RJ-45 Port + Plugged Blue-Slate Cat6 Cable (spoiler-free neutral on overview!)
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
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 1.2,
      roughness: 0.25,
    }),
  );
  const matLinkAmberLed = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 1.1,
      roughness: 0.25,
    }),
  );

  const showEthPlugged = zone === 'psu_io' && state.cables.ethernetConnected;
  const ethGroup = new THREE.Group();
  rearWall.add(ethGroup);

  const rj45Tex = trackTex(createRj45PortFaceTexture(showEthPlugged));
  const rj45FaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rj45Tex,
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

  // Physical glowing green + amber Ethernet link/activity LED pips when plugged in psu_io
  addBox(
    ethGroup,
    0.09,
    0.028,
    0.036,
    showEthPlugged ? matLinkGreenLed : matCaseTrim,
    -0.035,
    0.822,
    -0.21,
  );
  addBox(
    ethGroup,
    0.09,
    0.028,
    0.036,
    showEthPlugged ? matLinkAmberLed : matCaseTrim,
    -0.035,
    0.822,
    -0.11,
  );

  if (showEthPlugged) {
    // Sculpted clear RJ-45 plug head + blue-slate Cat6 snagless boot + curved Ethernet cable!
    addBox(ethGroup, 0.11, 0.115, 0.135, matRj45Crystal, -0.09, 0.76, -0.16);
    addBox(ethGroup, 0.04, 0.04, 0.085, matGold, -0.06, 0.785, -0.16);
    addBox(ethGroup, 0.19, 0.125, 0.15, matCat6Blue, -0.22, 0.76, -0.16);
    addBox(ethGroup, 0.09, 0.08, 0.095, matCaseTrim, -0.34, 0.76, -0.16);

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
    ethGroup.add(ethCord);
  }

  if (zone === 'psu_io') {
    const ethAction: RigAction = { type: 'TOGGLE_ETHERNET' };
    const ethTooltip = state.cables.ethernetConnected
      ? 'Ethernet LAN RJ-45 (сетевой кабель подключён) — нажмите, чтобы отключить'
      : 'Ethernet LAN RJ-45 (кабель отключён) — нажмите, чтобы подключить сетевой кабель';
    addBox(
      ethGroup,
      showEthPlugged ? 0.44 : 0.24,
      0.24,
      0.28,
      matHitProxy,
      showEthPlugged ? -0.18 : -0.05,
      0.76,
      -0.16,
    );
    tagInteractive(ethGroup, 'svg-ethernet', ethAction, undefined, ethTooltip);
    interactiveMeshes.push(ethGroup);

    // Clean clickable margin pin on the right workbench margin monotonically ordered below USB Flash!
    hotspots.push({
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
        value: String(state.cables.ethernetConnected),
      },
    });
  }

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

    const visibleGpuOutputs = gpu.videoOutputs.slice(0, 2);
    visibleGpuOutputs.forEach((port, idx) => {
      const pz = getGpuBracketPortZ(idx, visibleGpuOutputs.length);
      const py = -0.13;
      const isPlugged = cableTarget === 'gpu' && cablePort === port;
      const shortName = formatVideoPortLabel(port, true);

      const gpGroup = new THREE.Group();
      rearWall.add(gpGroup);
      buildRealisticRearVideoSocket(gpGroup, port, -0.05, py, pz, 0.145, 0.25);

      if (isPlugged) {
        activeCableRef.pos = new THREE.Vector3(-2.38, py, pz);
        activeCableRef.port = port;
      }

      if (zone === 'psu_io') {
        addBox(gpGroup, 0.24, 0.34, 0.36, matHitProxy, -0.07, py + 0.04, pz);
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
        tagInteractive(
          gpGroup,
          `rear-gpu-port-${port}`,
          gpAction,
          undefined,
          gpTooltip,
        );
        interactiveMeshes.push(gpGroup);
      }
    });
  }

  // Physical 3D Video Cable: plugged into Rear I/O / GPU OR lying visibly on the workbench desk (ONLY in psu_io!)
  if (zone === 'psu_io') {
    // Fallback anchor if user selected a mismatched port on an active target via monitor rear panel
    if (!activeCableRef.pos && cableTarget === 'mobo' && moboPorts.length > 0) {
      activeCableRef.pos = new THREE.Vector3(-2.36, 1.56, -0.49);
      activeCableRef.port = cablePort ?? moboPorts[0];
    } else if (
      !activeCableRef.pos &&
      cableTarget === 'gpu' &&
      gpu &&
      gpu.videoOutputs.length > 0
    ) {
      const firstGpuZ = getGpuBracketPortZ(
        0,
        Math.min(2, gpu.videoOutputs.length),
      );
      activeCableRef.pos = new THREE.Vector3(-2.38, -0.13, firstGpuZ);
      activeCableRef.port = cablePort ?? gpu.videoOutputs[0];
    }

    const videoCableGroup = new THREE.Group();
    root.add(videoCableGroup);

    const cablePos = activeCableRef.pos;
    if (cablePos) {
      const shortPort = activeCableRef.port
        ? formatVideoPortLabel(activeCableRef.port, true)
        : 'Видео';
      const targetNameRu =
        cableTarget === 'gpu' ? 'Видеокарта' : 'Материнская плата';

      // Interactive plug boot group (kept separate from trailing cord so adjacent HDMI/DP ports stay unobstructed!)
      const plugHitGroup = new THREE.Group();
      videoCableGroup.add(plugHitGroup);

      const boot = addBox(
        plugHitGroup,
        0.25,
        0.14,
        0.22,
        matPlugDark,
        cablePos.x - 0.13,
        cablePos.y,
        cablePos.z,
      );
      boot.name = 'rear-video-cable-boot';
      addBox(
        plugHitGroup,
        0.045,
        0.105,
        0.175,
        matGold,
        cablePos.x - 0.01,
        cablePos.y,
        cablePos.z,
      );
      if (activeCableRef.port === 'DisplayPort') {
        addBox(
          plugHitGroup,
          0.09,
          0.03,
          0.11,
          matChrome,
          cablePos.x - 0.12,
          cablePos.y + 0.075,
          cablePos.z,
        );
      }
      addBox(
        plugHitGroup,
        0.34,
        0.24,
        0.28,
        matHitProxy,
        cablePos.x - 0.16,
        cablePos.y,
        cablePos.z,
      );

      // Route trailing cable outward-away from neighboring ports so HDMI & DisplayPort both stay 100% clear!
      const sweepDir =
        cableTarget === 'mobo' ? -1 : cablePos.z < 0 ? -1 : 1;
      const vCable = createTube(
        [
          new THREE.Vector3(cablePos.x - 0.25, cablePos.y, cablePos.z),
          new THREE.Vector3(
            cablePos.x - 0.48,
            cablePos.y - 0.22,
            cablePos.z + sweepDir * 0.2,
          ),
          new THREE.Vector3(
            cablePos.x - 0.64,
            cablePos.y - 0.62,
            cablePos.z + sweepDir * 0.56,
          ),
        ],
        0.034,
        matWireBlack,
        trackGeom,
      );
      videoCableGroup.add(vCable);

      const detachAction: RigAction = {
        type: 'SET_MONITOR_CABLE',
        target: 'none',
        port: null,
      };
      tagInteractive(
        plugHitGroup,
        'rear-video-cable',
        detachAction,
        undefined,
        `Видеокабель (${targetNameRu} · ${shortPort}) — нажмите, чтобы отключить`,
      );
      interactiveMeshes.push(plugHitGroup);
    } else {
      // Unplugged digital video cable lying cleanly on the workbench surface to the far-left of the PC case!
      const looseVideoAnchor = new THREE.Group();
      looseVideoAnchor.position.set(-2.36, -2.33, -1.68);
      looseVideoAnchor.rotation.y = 0.52;
      videoCableGroup.add(looseVideoAnchor);

      const badgeText = formatVideoPortLabel(state.monitor.inputSource, true);
      const vidBadgeTex = trackTex(
        createCableBadgeTexture(
          badgeText,
          getPortAccentHex(badgeText),
          '#141820',
        ),
      );
      const vidBadgeMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: vidBadgeTex,
          roughness: 0.68,
          metalness: 0.08,
        }),
      );
      const vidPlugBody = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.28, 0.125, 0.22)),
        [matPlugDark, matPlugDark, vidBadgeMat, matPlugDark, vidBadgeMat, matPlugDark],
      );
      looseVideoAnchor.add(vidPlugBody);
      // Gleaming gold digital plug tip pointing toward camera & PC rear
      addBox(looseVideoAnchor, 0.11, 0.085, 0.16, matGold, -0.195, 0, 0);
      // Strain relief boot on rear connecting seamlessly into cord
      addBox(looseVideoAnchor, 0.12, 0.085, 0.11, matCaseTrim, 0.19, 0, 0);

      // Coiled black shielded video cord resting smoothly on the workbench desk
      const looseCable = createTube(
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
      videoCableGroup.add(looseCable);
      addDeskShadow(videoCableGroup, -2.36, -1.68, 0.72, 0.52);
      addBox(videoCableGroup, 0.84, 0.42, 0.78, matHitProxy, -2.34, -2.26, -1.7);

      const attachTarget = gpu ? 'gpu' : 'mobo';
      const resolvedAttach = resolveMonitorCableSelection(
        attachTarget,
        state.cables.monitorCable.port,
        state.monitor.inputSource,
        mb,
        gpu,
      );
      const attachAction: RigAction = {
        type: 'SET_MONITOR_CABLE',
        target: resolvedAttach.target,
        port: resolvedAttach.port,
      };
      tagInteractive(
        videoCableGroup,
        'rear-video-cable',
        attachAction,
        undefined,
        `Видеокабель монитора (${badgeText}, лежит на столе) — нажмите, чтобы подключить к ${gpu ? 'видеокарте' : 'материнской плате'}`,
      );
      interactiveMeshes.push(videoCableGroup);
    }

    // Disconnected Blue-Slate Cat6 Ethernet RJ-45 Cable lying visibly on the workbench right beside the PC tower!
    if (!state.cables.ethernetConnected) {
      const looseEthGroup = new THREE.Group();
      root.add(looseEthGroup);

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
      // Blue-slate Cat6 snagless boot with crisp 'LAN' top/side markings
      const bootMesh = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.26, 0.12, 0.175)),
        [matCat6Blue, matCat6Blue, ethBadgeMat, matCat6Blue, matCat6Blue, ethBadgeMat],
      );
      ethPlug.add(bootMesh);
      // Translucent RJ-45 crystal head + gleaming gold contact pins + top retention clip (-X local -> pointing toward camera & PC)
      addBox(ethPlug, 0.145, 0.095, 0.145, matRj45Crystal, -0.2, 0, 0);
      addBox(ethPlug, 0.055, 0.035, 0.105, matGold, -0.235, 0.03, 0);
      addBox(ethPlug, 0.12, 0.024, 0.055, matRj45Crystal, -0.19, 0.06, 0);
      // Tapered strain-relief sleeve (+X local -> into Cat6 cord)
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
      interactiveMeshes.push(looseEthGroup);
    }

    // Disconnected USB Flash Drive lying neatly on the workbench right beside the PC tower!
    if (!state.cables.bootableUsbConnected) {
      const looseFlashGroup = new THREE.Group();
      root.add(looseFlashGroup);

      const flashBody = new THREE.Group();
      flashBody.position.set(-2.34, -2.36, 1.48);
      flashBody.rotation.y = -0.5;
      looseFlashGroup.add(flashBody);

      const flashTex = trackTex(
        createCableBadgeTexture('USB 3.0', '#38bdf8', '#1d4ed8'),
      );
      const flashLabelMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: flashTex,
          roughness: 0.34,
          metalness: 0.22,
        }),
      );
      // Cobalt-blue flash drive body with crisp USB 3.0 top & camera-facing markings
      const stickMain = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.38, 0.1, 0.19)),
        [matUsbBlue, matUsbBlue, flashLabelMat, matUsbBlue, matUsbBlue, flashLabelMat],
      );
      flashBody.add(stickMain);
      // Gleaming silver USB-A metal plug tip (-X local -> pointing toward camera & rear I/O)
      addBox(flashBody, 0.15, 0.068, 0.135, matChrome, -0.255, 0, 0);
      addBox(flashBody, 0.045, 0.072, 0.036, matPlasticBlack, -0.27, 0, -0.028);
      addBox(flashBody, 0.045, 0.072, 0.036, matPlasticBlack, -0.27, 0, 0.028);
      // Translucent cyan activity tail cap + silver keyring loop (+X local)
      addBox(flashBody, 0.055, 0.088, 0.15, matCyanLed, 0.21, 0, 0);
      const ring = new THREE.Mesh(
        trackGeom(new THREE.TorusGeometry(0.045, 0.01, 8, 16)),
        matChrome,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0.27, 0, 0);
      flashBody.add(ring);

      addDeskShadow(looseFlashGroup, -2.34, 1.48, 0.68, 0.38);
      addBox(looseFlashGroup, 0.7, 0.28, 0.42, matHitProxy, -2.34, -2.3, 1.48);
      tagInteractive(
        looseFlashGroup,
        'svg-bootable-usb',
        { type: 'TOGGLE_BOOTABLE_USB' },
        undefined,
        'Загрузочная USB-флешка (лежит рядом на столе) — нажмите, чтобы вставить в USB 3.0',
      );
      interactiveMeshes.push(looseFlashGroup);
    }

    // Disconnected USB Keyboard Cable lying visibly on the workbench to the right of the PC case!
    if (!state.cables.usbKeyboardConnected) {
      const looseKbdGroup = new THREE.Group();
      root.add(looseKbdGroup);

      const kbdPlug = new THREE.Group();
      kbdPlug.position.set(-2.5, -2.355, 1.74);
      kbdPlug.rotation.y = -0.52;
      looseKbdGroup.add(kbdPlug);

      const kbdTex = trackTex(createCableBadgeTexture('KBD', '#38bdf8'));
      const kbdMat = trackMat(
        new THREE.MeshStandardMaterial({ map: kbdTex, roughness: 0.45 }),
      );
      const kbdHousing = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.24, 0.105, 0.175)),
        [matPlugDark, matPlugDark, kbdMat, matPlugDark, matPlugDark, kbdMat],
      );
      kbdPlug.add(kbdHousing);
      // Gleaming silver USB-A metal plug tip (-X local -> pointing toward camera & PC)
      addBox(kbdPlug, 0.14, 0.068, 0.13, matChrome, -0.185, 0, 0);
      // Strain-relief boot (+X local -> back-right into cord)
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
      looseKbdGroup.add(kbdCord);
      addDeskShadow(looseKbdGroup, -2.5, 1.74, 0.62, 0.42);
      addBox(looseKbdGroup, 0.66, 0.3, 0.56, matHitProxy, -2.48, -2.3, 1.78);
      tagInteractive(
        looseKbdGroup,
        'svg-usb-keyboard',
        { type: 'TOGGLE_USB_KEYBOARD' },
        undefined,
        'Кабель USB-клавиатуры (отключён, лежит рядом на столе) — нажмите, чтобы подключить',
      );
      interactiveMeshes.push(looseKbdGroup);
    }

    // Disconnected USB Mouse Cable lying in a distinct spot on the workbench to the far-right of the PC case!
    if (!state.cables.usbMouseConnected) {
      const looseMouseGroup = new THREE.Group();
      root.add(looseMouseGroup);

      const mousePlug = new THREE.Group();
      mousePlug.position.set(-2.22, -2.355, 2.08);
      mousePlug.rotation.y = -0.56;
      looseMouseGroup.add(mousePlug);

      const mouseTex = trackTex(createCableBadgeTexture('MOUSE', '#f59e0b'));
      const mouseMat = trackMat(
        new THREE.MeshStandardMaterial({ map: mouseTex, roughness: 0.45 }),
      );
      const mouseHousing = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.24, 0.105, 0.175)),
        [matPlugDark, matPlugDark, mouseMat, matPlugDark, matPlugDark, mouseMat],
      );
      mousePlug.add(mouseHousing);
      // Gleaming silver USB-A metal plug tip (-X local -> pointing toward camera & PC)
      addBox(mousePlug, 0.14, 0.068, 0.13, matChrome, -0.185, 0, 0);
      // Strain-relief boot (+X local -> back-right into cord)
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
      looseMouseGroup.add(mouseCord);
      addDeskShadow(looseMouseGroup, -2.22, 2.08, 0.62, 0.42);
      addBox(looseMouseGroup, 0.66, 0.3, 0.56, matHitProxy, -2.2, -2.3, 2.12);
      tagInteractive(
        looseMouseGroup,
        'svg-usb-mouse',
        { type: 'TOGGLE_USB_MOUSE' },
        undefined,
        'Кабель USB-мыши (отключён, лежит рядом на столе) — нажмите, чтобы подключить',
      );
      interactiveMeshes.push(looseMouseGroup);
    }
  }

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

  // Clickable IEC C14 220V Inlet & AC Cord Plug (z = -0.44)
  const acGroup = new THREE.Group();
  rearWall.add(acGroup);
  addBox(acGroup, 0.08, 0.38, 0.46, matBrushedAlum, -0.03, -1.74, -0.44);
  addBox(acGroup, 0.09, 0.29, 0.37, matPlasticBlack, -0.04, -1.74, -0.44);

  if (zone === 'psu_io') {
    if (!state.cables.acCordConnected) {
      // 3 unmistakable flat gleaming brass IEC C14 prongs inside empty inlet!
      addBox(acGroup, 0.11, 0.105, 0.034, matGold, -0.075, -1.77, -0.53);
      addBox(acGroup, 0.11, 0.105, 0.034, matGold, -0.075, -1.69, -0.44);
      addBox(acGroup, 0.11, 0.105, 0.034, matGold, -0.075, -1.77, -0.35);

      // Disconnected 220V IEC C13 Power Cord lying clearly on the workbench surface to the LEFT of the PC case!
      const looseAcGroup = new THREE.Group();
      root.add(looseAcGroup);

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
      // Sculpted black IEC C13 female plug head (3-slot face -X points directly toward viewer & PSU!)
      const c13Head = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.36, 0.23, 0.31)),
        [matPlugDark, c13FaceMat, acTagMat, matPlugDark, acTagMat, matPlugDark],
      );
      c13Plug.add(c13Head);
      // Molded ribbed strain-relief neck on rear (+X local -> back-left world into cord)
      addBox(c13Plug, 0.15, 0.135, 0.16, matCaseTrim, 0.24, -0.02, 0);
      addBox(c13Plug, 0.05, 0.155, 0.18, matPlasticBlack, 0.2, -0.02, 0);

      // Heavy coiled black 220V AC power cable sweeping smoothly across the desk to the left!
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
      interactiveMeshes.push(looseAcGroup);
    } else {
      // Molded black IEC C13 AC cord plug with ribbed strain relief & heavy 220V power cable!
      addBox(acGroup, 0.32, 0.26, 0.34, matPlugDark, -0.19, -1.74, -0.44);
      addBox(acGroup, 0.14, 0.14, 0.16, matCaseTrim, -0.39, -1.74, -0.44);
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
      acGroup.add(acCord);
    }
  }

  // Clickable Physical 3D PSU Rocker Switch (I / O) at z = -0.04
  const switchGroup = new THREE.Group();
  rearWall.add(switchGroup);
  addBox(switchGroup, 0.08, 0.38, 0.28, matBrushedAlum, -0.03, -1.74, -0.04);

  // Rocker body physically pivots & illuminates ONLY in psu_io close-up (strict zero spoiler leak on overview!)
  const showRockerState = zone === 'psu_io';
  const rockerPivot = new THREE.Group();
  rockerPivot.position.set(-0.07, -1.74, -0.04);
  rockerPivot.rotation.z = showRockerState
    ? state.cables.psuSwitchOn
      ? 0.28
      : -0.28
    : 0;
  switchGroup.add(rockerPivot);

  const texI = trackTex(createRockerLabelTexture('I'));
  const texO = trackTex(createRockerLabelTexture('O'));
  const matI = trackMat(
    new THREE.MeshStandardMaterial({
      map: texI,
      roughness: 0.38,
      emissive: showRockerState && state.cables.psuSwitchOn ? 0x16a34a : 0x000000,
      emissiveIntensity: showRockerState && state.cables.psuSwitchOn ? 0.68 : 0,
    }),
  );
  const matO = trackMat(
    new THREE.MeshStandardMaterial({
      map: texO,
      roughness: 0.38,
      emissive: showRockerState && !state.cables.psuSwitchOn ? 0xdc2626 : 0x000000,
      emissiveIntensity: showRockerState && !state.cables.psuSwitchOn ? 0.68 : 0,
    }),
  );

  // Upper half (I) & Lower half (O) angled like a genuine physical rocker switch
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

  if (zone === 'psu_io') {
    const acAction: RigAction = { type: 'TOGGLE_AC_CORD' };
    const acTooltip = state.cables.acCordConnected
      ? '220V IEC C14 (шнур питания подключён) — нажмите, чтобы вынуть кабель 220В'
      : '220V IEC C14 (пустое гнездо) — нажмите, чтобы вставить шнур питания 220В';
    addBox(acGroup, 0.32, 0.44, 0.52, matHitProxy, -0.14, -1.74, -0.44);
    tagInteractive(acGroup, 'svg-ac-cord', acAction, undefined, acTooltip);
    interactiveMeshes.push(acGroup);
    hotspots.push({
      id: 'ac-cord',
      testId: 'svg-ac-cord',
      label: PSU_PORT_LABELS.iecC14.label,
      ariaLabel: 'Гнездо питания 220В IEC C14 — нажмите для подключения или снятия шнура',
      tooltipRu: acTooltip,
      // Positioned cleanly in lower-left workbench margin ABOVE the loose 220V cord!
      worldPos: new THREE.Vector3(-2.35, -1.25, -2.0),
      anchorWorldPos: new THREE.Vector3(-2.38, -1.74, -0.44),
      action: acAction,
      kind: 'connector',
      stateAttr: {
        name: 'data-connected',
        value: String(state.cables.acCordConnected),
      },
    });

    const swAction: RigAction = { type: 'TOGGLE_PSU_SWITCH' };
    const swTooltip = state.cables.psuSwitchOn
      ? 'Тумблер БП (положение I · включён) — нажмите, чтобы выключить (O)'
      : 'Тумблер БП (положение O · выключен) — нажмите, чтобы включить (I)';
    addBox(switchGroup, 0.26, 0.44, 0.36, matHitProxy, -0.1, -1.74, -0.04);
    tagInteractive(switchGroup, 'svg-psu-switch', swAction, undefined, swTooltip);
    interactiveMeshes.push(switchGroup);
    hotspots.push({
      id: 'psu-switch',
      testId: 'svg-psu-switch',
      label: PSU_PORT_LABELS.rockerSwitch.label,
      ariaLabel: 'Тумблер блока питания I / O — нажмите для переключения',
      tooltipRu: swTooltip,
      // Positioned cleanly in lower-right workbench margin ABOVE the loose USB cords!
      worldPos: new THREE.Vector3(-2.35, -1.22, 2.02),
      anchorWorldPos: new THREE.Vector3(-2.4, -1.74, -0.04),
      action: swAction,
      kind: 'connector',
      stateAttr: {
        name: 'data-on',
        value: String(state.cables.psuSwitchOn),
      },
    });
  }

  // ==================== 8. OVERVIEW SPOILER-FREE INTERACTIVE ANCHORS ====================
  if (isOverview) {
    hotspots.push(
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

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return {
    root,
    cpuFanRotor,
    cpuFanRotors,
    gpuFanRotors,
    standbyLedMat,
    standbyLedWorldPos,
    interactiveMeshes,
    hotspots,
    portTags,
    dispose,
  };
}
