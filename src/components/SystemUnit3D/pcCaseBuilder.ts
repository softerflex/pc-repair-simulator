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
import type { MonitorInput, ZoomZoneId } from '../../types/hardware';
import type { RigState } from '../../types/rig';
import {
  CASE_NODE_DESCRIPTORS,
  getCaseOverviewSummary,
  type InspectableCaseZoneId,
} from '../../utils/case3d';
import { resolveMonitorCableSelection } from '../../utils/monitor3d';
import {
  GPU_PORT_LABELS,
  MOTHERBOARD_PORT_LABELS,
  PSU_PORT_LABELS,
  REAR_IO_PORT_LABELS,
  formatVideoPortLabel,
  getDimmSlotNames,
  getGpuVideoOutputsSummary,
  getJfp1PinoutLegend,
  getRearIoPortSummary,
  getStorageDrivePinLabels,
} from '../../utils/portLabels';

export interface SceneHotspotAnchor {
  id: string;
  testId: string;
  label: string;
  sublabel?: string;
  ariaLabel: string;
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

export interface BuiltPcScene {
  root: THREE.Group;
  cpuFanRotor: THREE.Object3D | null;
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
  tex.anisotropy = 4;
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
      fontSize = 28,
      align: CanvasTextAlign = 'center',
    ) => {
      ctx.save();
      ctx.font = `700 ${fontSize}px Consolas, monospace`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(14, 34, 24, 0.72)';
      const metrics = ctx.measureText(text);
      const padX = 10;
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + 12;
      const boxX =
        align === 'center'
          ? cx - boxW / 2
          : align === 'right'
            ? cx - boxW + padX
            : cx - padX;
      ctx.fillRect(boxX, cy - boxH / 2, boxW, boxH);
      ctx.strokeStyle = 'rgba(232, 242, 235, 0.32)';
      ctx.lineWidth = 2;
      ctx.strokeRect(boxX, cy - boxH / 2, boxW, boxH);
      ctx.fillStyle = 'rgba(242, 248, 244, 0.94)';
      ctx.fillText(text, cx, cy + 1);
      ctx.restore();
    };

    // Crisp unobstructed PCB silkscreen labels
    // 1) CPU_FAN 4-pin (above top header at x=-0.34, clear of VRM heatsink ending at x=-0.51)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.cpuFan4Pin.silkscreen,
      mbXToPx(-0.37),
      mbYToPy(1.85),
      26,
    );

    // 2) CPU_PWR1 8-pin (top-right of EPS header at x=-0.18, clear of DIMM latches)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.silkscreen,
      mbXToPx(0.05),
      mbYToPy(1.85),
      26,
    );

    // 3) ATX_PWR1 24-pin (above right 24-pin header at x=0.76, y=0.56, clear of plug/grommet)
    drawSilkBadge('ATX_PWR1', mbXToPx(0.73), mbYToPy(1.22), 26);
    drawSilkBadge('24-pin', mbXToPx(0.73), mbYToPy(1.13), 24);

    // 4) DIMM slots bank header + individual slot labels below slots
    const dimmNames = getDimmSlotNames(slotCount);
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.dimm.silkscreen,
      mbXToPx(0.21),
      mbYToPy(1.71),
      26,
    );
    const dimmStartX = slotCount === 2 ? 0.06 : -0.06;
    const dimmStepX = slotCount === 2 ? 0.26 : 0.175;
    dimmNames.forEach((slotName, idx) => {
      const sx = dimmStartX + idx * dimmStepX;
      drawSilkBadge(
        slotName.replace('DIMM_', ''),
        mbXToPx(sx),
        mbYToPy(0.32),
        22,
      );
    });
    drawSilkBadge(
      dimmNames.join(' '),
      mbXToPx(0.21),
      mbYToPy(0.22),
      20,
    );

    // 5) PCIe x16 directly beneath reinforced PCIe x16 slot (y=-0.14)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.pcieX16.silkscreen,
      mbXToPx(-1.12),
      mbYToPy(-0.31),
      28,
    );

    // 6) M.2 beside M.2 socket (clear of chipset heatsink & CMOS battery)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.m2.silkscreen,
      mbXToPx(-0.02),
      mbYToPy(-0.31),
      26,
    );

    // 7) SATA (SATA1..4) above right-angle SATA header block on lower-right PCB
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.sata.silkscreen,
      mbXToPx(0.84),
      mbYToPy(-0.11),
      26,
      'right',
    );
    drawSilkBadge('SATA1..4', mbXToPx(0.86), mbYToPy(-0.80), 21, 'right');

    // 8) JFP1 / F_PANEL legend block cleanly below the 9-pin header (y=-0.78)
    drawSilkBadge(
      MOTHERBOARD_PORT_LABELS.jfp1.silkscreen,
      mbXToPx(0.32),
      mbYToPy(-0.96),
      24,
    );
    ctx.save();
    ctx.font = '700 18px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(235, 245, 238, 0.88)';
    ctx.fillText(
      MOTHERBOARD_PORT_LABELS.jfp1.pinout.join(' · '),
      mbXToPx(0.32),
      mbYToPy(-1.025),
    );
    ctx.restore();

    if (mbName) {
      ctx.fillStyle = 'rgba(245, 248, 245, 0.88)';
      ctx.font = '700 44px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(mbName.toUpperCase(), 24), 130, h - 102);
    }
  });
}

function createDupontLabelTexture(
  title: string,
  pins: string,
  accent: string,
): THREE.CanvasTexture {
  return createCanvasTexture(256, 112, (ctx, w, h) => {
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 14, h);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 40px Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 24, 42);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 24px Consolas, monospace';
    ctx.fillText(pins, 24, 84);
  });
}

function createGpuLabelTexture(
  title: string,
  subtitle: string,
  needsExternalPower: boolean,
): THREE.CanvasTexture {
  return createCanvasTexture(768, 192, (ctx, w, h) => {
    ctx.fillStyle = '#20252d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c27138';
    ctx.fillRect(0, 0, 18, h);
    ctx.strokeStyle = 'rgba(28, 30, 33, 0.24)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#f5f2eb';
    ctx.font = '700 46px "Segoe UI", sans-serif';
    ctx.fillText(truncateText(title, 18), 34, 78);
    ctx.fillStyle = '#9aa3b2';
    ctx.font = '600 28px Consolas, monospace';
    ctx.fillText(truncateText(subtitle, 24), 34, 136);

    if (needsExternalPower) {
      // Shroud silkscreen callout directly beside the 8-pin GPU power receptacle (u ≈ 0.84)
      ctx.fillStyle = '#14181f';
      ctx.fillRect(w - 252, 22, 232, 74);
      ctx.strokeStyle = '#e0a426';
      ctx.lineWidth = 3;
      ctx.strokeRect(w - 252, 22, 232, 74);
      ctx.fillStyle = '#fef3c7';
      ctx.font = '700 26px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(GPU_PORT_LABELS.pcie6Plus2.silkscreen, w - 136, 56);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '600 19px Consolas, monospace';
      ctx.fillText('▲ 8-PIN PWR', w - 136, 84);
      ctx.textAlign = 'left';
    }
  });
}

function createSataSideSilkscreenTexture(): THREE.CanvasTexture {
  return createCanvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#16191e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(3, 3, w - 6, h - 6);

    // Left (-Z, u ≈ 0.35): wide 15-pin SATA Power
    const pwrX = 178;
    ctx.fillStyle = '#fef3c7';
    ctx.font = '700 21px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('15-pin SATA Power', pwrX, 26);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pwrX - 66, 36);
    ctx.lineTo(pwrX + 66, 36);
    ctx.stroke();

    // Right (+Z, u ≈ 0.74): narrow 7-pin SATA Data
    const dataX = 382;
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('7-pin SATA Data', dataX, 108);
    ctx.strokeStyle = '#60a5fa';
    ctx.beginPath();
    ctx.moveTo(dataX - 58, 92);
    ctx.lineTo(dataX + 58, 92);
    ctx.stroke();
  });
}

function createLabelTexture(
  title: string,
  subtitle: string,
  bg = '#f6f3ec',
  fg = '#1a1e24',
  accent = '#b57a28',
): THREE.CanvasTexture {
  return createCanvasTexture(512, 160, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 14, h);
    ctx.strokeStyle = 'rgba(28, 30, 33, 0.18)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = fg;
    ctx.font = '700 42px "Segoe UI", sans-serif';
    ctx.fillText(truncateText(title, 20), 28, 72);
    ctx.fillStyle = '#5a6270';
    ctx.font = '600 28px Consolas, monospace';
    ctx.fillText(truncateText(subtitle, 28), 28, 122);
  });
}

function createRockerLabelTexture(symbol: 'I' | 'O'): THREE.CanvasTexture {
  return createCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1b1f25';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#3c4450';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 72px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, w / 2, h / 2 + 4);
  });
}

function createRearWallLabelTexture(
  moboPorts: string[],
  gpuPorts: string[],
  psuWatts: number | null,
): THREE.CanvasTexture {
  return createCanvasTexture(1024, 2048, (ctx, w, h) => {
    ctx.fillStyle = '#252a31';
    ctx.fillRect(0, 0, w, h);

    // Subtle metallic seam borders
    ctx.strokeStyle = 'rgba(220, 226, 234, 0.14)';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 30, w - 48, h - 60);

    // Exact world (z, y) -> UV mapping for rearFrameMesh (z in [-0.90, +0.92], y in [-2.29, +2.27])
    const zToPx = (z: number) => ((z + 0.9) / 1.82) * w;
    const yToPy = (y: number) => ((2.27 - y) / 4.56) * h;

    // 1) Rear I/O header & port callouts above & beside shield (y in [0.62, 1.86], z in [-0.66, -0.02])
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 32px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('REAR I/O', zToPx(-0.66), yToPy(2.04));

    ctx.font = '700 24px Consolas, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      moboPorts.length > 0 ? moboPorts.join(' · ') : 'НЕТ ВИДЕО',
      zToPx(-0.34),
      yToPy(2.04),
    );
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 22px Consolas, monospace';
    ctx.fillText('USB: Клав. · Мышь · Флешка', zToPx(-0.66), yToPy(1.94));

    // Left-margin tick callouts aligned exactly with Rear I/O video port Y levels
    moboPorts.slice(0, 3).forEach((portLabel, idx) => {
      const py = yToPy(1.66 - idx * 0.24);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 22px Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(portLabel, zToPx(-0.69), py);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(zToPx(-0.68), py);
      ctx.lineTo(zToPx(-0.64), py);
      ctx.stroke();
    });

    // 2) GPU PCIe expansion bracket header + aligned socket labels above y = +0.12
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 30px Consolas, monospace';
    ctx.fillText('GPU PCIe', zToPx(-0.54), yToPy(0.32));
    if (gpuPorts.length > 0) {
      gpuPorts.slice(0, 4).forEach((portLabel, idx) => {
        const pz = -0.36 + idx * 0.24;
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 24px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(portLabel, zToPx(pz), yToPy(0.20));
      });
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 24px Consolas, monospace';
      ctx.fillText('ЗАГЛУШКА СЛОТА', zToPx(-0.18), yToPy(0.32));
    }

    // 3) PSU Rear Wall header & aligned 220V IEC C14 / I / O callouts above y = -1.29
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 28px Consolas, monospace';
    ctx.fillText(
      `PSU AC 220V${psuWatts ? ` · ${psuWatts}W` : ''}`,
      zToPx(-0.74),
      yToPy(-1.04),
    );
    ctx.fillStyle = '#fef3c7';
    ctx.font = '700 24px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(PSU_PORT_LABELS.iecC14.silkscreen, zToPx(-0.44), yToPy(-1.17));
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(PSU_PORT_LABELS.rockerSwitch.silkscreen, zToPx(-0.04), yToPy(-1.17));
    ctx.textAlign = 'left';
  });
}

function createRearIoShieldTexture(
  moboPorts: string[],
  usbLabels: readonly string[],
): THREE.CanvasTexture {
  return createCanvasTexture(512, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#c2c8d0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Shield bounds: z in [-0.66, -0.02] (d=0.64), y in [0.62, 1.86] (h=1.24)
    const zToPx = (z: number) => ((z + 0.66) / 0.64) * w;
    const yToPy = (y: number) => ((1.86 - y) / 1.24) * h;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    moboPorts.slice(0, 3).forEach((portLabel, idx) => {
      const py = yToPy(1.66 - idx * 0.24 + 0.115);
      const px = zToPx(-0.46);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px - 62, py - 18, 124, 34);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px Consolas, monospace';
      ctx.fillText(portLabel, px, py);
    });

    const usbYs = [1.62, 1.32, 1.0];
    usbYs.forEach((uy, idx) => {
      const py = yToPy(uy + 0.11);
      const px = zToPx(-0.16);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(px - 88, py - 18, 176, 34);
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '700 21px Consolas, monospace';
      ctx.fillText(usbLabels[idx] ?? 'USB', px, py);
    });
  });
}

function createGpuBracketTexture(gpuPorts: string[]): THREE.CanvasTexture {
  return createCanvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c2c8d0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Bracket bounds: z in [-0.50, +0.46] (d=0.96), y in [-0.36, +0.04] (h=0.40)
    const zToPx = (z: number) => ((z + 0.5) / 0.96) * w;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    gpuPorts.slice(0, 4).forEach((portLabel, idx) => {
      const pz = -0.36 + idx * 0.24;
      const px = zToPx(pz);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px - 50, 14, 100, 42);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px Consolas, monospace';
      ctx.fillText(portLabel, px, 35);
    });
  });
}

function createPsuRearSilkscreenTexture(): THREE.CanvasTexture {
  return createCanvasTexture(1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    // Realistic honeycomb exhaust grille on the right half of PSU rear wall
    ctx.save();
    ctx.beginPath();
    ctx.rect(w * 0.56, 62, w * 0.39, h - 124);
    ctx.clip();
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(w * 0.56, 62, w * 0.39, h - 124);

    const r = 15;
    const dx = r * 1.78;
    const dy = r * 1.54;
    ctx.strokeStyle = '#363e4a';
    ctx.lineWidth = 4;
    for (let row = 0; row < 18; row += 1) {
      for (let col = 0; col < 18; col += 1) {
        const cx = w * 0.57 + col * dx + (row % 2 === 0 ? 0 : dx / 2);
        const cy = 72 + row * dy;
        ctx.beginPath();
        for (let s = 0; s < 6; s += 1) {
          const ang = (Math.PI / 3) * s + Math.PI / 6;
          const hx = cx + Math.cos(ang) * (r - 2);
          const hy = cy + Math.sin(ang) * (r - 2);
          if (s === 0) ctx.moveTo(hx, hy);
          else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.strokeRect(w * 0.56, 62, w * 0.39, h - 124);

    // PSU panel bounds: z in [-0.74, +0.70] (d=1.44), y in [-2.19, -1.29] (h=0.90)
    const zToPx = (z: number) => ((z + 0.74) / 1.44) * w;
    const yToPy = (y: number) => ((-1.29 - y) / 0.9) * h;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#fef3c7';
    ctx.font = '700 32px Consolas, monospace';
    ctx.fillText(PSU_PORT_LABELS.iecC14.silkscreen, zToPx(-0.44), yToPy(-1.42));

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(PSU_PORT_LABELS.rockerSwitch.silkscreen, zToPx(-0.04), yToPy(-1.42));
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

/** Realistic cobalt-blue 15-pin VGA D-Sub socket face with 3 staggered rows of 5 dark pin holes */
function createRearVgaFaceTexture(): THREE.CanvasTexture {
  return createCanvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    const rows = [
      { y: 34, offsetX: 0 },
      { y: 64, offsetX: 16 },
      { y: 94, offsetX: 0 },
    ];
    for (const row of rows) {
      for (let i = 0; i < 5; i += 1) {
        const cx = 44 + row.offsetX + i * 38;
        ctx.fillStyle = '#080c14';
        ctx.beginPath();
        ctx.arc(cx, row.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#bfdbfe';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
  });
}

/** Realistic HDMI / DisplayPort / DVI-D rear socket face with dark slot & gold pin row */
function createRearVideoFaceTexture(
  kind: 'HDMI' | 'DisplayPort' | 'DVI-D',
): THREE.CanvasTexture {
  return createCanvasTexture(256, 112, (ctx, w, h) => {
    if (kind === 'DVI-D') {
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#111827';
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          ctx.fillRect(22 + c * 22, 22 + r * 26, 11, 13);
        }
      }
      ctx.fillRect(204, 48, 32, 14);
      return;
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(14, 16, w - 28, h - 32);

    // Internal wafer + gleaming gold contact teeth
    const waferY = kind === 'HDMI' ? 48 : 54;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(28, waferY, w - 56, 18);
    ctx.fillStyle = '#f5bd38';
    for (let i = 0; i < 9; i += 1) {
      ctx.fillRect(38 + i * 20, waferY + 3, 11, 12);
    }

    if (kind === 'DisplayPort') {
      // Classic asymmetric bottom-left corner bevel indicator
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(14, h - 16);
      ctx.lineTo(42, h - 16);
      ctx.lineTo(14, h - 44);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/** Realistic metallic USB-A port face with black (USB 2.0) or cobalt-blue (USB 3.0) inner tongue */
function createRearUsbFaceTexture(isUsb3: boolean): THREE.CanvasTexture {
  return createCanvasTexture(192, 96, (ctx, w, h) => {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0a0d12';
    ctx.fillRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = isUsb3 ? '#2563eb' : '#2a303a';
    ctx.fillRect(22, 22, w - 44, 24);
    ctx.fillStyle = '#f4bd38';
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(38 + i * 32, 34, 16, 10);
    }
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
): void {
  obj.traverse((child) => {
    child.userData.hitId = hitId;
    child.userData.action = action;
    if (zoneHover) {
      child.userData.zoneHover = zoneHover;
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
  const matVgaBlue = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 }),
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
      roughness: 0.56,
      metalness: 0.34,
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
        roughness: 0.58,
        metalness: 0.14,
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
    // CR2032 Silver CMOS Battery
    const cmosSocket = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 20)),
      matPlasticBlack,
    );
    cmosSocket.rotation.x = Math.PI / 2;
    cmosSocket.position.set(-0.42, -0.74, -0.63);
    mbGroup.add(cmosSocket);
    const cmosCoin = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.115, 0.115, 0.04, 20)),
      matBrushedAlum,
    );
    cmosCoin.rotation.x = Math.PI / 2;
    cmosCoin.position.set(-0.42, -0.74, -0.61);
    mbGroup.add(cmosCoin);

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

  // ==================== 3. CPU, COOLER, CPU_FAN & DIMM RAM ====================
  let cpuFanRotor: THREE.Object3D | null = null;
  const cpuRamGroup = new THREE.Group();
  root.add(cpuRamGroup);

  // CPU Socket & Processor / Cooler (only render socket when a motherboard is installed!)
  const cpuCenterX = -0.88;
  const cpuCenterY = 1.02;
  const cpuZoneAction: RigAction = { type: 'SET_ZOOM_ZONE', zone: 'cpu_ram' };

  if (mb) {
    const socketBase = addBox(
      cpuRamGroup,
      0.76,
      0.76,
      0.06,
      matDarkHeatsink,
      cpuCenterX,
      cpuCenterY,
      -0.62,
    );
    if (isOverview) {
      tagInteractive(socketBase, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
      interactiveMeshes.push(socketBase);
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

  if (cooler) {
    const coolerAssembly = new THREE.Group();
    coolerAssembly.position.set(cpuCenterX, cpuCenterY, -0.58);
    cpuRamGroup.add(coolerAssembly);

    // Copper baseplate
    addBox(coolerAssembly, 0.52, 0.52, 0.08, matCopper, 0, 0, 0.04);
    // Stacked aluminum heatsink fin plates (gives crisp 3D depth)
    for (let f = 0; f < 7; f += 1) {
      addBox(
        coolerAssembly,
        0.84,
        0.04,
        0.48,
        matBrushedAlum,
        0,
        -0.36 + f * 0.12,
        0.3,
      );
    }
    // Top anodized cap + 4 copper heatpipe tips
    addBox(coolerAssembly, 0.86, 0.86, 0.05, matDarkHeatsink, 0, 0, 0.56);
    for (const hx of [-0.24, -0.08, 0.08, 0.24]) {
      const tip = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.028, 0.028, 0.06, 10)),
        matCopper,
      );
      tip.rotation.x = Math.PI / 2;
      tip.position.set(hx, 0.32, 0.58);
      coolerAssembly.add(tip);
    }

    // Front 120mm Fan Shroud & 7-blade Spinning Rotor
    const fanFrame = addBox(
      coolerAssembly,
      0.82,
      0.82,
      0.1,
      matPlasticBlack,
      0,
      0,
      0.64,
    );
    fanFrame.name = 'cpu-fan-frame';
    const fanRing = new THREE.Mesh(
      trackGeom(new THREE.TorusGeometry(0.35, 0.035, 10, 28)),
      matCaseTrim,
    );
    fanRing.position.set(0, 0, 0.69);
    coolerAssembly.add(fanRing);

    const rotor = new THREE.Group();
    rotor.position.set(0, 0, 0.68);
    const hub = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 18)),
      matCaseTrim,
    );
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);
    for (let b = 0; b < 7; b += 1) {
      const angle = (b / 7) * Math.PI * 2;
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = angle;
      const blade = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.075, 0.24, 0.02)),
        matFanBlade,
      );
      blade.position.set(0.03, 0.18, 0);
      blade.rotation.y = 0.35;
      bladeWrap.add(blade);
      rotor.add(bladeWrap);
    }
    coolerAssembly.add(rotor);
    cpuFanRotor = rotor;

    if (isOverview) {
      tagInteractive(
        coolerAssembly,
        'case-node-cpu-ram',
        cpuZoneAction,
        'cpu_ram',
      );
      interactiveMeshes.push(coolerAssembly);
    }
  } else if (cpu) {
    // Exposed CPU silver IHS with gold Pin-1 triangle
    const cpuGroup = new THREE.Group();
    cpuGroup.position.set(cpuCenterX, cpuCenterY, -0.58);
    addBox(cpuGroup, 0.56, 0.56, 0.04, matRamPcb, 0, 0, 0);
    addBox(cpuGroup, 0.46, 0.46, 0.04, matBrushedAlum, 0, 0, 0.035);
    const pin1 = new THREE.Mesh(
      trackGeom(new THREE.ConeGeometry(0.045, 0.02, 3)),
      matGold,
    );
    pin1.rotation.x = Math.PI / 2;
    pin1.position.set(-0.21, -0.21, 0.055);
    cpuGroup.add(pin1);
    cpuRamGroup.add(cpuGroup);

    if (isOverview) {
      tagInteractive(cpuGroup, 'case-node-cpu-ram', cpuZoneAction, 'cpu_ram');
      interactiveMeshes.push(cpuGroup);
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
            new THREE.Vector3(cpuCenterX + 0.36, cpuCenterY + 0.38 + dy, -0.04),
            new THREE.Vector3(cpuCenterX + 0.56, cpuCenterY + 0.55 + dy, -0.2),
            new THREE.Vector3(
              (cpuCenterX + 0.56 + plugPos.x) / 2,
              plugPos.y + 0.04 + dy,
              plugPos.z + 0.08,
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
      tagInteractive(fanHeaderGroup, 'svg-cpu-fan-plug', fanAction);
      interactiveMeshes.push(fanHeaderGroup);

      hotspots.push({
        id: 'cpu-fan-plug',
        testId: 'svg-cpu-fan-plug',
        label: MOTHERBOARD_PORT_LABELS.cpuFan4Pin.label,
        ariaLabel: 'Разъём вентилятора CPU_FAN 4-pin — нажмите для подключения или снятия',
        worldPos: new THREE.Vector3(-1.12, 1.88, -0.42),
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

  if (mb && zone === 'cpu_ram') {
    portTags.push({
      id: 'tag-dimm-slots',
      testId: MOTHERBOARD_PORT_LABELS.dimm.testId,
      label: MOTHERBOARD_PORT_LABELS.dimm.label,
      sublabel: `${mb.memoryType} · ${slotCount === 2 ? 'DIMM_A1 · DIMM_B1' : 'DIMM_A1..B2'}`,
      worldPos: new THREE.Vector3(0.92, 1.76, -0.42),
      anchorWorldPos: new THREE.Vector3(0.32, 1.56, -0.54),
    });
  }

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
          tagInteractive(slotGroup, `svg-ram-slot-${idx}`, ramAction);
          interactiveMeshes.push(slotGroup);

          // Place label cleanly BELOW the bottom DIMM latches with leader line up to stick!
          hotspots.push({
            id: `ram-slot-${idx}`,
            testId: `svg-ram-slot-${idx}`,
            label: slotNames[idx],
            sublabel: `${spec.capacityGb} ГБ`,
            ariaLabel: `Слот ОЗУ ${slotNames[idx]} (${spec.name}) — нажмите для проверки посадки`,
            worldPos: new THREE.Vector3(
              sx + (idx < 2 ? -0.18 : 0.24),
              0.12 - (idx % 2) * 0.18,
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
      tagInteractive(epsGroup, 'svg-eps-cpu-plug', epsAction);
      interactiveMeshes.push(epsGroup);

      hotspots.push({
        id: 'eps-cpu-plug',
        testId: 'svg-eps-cpu-plug',
        label: MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.label,
        sublabel: MOTHERBOARD_PORT_LABELS.cpuPwr8Pin.sublabel,
        ariaLabel: 'Разъём питания процессора CPU_PWR1 8-pin (4+4 EPS) — нажмите для подключения или снятия',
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
      tagInteractive(atxGroup, 'svg-atx-24pin-plug', atxAction);
      interactiveMeshes.push(atxGroup);

      hotspots.push({
        id: 'atx-24pin-plug',
        testId: 'svg-atx-24pin-plug',
        label: MOTHERBOARD_PORT_LABELS.atx24Pin.label,
        ariaLabel: 'Основной разъём питания материнской платы ATX_PWR1 24-pin — нажмите для подключения или снятия',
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
      tagInteractive(fpGroup, 'svg-fpanel-pwr-plug', fpAction);
      interactiveMeshes.push(fpGroup);

      const jfp1Legend = getJfp1PinoutLegend();
      hotspots.push({
        id: 'fpanel-pwr-plug',
        testId: 'svg-fpanel-pwr-plug',
        label: jfp1Legend.title,
        sublabel: 'PWR_SW (пины 6-8)',
        ariaLabel: 'Фишка кнопки питания POWER SW на колодке JFP1 / F_PANEL (пины 6 и 8) — нажмите для подключения или снятия',
        // Offset cleanly to the left of JFP1 with leader line pointing directly to PWR_SW!
        worldPos: new THREE.Vector3(fpPos.x - 0.92, fpPos.y + 0.12, fpPos.z + 0.08),
        anchorWorldPos: swPos.clone(),
        action: fpAction,
        kind: 'connector',
        stateAttr: {
          name: 'data-connected',
          value: String(state.cables.frontPanelPowerSw),
        },
      });

      // Passive pinout legend anchored in lower-left clear margin
      portTags.push({
        id: 'tag-jfp1-pinout',
        testId: 'case-tag-jfp1-pinout',
        label: `${jfp1Legend.pins[0]} · ${jfp1Legend.pins[1]}`,
        sublabel: `${jfp1Legend.pins[2]} · ${jfp1Legend.pins[3]}`,
        worldPos: new THREE.Vector3(-0.98, -0.96, -0.53),
        anchorWorldPos: fpPos.clone().add(new THREE.Vector3(-0.22, -0.05, 0.08)),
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
          roughness: 0.44,
          metalness: 0.28,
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

      // Horizontal exposed copper heatpipe strip along shroud side edge
      const heatpipe = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.024, 0.024, 1.98, 10)),
        matCopper,
      );
      heatpipe.rotation.z = Math.PI / 2;
      heatpipe.position.set(1.15, 0.02, 1.01);
      gpuPivot.add(heatpipe);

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

        tagInteractive(pcieCableGroup, 'svg-gpu-power-plug', gpuPowerAction);
        interactiveMeshes.push(pcieCableGroup);

        hotspots.push({
          id: 'gpu-power-plug',
          testId: 'svg-gpu-power-plug',
          label: GPU_PORT_LABELS.pcie6Plus2.label,
          sublabel: GPU_PORT_LABELS.pcie6Plus2.sublabel,
          ariaLabel: 'Кабель дополнительного питания видеокарты PCIe 6+2 pin — нажмите для подключения или снятия',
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
        tagInteractive(gpuPivot, 'svg-gpu-seat', seatAction);
        tagInteractive(pcieLatchPivot, 'svg-gpu-seat', seatAction);
        // Re-tag the 8-pin receptacle AFTER gpuPivot so direct clicks on the GPU's empty power socket trigger TOGGLE_GPU_POWER!
        if (gpuPowerReceptacleGroup) {
          tagInteractive(
            gpuPowerReceptacleGroup,
            'svg-gpu-power-plug',
            gpuPowerAction,
          );
          interactiveMeshes.push(gpuPowerReceptacleGroup);
        }
        interactiveMeshes.push(gpuPivot, pcieLatchPivot);

        hotspots.push({
          id: 'gpu-seat',
          testId: 'svg-gpu-seat',
          label: GPU_PORT_LABELS.pcieX16Seat.label,
          ariaLabel: 'Видеокарта и фиксатор слота PCIe x16 — нажмите для проверки посадки',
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
    } else if (zone === 'gpu_pcie') {
      portTags.push({
        id: 'tag-pcie-x16',
        testId: MOTHERBOARD_PORT_LABELS.pcieX16.testId,
        label: MOTHERBOARD_PORT_LABELS.pcieX16.label,
        sublabel: 'Слот видеокарты',
        worldPos: new THREE.Vector3(-1.15, pcieY - 0.42, -0.35),
        anchorWorldPos: new THREE.Vector3(-0.96, pcieY, -0.52),
      });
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

  // 4-bay drive cage shelf brackets (centered cleanly for crystal-clear storage close-up!)
  for (let bay = 0; bay < 4; bay += 1) {
    const by = 0.96 - bay * 0.56;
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
      // M.2 stick body
      const m2LabelTex = trackTex(
        createLabelTexture(
          drive.slotLabel,
          `${spec?.capacityGb ?? 0}GB NVMe`,
          '#1b2028',
          '#f8fafc',
          '#1f7a4c',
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

    // 2.5" SATA SSD or 3.5" SATA HDD resting flush on matching 4-bay shelf
    const bayY = 0.96 - sataRenderIdx * 0.56;
    const driveH = isHdd ? 0.24 : 0.2;
    const driveCenterY = bayY - 0.12 + driveH / 2;
    sataRenderIdx += 1;

    const driveUnit = new THREE.Group();
    driveUnit.position.set(1.62, driveCenterY, -0.05);
    // Slight angle toward open side so L-keyed 7-pin/15-pin connector edge faces cleanly toward viewer!
    driveUnit.rotation.y = -0.34;
    storageGroup.add(driveUnit);
    const driveLabelTex = trackTex(
      createLabelTexture(
        `[${drive.slotLabel}] ${truncateText(spec?.name ?? drive.storageId, 16)}`,
        `${isHdd ? '3.5" HDD' : '2.5" SSD'} · ${spec?.capacityGb ?? 0} GB`,
        isHdd ? '#e2e6ec' : '#353e4a',
        isHdd ? '#1a1e24' : '#f8fafc',
        isHdd ? '#475569' : '#d99626',
      ),
    );
    const driveFaceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: driveLabelTex,
        roughness: 0.38,
        metalness: isHdd ? 0.48 : 0.26,
      }),
    );
    const driveBodyMat = isHdd ? matBrushedAlum : matSsdChassis;
    const sataSideTex = trackTex(createSataSideSilkscreenTexture());
    const sataSideMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: sataSideTex,
        roughness: 0.42,
      }),
    );
    const bodyMesh = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.84, driveH, 0.92)),
      [
        driveBodyMat,
        sataSideMat,
        driveFaceMat,
        driveBodyMat,
        driveFaceMat,
        driveBodyMat,
      ],
    );
    driveUnit.add(bodyMesh);
    // Chamfered brushed aluminum edge trim along front & top so drive contour reads sharply
    addBox(driveUnit, 0.85, 0.02, 0.93, matBrushedAlum, 0, driveH / 2 - 0.008, 0);

    if (isHdd) {
      // Iconic HDD spindle platter hub boss + corner Torx screws
      const platter = new THREE.Mesh(
        trackGeom(new THREE.CylinderGeometry(0.19, 0.19, 0.032, 20)),
        matChrome,
      );
      platter.position.set(0.08, driveH / 2 + 0.016, 0);
      driveUnit.add(platter);
    }

    // Physical SATA Data (7-pin) & SATA Power (15-pin) Cables ONLY in storage close-up!
    if (zone === 'storage') {
      const driveMatrix = new THREE.Matrix4().compose(
        driveUnit.position,
        driveUnit.quaternion,
        driveUnit.scale,
      );

      // 1) Upper/Front Narrow 7-pin L-Keyed SATA Data Port (z = +0.22)
      const dataGroup = new THREE.Group();
      driveUnit.add(dataGroup);
      // Black plastic L-shroud + gleaming 7-pin gold contact blade
      addBox(dataGroup, 0.07, 0.075, 0.19, matPlasticBlack, -0.43, 0, 0.22);
      addBox(dataGroup, 0.095, 0.032, 0.14, matGold, -0.45, 0, 0.22);
      // L-key vertical alignment tab
      addBox(dataGroup, 0.095, 0.055, 0.022, matGold, -0.45, 0.012, 0.29);

      const dataPlugX = drive.sataDataConnected ? -0.49 : -0.84;
      addBox(dataGroup, 0.17, 0.09, 0.21, matPlugDark, dataPlugX, 0, 0.22);
      // Gleaming silver spring-steel locking clip on SATA Data plug
      addBox(dataGroup, 0.08, 0.1, 0.09, matChrome, dataPlugX + 0.02, 0.012, 0.22);

      // Vivid red flat SATA Data ribbon cable routing toward motherboard SATA1..4 block
      const redCable = createTube(
        [
          new THREE.Vector3(dataPlugX - 0.06, 0, 0.22),
          new THREE.Vector3(dataPlugX - 0.34, -0.04, 0.08),
          new THREE.Vector3(-1.05, -0.35, -0.42),
        ],
        0.024,
        matWireRed,
        trackGeom,
      );
      dataGroup.add(redCable);

      const dataAction: RigAction = {
        type: 'TOGGLE_SATA_DATA',
        instanceId: drive.instanceId,
      };
      tagInteractive(dataGroup, `svg-sata-data-${drive.instanceId}`, dataAction);
      interactiveMeshes.push(dataGroup);

      const dataAnchorWorld = new THREE.Vector3(
        dataPlugX,
        0.01,
        0.22,
      ).applyMatrix4(driveMatrix);
      const dataWorldPos = new THREE.Vector3(
        dataPlugX - 0.56,
        0.2,
        0.34,
      ).applyMatrix4(driveMatrix);
      const drivePinLabels = getStorageDrivePinLabels(drive.slotLabel);
      hotspots.push({
        id: `sata-data-${drive.instanceId}`,
        testId: `svg-sata-data-${drive.instanceId}`,
        label: drivePinLabels.dataLabel,
        sublabel: drivePinLabels.dataSublabel,
        ariaLabel: drivePinLabels.dataAriaLabel,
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
      addBox(pwrGroup, 0.07, 0.08, 0.35, matPlasticBlack, -0.43, 0, -0.14);
      addBox(pwrGroup, 0.095, 0.032, 0.29, matGold, -0.45, 0, -0.14);
      // L-key vertical alignment tab
      addBox(pwrGroup, 0.095, 0.055, 0.024, matGold, -0.45, 0.012, -0.28);

      const pwrPlugX = drive.sataPowerConnected ? -0.49 : -0.84;
      addBox(pwrGroup, 0.17, 0.095, 0.37, matPlugDark, pwrPlugX, 0, -0.14);

      // Authentic 5-wire SATA Power harness (orange 3.3V, black GND, red 5V, black GND, yellow 12V)
      const sataPwrWires = [
        matWireOrange,
        matWireBlack,
        matWireRed,
        matWireBlack,
        matWireYellow,
      ];
      sataPwrWires.forEach((wMat, wi) => {
        const dz = -0.26 + wi * 0.06;
        const tube = createTube(
          [
            new THREE.Vector3(pwrPlugX - 0.06, 0, dz),
            new THREE.Vector3(pwrPlugX - 0.28, -0.16, dz - 0.04),
            new THREE.Vector3(-0.88, -1.2 - bayY, -0.22 + wi * 0.03),
          ],
          0.015,
          wMat,
          trackGeom,
        );
        pwrGroup.add(tube);
      });

      const pwrAction: RigAction = {
        type: 'TOGGLE_SATA_POWER',
        instanceId: drive.instanceId,
      };
      tagInteractive(pwrGroup, `svg-sata-power-${drive.instanceId}`, pwrAction);
      interactiveMeshes.push(pwrGroup);

      const pwrAnchorWorld = new THREE.Vector3(
        pwrPlugX,
        0.0,
        -0.14,
      ).applyMatrix4(driveMatrix);
      const pwrWorldPos = new THREE.Vector3(
        pwrPlugX - 0.92,
        -0.12,
        -0.14,
      ).applyMatrix4(driveMatrix);
      hotspots.push({
        id: `sata-power-${drive.instanceId}`,
        testId: `svg-sata-power-${drive.instanceId}`,
        label: drivePinLabels.powerLabel,
        sublabel: drivePinLabels.powerSublabel,
        ariaLabel: drivePinLabels.powerAriaLabel,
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

  if (zone === 'storage' && mb) {
    portTags.push(
      {
        id: 'tag-m2-slot',
        testId: MOTHERBOARD_PORT_LABELS.m2.testId,
        label: MOTHERBOARD_PORT_LABELS.m2.label,
        sublabel: 'M.2 NVMe',
        worldPos: new THREE.Vector3(-0.22, -0.82, -0.45),
        anchorWorldPos: new THREE.Vector3(-0.02, -0.48, -0.56),
      },
      {
        id: 'tag-sata-ports',
        testId: MOTHERBOARD_PORT_LABELS.sata.testId,
        label: MOTHERBOARD_PORT_LABELS.sata.label,
        sublabel: 'SATA1..4',
        worldPos: new THREE.Vector3(0.54, -0.86, -0.45),
        anchorWorldPos: new THREE.Vector3(0.88, -0.46, -0.56),
      },
    );
  }

  // ==================== 7. PSU SHROUD INTERIOR & REAL 3D REAR PANEL (-X) ====================
  const psuIoGroup = new THREE.Group();
  root.add(psuIoGroup);
  const psuZoneAction: RigAction = { type: 'SET_ZOOM_ZONE', zone: 'psu_io' };

  // PSU Box visible inside bottom shroud window on Overview
  if (psu) {
    const psuTex = trackTex(
      createLabelTexture(
        `${psu.wattage}W PSU`,
        psu.efficiencyRating,
        '#1b2028',
        '#f5f2eb',
        '#1f7a4c',
      ),
    );
    const psuFrontMat = trackMat(
      new THREE.MeshStandardMaterial({ map: psuTex, roughness: 0.45, metalness: 0.3 }),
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

  // 7a. Motherboard Rear I/O Shield (top-left of rear face: y ∈ [+0.62, +1.84], z ∈ [-0.66, -0.02])
  const rearIoShieldTex = trackTex(
    createRearIoShieldTexture(
      moboPortShortLabels,
      REAR_IO_PORT_LABELS.usbSummary.pinout,
    ),
  );
  const rearIoShieldExtMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rearIoShieldTex,
      roughness: 0.34,
      metalness: 0.65,
    }),
  );
  const rearIoShieldMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.04, 1.24, 0.64)),
    [
      matBrushedAlum,
      rearIoShieldExtMat,
      matBrushedAlum,
      matBrushedAlum,
      matBrushedAlum,
      matBrushedAlum,
    ],
  );
  rearIoShieldMesh.position.set(0, 1.24, -0.34);
  rearWall.add(rearIoShieldMesh);

  // Rear 120mm exhaust fan grille decorative cutout (right side of rear upper panel)
  addBox(rearWall, 0.03, 1.12, 0.82, matPlasticBlack, 0, 1.24, 0.44);
  for (let gx = -3; gx <= 3; gx += 1) {
    addBox(rearWall, 0.04, 1.08, 0.03, matCaseOuter, -0.01, 1.24, 0.44 + gx * 0.11);
  }

  // Shared realistic Rear I/O & GPU port face materials
  const rearVgaTex = trackTex(createRearVgaFaceTexture());
  const rearVgaMat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearVgaTex, roughness: 0.42 }),
  );
  const rearHdmiTex = trackTex(createRearVideoFaceTexture('HDMI'));
  const rearHdmiMat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearHdmiTex, roughness: 0.35 }),
  );
  const rearDpTex = trackTex(createRearVideoFaceTexture('DisplayPort'));
  const rearDpMat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearDpTex, roughness: 0.35 }),
  );
  const rearDviTex = trackTex(createRearVideoFaceTexture('DVI-D'));
  const rearDviMat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearDviTex, roughness: 0.42 }),
  );
  const rearUsb2Tex = trackTex(createRearUsbFaceTexture(false));
  const rearUsb2Mat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearUsb2Tex, roughness: 0.32 }),
  );
  const rearUsb3Tex = trackTex(createRearUsbFaceTexture(true));
  const rearUsb3Mat = trackMat(
    new THREE.MeshStandardMaterial({ map: rearUsb3Tex, roughness: 0.32 }),
  );

  const buildRealisticRearVideoSocket = (
    parent: THREE.Object3D,
    port: string,
    x: number,
    y: number,
    z: number,
    h = 0.14,
    w = 0.22,
  ) => {
    const faceMat =
      port === 'VGA'
        ? rearVgaMat
        : port === 'HDMI'
          ? rearHdmiMat
          : port === 'DisplayPort'
            ? rearDpMat
            : rearDviMat;
    const bodyMat =
      port === 'VGA'
        ? matVgaBlue
        : port === 'DVI-D'
          ? matLatchIvory
          : matChrome;

    // BoxGeometry face 1 (-X) faces the exterior rear camera!
    const socket = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.08, h, w)),
      [bodyMat, faceMat, bodyMat, bodyMat, bodyMat, bodyMat],
    );
    socket.position.set(x, y, z);
    parent.add(socket);

    if (port === 'VGA' || port === 'DVI-D') {
      // Twin silver hex jackscrew standoffs on both sides of VGA / DVI-D
      for (const dz of [-w / 2 - 0.028, w / 2 + 0.028]) {
        const nut = new THREE.Mesh(
          trackGeom(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 6)),
          matChrome,
        );
        nut.rotation.z = Math.PI / 2;
        nut.position.set(x - 0.012, y, z + dz);
        parent.add(nut);
      }
    }
  };

  // Motherboard onboard video output ports on Rear I/O shield
  const moboPorts = mb?.onboardVideoOutputs ?? [];
  const cableTarget = state.cables.monitorCable.target;
  const cablePort = state.cables.monitorCable.port;
  const activeCableRef: { pos: THREE.Vector3 | null; port: string | null } = {
    pos: null,
    port: null,
  };

  moboPorts.slice(0, 3).forEach((port, idx) => {
    const py = 1.66 - idx * 0.24;
    const pz = -0.46;
    const isSupported = port !== 'DVI-D';
    const isPlugged = cableTarget === 'mobo' && cablePort === port;

    const pGroup = new THREE.Group();
    rearWall.add(pGroup);
    buildRealisticRearVideoSocket(pGroup, port, -0.03, py, pz, 0.13, 0.21);

    if (isPlugged) {
      activeCableRef.pos = new THREE.Vector3(-2.36, py, pz);
      activeCableRef.port = port;
    }

    if (zone === 'psu_io' && isSupported) {
      const pAction: RigAction = {
        type: 'SET_MONITOR_CABLE',
        target: 'mobo',
        port: port as MonitorInput,
      };
      tagInteractive(pGroup, `rear-mobo-port-${port}`, pAction);
      interactiveMeshes.push(pGroup);
    }
  });

  // 3 Clickable USB-A Ports on Rear I/O shield (Keyboard USB 2.0, Mouse USB 2.0, Bootable USB 3.0)
  const usbSpecs: Array<{
    id: string;
    testId: string;
    label: string;
    y: number;
    connected: boolean;
    isFlashDrive?: boolean;
    action: RigAction;
  }> = [
    {
      id: 'usb-kbd',
      testId: 'svg-usb-keyboard',
      label: 'USB Клав.',
      y: 1.62,
      connected: state.cables.usbKeyboardConnected,
      action: { type: 'TOGGLE_USB_KEYBOARD' },
    },
    {
      id: 'usb-mouse',
      testId: 'svg-usb-mouse',
      label: 'USB Мышь',
      y: 1.32,
      connected: state.cables.usbMouseConnected,
      action: { type: 'TOGGLE_USB_MOUSE' },
    },
    {
      id: 'usb-boot',
      testId: 'svg-bootable-usb',
      label: 'USB Флешка',
      y: 1.0,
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
        // Authentic brushed-metal collar + blue USB 3.0 flash drive body + glowing cyan activity LED!
        addBox(uGroup, 0.12, 0.1, 0.15, matChrome, -0.1, u.y, uz);
        addBox(uGroup, 0.34, 0.13, 0.19, matUsbBlue, -0.32, u.y, uz);
        addBox(uGroup, 0.04, 0.045, 0.06, matCyanLed, -0.495, u.y, uz);
      } else {
        // Molded black USB-A plug with strain-relief boot + black peripheral cord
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
      tagInteractive(uGroup, u.testId, u.action);
      interactiveMeshes.push(uGroup);
    }
  }

  // Decorative RJ-45 Ethernet Port + 3 Color-Coded 3.5mm Audio Jacks (Green Line-Out, Pink Mic, Blue Line-In)
  addBox(rearWall, 0.07, 0.17, 0.17, matChrome, -0.025, 0.78, -0.14);
  addBox(rearWall, 0.08, 0.11, 0.12, matPlasticBlack, -0.032, 0.78, -0.14);
  addBox(rearWall, 0.085, 0.028, 0.035, matWireGreen, -0.035, 0.84, -0.19);
  addBox(rearWall, 0.085, 0.028, 0.035, matWireOrange, -0.035, 0.84, -0.09);

  const audioColors = [matWireGreen, matAudioPink, matWireBlue];
  audioColors.forEach((aMat, ai) => {
    const jz = -0.56 + ai * 0.125;
    const jack = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.044, 0.044, 0.07, 14)),
      aMat,
    );
    jack.rotation.z = Math.PI / 2;
    jack.position.set(-0.03, 0.78, jz);
    rearWall.add(jack);
    const hole = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(0.022, 0.022, 0.076, 12)),
      matPlasticBlack,
    );
    hole.rotation.z = Math.PI / 2;
    hole.position.set(-0.033, 0.78, jz);
    rearWall.add(hole);
  });

  // 7b. GPU Rear Expansion Bracket (middle of rear wall: y = -0.16)
  addBox(rearWall, 0.04, 0.56, 1.04, matCaseTrim, 0, -0.16, -0.02);
  if (gpu) {
    const gpuBracketTex = trackTex(createGpuBracketTexture(gpuPortShortLabels));
    const gpuBracketExtMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: gpuBracketTex,
        roughness: 0.34,
        metalness: 0.68,
      }),
    );
    const gpuBracketMesh = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.06, 0.4, 0.96)),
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
    for (let lv = 0; lv < 7; lv += 1) {
      addBox(
        rearWall,
        0.068,
        0.065,
        0.08,
        matPlasticBlack,
        -0.025,
        -0.29,
        -0.36 + lv * 0.115,
      );
    }

    gpu.videoOutputs.slice(0, 4).forEach((port, idx) => {
      const pz = -0.36 + idx * 0.24;
      const py = -0.14;
      const isSupported = port !== 'DVI-D';
      const isPlugged = cableTarget === 'gpu' && cablePort === port;

      const gpGroup = new THREE.Group();
      rearWall.add(gpGroup);
      buildRealisticRearVideoSocket(gpGroup, port, -0.05, py, pz, 0.125, 0.19);

      if (isPlugged) {
        activeCableRef.pos = new THREE.Vector3(-2.38, py, pz);
        activeCableRef.port = port;
      }

      if (zone === 'psu_io' && isSupported) {
        const gpAction: RigAction = {
          type: 'SET_MONITOR_CABLE',
          target: 'gpu',
          port: port as MonitorInput,
        };
        tagInteractive(gpGroup, `rear-gpu-port-${port}`, gpAction);
        interactiveMeshes.push(gpGroup);
      }
    });
  }

  // Physical 3D Video Cable plugged into Rear I/O or GPU (visible & directly clickable in psu_io close-up!)
  if (zone === 'psu_io') {
    // Fallback anchor if user selected a mismatched port on an active target via dropdown
    if (!activeCableRef.pos && cableTarget === 'mobo' && moboPorts.length > 0) {
      activeCableRef.pos = new THREE.Vector3(-2.36, 1.66, -0.46);
      activeCableRef.port = cablePort ?? moboPorts[0];
    } else if (
      !activeCableRef.pos &&
      cableTarget === 'gpu' &&
      gpu &&
      gpu.videoOutputs.length > 0
    ) {
      activeCableRef.pos = new THREE.Vector3(-2.38, -0.14, -0.36);
      activeCableRef.port = cablePort ?? gpu.videoOutputs[0];
    }

    const videoCableGroup = new THREE.Group();
    root.add(videoCableGroup);

    const cablePos = activeCableRef.pos;
    if (cablePos) {
      const isVgaCable = activeCableRef.port === 'VGA';
      const boot = addBox(
        videoCableGroup,
        0.24,
        0.135,
        0.2,
        isVgaCable ? matVgaBlue : matPlugDark,
        cablePos.x - 0.12,
        cablePos.y,
        cablePos.z,
      );
      boot.name = 'rear-video-cable-boot';
      addBox(
        videoCableGroup,
        0.04,
        0.1,
        0.16,
        isVgaCable ? matChrome : matGold,
        cablePos.x - 0.01,
        cablePos.y,
        cablePos.z,
      );
      const vCable = createTube(
        [
          new THREE.Vector3(cablePos.x - 0.24, cablePos.y, cablePos.z),
          new THREE.Vector3(
            cablePos.x - 0.56,
            cablePos.y - 0.18,
            cablePos.z + 0.35,
          ),
          new THREE.Vector3(
            cablePos.x - 0.68,
            cablePos.y - 0.45,
            cablePos.z + 1.05,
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
      tagInteractive(videoCableGroup, 'rear-video-cable', detachAction);
      interactiveMeshes.push(videoCableGroup);
    } else {
      // Unplugged video cable dangling clearly aside
      addBox(videoCableGroup, 0.24, 0.13, 0.18, matPlugDark, -2.75, -0.42, 0.65);
      addBox(videoCableGroup, 0.05, 0.09, 0.13, matGold, -2.62, -0.42, 0.65);
      const looseCable = createTube(
        [
          new THREE.Vector3(-2.85, -0.42, 0.65),
          new THREE.Vector3(-2.98, -0.78, 0.85),
          new THREE.Vector3(-2.95, -1.25, 1.05),
        ],
        0.034,
        matWireBlack,
        trackGeom,
      );
      videoCableGroup.add(looseCable);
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
      tagInteractive(videoCableGroup, 'rear-video-cable', attachAction);
      interactiveMeshes.push(videoCableGroup);
    }
  }

  // 7c. PSU Rear Wall (bottom of rear face: y = -1.74): Honeycomb Mesh + IEC C14 220V Inlet + Physical Rocker Switch I / O
  const psuRearTex = trackTex(createPsuRearSilkscreenTexture());
  const psuRearExtMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: psuRearTex,
      roughness: 0.52,
      metalness: 0.2,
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
    tagInteractive(acGroup, 'svg-ac-cord', acAction);
    interactiveMeshes.push(acGroup);
    hotspots.push({
      id: 'ac-cord',
      testId: 'svg-ac-cord',
      label: PSU_PORT_LABELS.iecC14.label,
      ariaLabel: 'Гнездо питания 220В IEC C14 — нажмите для подключения или снятия шнура',
      // Offset cleanly into left workbench margin with crisp leader line straight to IEC C14!
      worldPos: new THREE.Vector3(-2.35, -1.72, -1.68),
      anchorWorldPos: new THREE.Vector3(-2.38, -1.74, -0.44),
      action: acAction,
      kind: 'connector',
      stateAttr: {
        name: 'data-connected',
        value: String(state.cables.acCordConnected),
      },
    });

    const swAction: RigAction = { type: 'TOGGLE_PSU_SWITCH' };
    tagInteractive(switchGroup, 'svg-psu-switch', swAction);
    interactiveMeshes.push(switchGroup);
    hotspots.push({
      id: 'psu-switch',
      testId: 'svg-psu-switch',
      label: PSU_PORT_LABELS.rockerSwitch.label,
      ariaLabel: 'Тумблер блока питания I / O — нажмите для переключения',
      // Offset cleanly into right workbench margin with crisp leader line straight to I / O rocker!
      worldPos: new THREE.Vector3(-2.35, -1.72, 1.62),
      anchorWorldPos: new THREE.Vector3(-2.4, -1.74, -0.04),
      action: swAction,
      kind: 'connector',
      stateAttr: {
        name: 'data-on',
        value: String(state.cables.psuSwitchOn),
      },
    });

    // Passive Rear I/O, USB & GPU badges parked cleanly in left/right workbench margins (ZERO tower occlusion!)
    const rearIoSummary = getRearIoPortSummary(mb);
    portTags.push(
      {
        id: 'tag-rear-io',
        testId: REAR_IO_PORT_LABELS.videoHeader.testId,
        label: rearIoSummary.videoText,
        worldPos: new THREE.Vector3(-2.35, 1.56, -1.72),
        anchorWorldPos: new THREE.Vector3(-2.36, 1.54, -0.46),
      },
      {
        id: 'tag-rear-usb',
        testId: REAR_IO_PORT_LABELS.usbSummary.testId,
        label: REAR_IO_PORT_LABELS.usbSummary.label,
        worldPos: new THREE.Vector3(-2.35, 1.34, 1.72),
        anchorWorldPos: new THREE.Vector3(-2.36, 1.32, -0.16),
      },
    );
    if (gpu) {
      portTags.push({
        id: 'tag-gpu-outputs',
        testId: GPU_PORT_LABELS.videoOutputs.testId,
        label: getGpuVideoOutputsSummary(gpu),
        worldPos: new THREE.Vector3(-2.35, -0.14, 1.72),
        anchorWorldPos: new THREE.Vector3(-2.38, -0.14, 0.14),
      });
    }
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
        worldPos: new THREE.Vector3(1.66, -0.14, 0.42),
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
    gpuFanRotors,
    standbyLedMat,
    standbyLedWorldPos,
    interactiveMeshes,
    hotspots,
    portTags,
    dispose,
  };
}
