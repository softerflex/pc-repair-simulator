import { expect, test, type Page } from '@playwright/test';

function trackRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function assertNoQuickJumpTabs(page: Page) {
  await expect(page.locator('.zoom-tabs')).toHaveCount(0);
  await expect(page.locator('.zoom-tab-btn')).toHaveCount(0);
  await expect(page.locator('.mobile-quick-zones')).toHaveCount(0);
  await expect(page.getByTestId('quick-manage-ram')).toHaveCount(0);
  await expect(page.getByTestId('quick-manage-storage')).toHaveCount(0);
  await expect(page.getByTestId('hint-jump-zone-btn')).toHaveCount(0);
}

async function assertDeprecatedControlsRemoved(page: Page) {
  // Zero preset buttons in TopBar (moved inside Workbench Drawer)
  await expect(
    page.locator(
      '.topbar [data-testid="preset-working-btn"], .topbar [data-testid="preset-random-btn"], .topbar [data-testid="preset-empty-btn"]',
    ),
  ).toHaveCount(0);
  // Progress tracker, sound toggle, TopBar power button, and TopBar reboot button completely removed
  await expect(page.locator('.topbar [data-testid="power-btn"]')).toHaveCount(0);
  await expect(page.getByTestId('progress-btn')).toHaveCount(0);
  await expect(page.getByTestId('progress-modal')).toHaveCount(0);
  await expect(page.getByTestId('audio-toggle-btn')).toHaveCount(0);
  await expect(page.getByTestId('restart-btn')).toHaveCount(0);
  // Bottom hints & action strips under System Unit completely removed
  await expect(page.locator('.overview-status-bar')).toHaveCount(0);
  await expect(page.locator('[data-testid^="closeup-strip-"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Сброс ракурса' })).toHaveCount(0);
  // Monitor yaw/face badge, bezel/rear power buttons, and PC cable dropdowns completely removed
  await expect(page.locator('.monitor-yaw-badge')).toHaveCount(0);
  await expect(page.getByTestId('monitor-bezel-power-btn')).toHaveCount(0);
  await expect(page.getByTestId('monitor-rear-power-btn')).toHaveCount(0);
  await expect(page.getByTestId('monitor-rear-cable-target')).toHaveCount(0);
  await expect(page.getByTestId('monitor-rear-cable-port')).toHaveCount(0);
}

async function loadPresetFromWorkbench(
  page: Page,
  preset: 'working' | 'random' | 'empty',
) {
  const drawer = page.getByTestId('workbench-drawer');
  const alreadyOpen = await drawer.isVisible().catch(() => false);
  if (!alreadyOpen) {
    await page.getByTestId('workbench-toggle-btn').click();
    await expect(drawer).toBeVisible();
  }
  await expect(drawer.getByTestId('preset-working-btn')).toBeVisible();
  await expect(drawer.getByTestId('preset-random-btn')).toBeVisible();
  await expect(drawer.getByTestId('preset-empty-btn')).toBeVisible();
  await drawer.getByTestId(`preset-${preset}-btn`).click();
  if (!alreadyOpen) {
    await page.getByTestId('workbench-close-btn').click();
    await expect(drawer).toHaveCount(0);
  }
}

async function openZoneFromOverview(
  page: Page,
  nodeTestId:
    | 'case-node-cpu-ram'
    | 'case-node-power-panel'
    | 'case-node-gpu-pcie'
    | 'case-node-storage'
    | 'case-node-psu-io',
  expectedZone: 'cpu_ram' | 'power_panel' | 'gpu_pcie' | 'storage' | 'psu_io',
) {
  const backBtn = page.getByTestId('system-unit-back-btn');
  if (await backBtn.isVisible()) {
    await backBtn.click();
    await page.waitForTimeout(450);
  }
  await expect(page.getByTestId('case-3d-stage')).toBeVisible();
  await page.getByTestId(nodeTestId).click();
  await expect(page.getByTestId(`closeup-zone-${expectedZone}`)).toBeVisible();
  await expect(backBtn).toBeVisible();
}

async function assertResponsiveLayout(
  page: Page,
  contextLabel: string,
  minButtonHeight = 31.5,
) {
  await page.evaluate(async () => {
    const anims = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(anims.map((a) => a.finished.catch(() => {})));
  });

  const report = await page.evaluate((minHeight) => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    const issues: string[] = [];

    if (scrollWidth > innerWidth) {
      issues.push(
        `Horizontal overflow: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`,
      );
    }

    const containers = [
      '.topbar',
      '.system-unit-panel',
      '.monitor-3d-stage',
      '.workbench-drawer',
      '.mobile-panel-tabs',
    ];

    for (const selector of containers) {
      const container = document.querySelector(selector);
      if (!container) continue;
      const containerStyle = window.getComputedStyle(container);
      if (
        containerStyle.display === 'none' ||
        containerStyle.visibility === 'hidden'
      ) {
        continue;
      }

      const controls = Array.from(
        container.querySelectorAll(
          'button:not(.chip-remove):not(.chip-manage), select',
        ),
      );
      const visibleRects: { label: string; rect: DOMRect }[] = [];

      for (const el of controls) {
        if (el.closest('.is-inactive')) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const scrollPort = el.closest('.catalog-list, .monitor-screen');
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;

        if (scrollPort) {
          const listRect = scrollPort.getBoundingClientRect();
          if (rect.bottom <= listRect.top || rect.top >= listRect.bottom) {
            continue;
          }
        }

        const label =
          el.getAttribute('data-testid') ||
          el.getAttribute('aria-label') ||
          el.textContent?.trim().slice(0, 24) ||
          el.tagName;

        if (rect.width <= 0 || rect.height <= 0) {
          issues.push(`${selector} -> ${label} has zero size`);
        }
        if (rect.height < minHeight) {
          issues.push(
            `${selector} -> ${label} height ${rect.height.toFixed(1)}px < ${minHeight}px`,
          );
        }
        if (rect.left < -1 || rect.right > innerWidth + 1) {
          issues.push(
            `${selector} -> ${label} clipped horizontally: left=${rect.left.toFixed(1)}, right=${rect.right.toFixed(1)}, innerWidth=${innerWidth}`,
          );
        }

        const parentBound =
          el.closest('.zone-card') ??
          el.closest('.workbench-drawer') ??
          el.closest('.panel');
        if (parentBound) {
          const parentRect = parentBound.getBoundingClientRect();
          if (
            rect.left < parentRect.left - 1 ||
            rect.right > parentRect.right + 1
          ) {
            issues.push(
              `${selector} -> ${label} overflows parent container: control=[${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}], parent=[${parentRect.left.toFixed(1)}, ${parentRect.right.toFixed(1)}]`,
            );
          }
        }

        visibleRects.push({ label, rect });
      }

      for (let i = 0; i < visibleRects.length; i += 1) {
        for (let j = i + 1; j < visibleRects.length; j += 1) {
          const a = visibleRects[i];
          const b = visibleRects[j];
          const overlapX =
            Math.min(a.rect.right, b.rect.right) -
            Math.max(a.rect.left, b.rect.left);
          const overlapY =
            Math.min(a.rect.bottom, b.rect.bottom) -
            Math.max(a.rect.top, b.rect.top);
          if (overlapX > 2 && overlapY > 2) {
            issues.push(
              `${selector} overlap between "${a.label}" and "${b.label}" (${overlapX.toFixed(1)}x${overlapY.toFixed(1)}px)`,
            );
          }
        }
      }
    }

    return { scrollWidth, innerWidth, issues };
  }, minButtonHeight);

  expect(report.issues, `Layout issues at ${contextLabel}`).toEqual([]);
}

async function assert3DSceneClean(page: Page, zoneLabel: string) {
  await page.waitForTimeout(180);
  const issues = await page.evaluate((zone) => {
    const errs: string[] = [];
    const viewport = document.querySelector<HTMLElement>('.scene3d-viewport');
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="pc-case-3d-canvas"]',
    );
    if (!viewport || !canvas) {
      return [`[${zone}] Missing 3D viewport or WebGL canvas`];
    }

    if (viewport.getAttribute('data-webgl') !== 'true') {
      errs.push(`[${zone}] WebGL 3D renderer is not active`);
    }

    const vRect = viewport.getBoundingClientRect();
    const cRect = canvas.getBoundingClientRect();
    if (cRect.width < 200 || cRect.height < 200) {
      errs.push(
        `[${zone}] 3D canvas too small: ${cRect.width.toFixed(0)}x${cRect.height.toFixed(0)}`,
      );
    }

    // Verify the WebGL canvas actually rendered non-blank 3D content
    try {
      const dataUrl = canvas.toDataURL('image/png');
      if (!dataUrl || dataUrl.length < 3000) {
        errs.push(`[${zone}] 3D WebGL canvas appears blank (dataUrl len=${dataUrl?.length ?? 0})`);
      }
    } catch (e) {
      errs.push(`[${zone}] Failed to sample 3D canvas: ${String(e)}`);
    }

    // Verify zero green .scene3d-port-tag / .scene3d-leader-tag pills anywhere across all zones
    const pins = Array.from(
      viewport.querySelectorAll<HTMLButtonElement>('.scene3d-pin'),
    );
    const portTags = Array.from(
      viewport.querySelectorAll<HTMLElement>('.scene3d-port-tag, .scene3d-leader-tag'),
    );

    if (portTags.length > 0) {
      errs.push(`[${zone}] Green .scene3d-port-tag / .scene3d-leader-tag must be completely removed (found ${portTags.length})`);
    }

    const rects: { label: string; r: DOMRect }[] = [];
    for (const pin of pins) {
      if (Number.parseFloat(window.getComputedStyle(pin).opacity || '1') < 0.05) {
        continue;
      }
      const r = pin.getBoundingClientRect();
      const label = pin.getAttribute('data-testid') || pin.textContent?.trim() || 'pin';
      if (r.width === 0 || r.height === 0) {
        errs.push(`[${zone}] 3D pin "${label}" has zero dimensions`);
        continue;
      }
      if (
        r.left < vRect.left - 2 ||
        r.right > vRect.right + 2 ||
        r.top < vRect.top - 2 ||
        r.bottom > vRect.bottom + 2
      ) {
        errs.push(
          `[${zone}] 3D pin "${label}" escapes viewport: [${r.left.toFixed(1)},${r.top.toFixed(1)},${r.right.toFixed(1)},${r.bottom.toFixed(1)}] vs [${vRect.left.toFixed(1)},${vRect.top.toFixed(1)},${vRect.right.toFixed(1)},${vRect.bottom.toFixed(1)}]`,
        );
      }
      rects.push({ label, r });
    }

    for (const tag of portTags) {
      const style = window.getComputedStyle(tag);
      const label = tag.getAttribute('data-testid') || tag.textContent?.trim() || 'port-tag';
      if (style.pointerEvents !== 'none') {
        errs.push(`[${zone}] .scene3d-port-tag "${label}" must have pointer-events: none (got ${style.pointerEvents})`);
      }
      if (Number.parseFloat(style.opacity || '1') < 0.05) {
        continue;
      }
      const r = tag.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        errs.push(`[${zone}] 3D port tag "${label}" has zero dimensions`);
        continue;
      }
      if (
        r.left < vRect.left - 2 ||
        r.right > vRect.right + 2 ||
        r.top < vRect.top - 2 ||
        r.bottom > vRect.bottom + 2
      ) {
        errs.push(
          `[${zone}] 3D port tag "${label}" escapes viewport: [${r.left.toFixed(1)},${r.top.toFixed(1)},${r.right.toFixed(1)},${r.bottom.toFixed(1)}] vs [${vRect.left.toFixed(1)},${vRect.top.toFixed(1)},${vRect.right.toFixed(1)},${vRect.bottom.toFixed(1)}]`,
        );
      }
      rects.push({ label: `tag:${label}`, r });
    }

    // In close-ups, prominent ← Обзор 3D button must sit inside viewport top-left without colliding with zoom chip or pins
    const backBtn = document.querySelector<HTMLElement>('[data-testid="system-unit-back-btn"]');
    if (backBtn && window.getComputedStyle(backBtn).display !== 'none') {
      const br = backBtn.getBoundingClientRect();
      if (br.left < vRect.left - 2 || br.top < vRect.top - 2 || br.right > vRect.right + 2) {
        errs.push(`[${zone}] system-unit-back-btn escapes 3D viewport`);
      }
      const zoomChip = viewport.querySelector<HTMLElement>('[data-testid="scene3d-zoom-readout"]');
      if (zoomChip) {
        const zr = zoomChip.getBoundingClientRect();
        const ox = Math.min(br.right, zr.right) - Math.max(br.left, zr.left);
        const oy = Math.min(br.bottom, zr.bottom) - Math.max(br.top, zr.top);
        if (ox > 1 && oy > 1) {
          errs.push(`[${zone}] system-unit-back-btn overlaps scene3d-zoom-readout`);
        }
      }
      rects.push({ label: 'system-unit-back-btn', r: br });
    }

    if (viewport.getAttribute('data-camera-zone') === 'storage') {
      const sataPins = pins.filter((pin) => {
        const tid = pin.getAttribute('data-testid') ?? '';
        return tid.startsWith('svg-sata-data-') || tid.startsWith('svg-sata-power-');
      });
      for (const pin of sataPins) {
        const tid = pin.getAttribute('data-testid') ?? 'sata-pin';
        const parts = Array.from(pin.querySelectorAll<HTMLElement>('strong, small'));
        for (const part of parts) {
          if (part.scrollWidth > part.clientWidth + 1) {
            errs.push(
              `[${zone}] SATA label "${tid}" truncated (${part.textContent}): scrollWidth=${part.scrollWidth} > clientWidth=${part.clientWidth}`,
            );
          }
        }
      }
    }

    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ox > 2 && oy > 2) {
          errs.push(
            `[${zone}] 3D overlay overlap: "${a.label}" vs "${b.label}" (${ox.toFixed(1)}x${oy.toFixed(1)}px)`,
          );
        }
      }
    }

    return errs;
  }, zoneLabel);

  expect(issues, `3D scene issues in ${zoneLabel}`).toEqual([]);
}

async function rotateMonitorByDrag(
  page: Page,
  targetFace: 'rear' | 'front',
  direction: 'right' | 'left' = 'right',
) {
  const monitorBody = page.getByTestId('monitor-3d-body');
  const vpBox = await page.locator('.monitor-3d-viewport').boundingBox();
  expect(vpBox).not.toBeNull();
  const y = vpBox!.y + vpBox!.height * 0.25;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const face = await monitorBody.getAttribute('data-face');
    const yaw = Number(await monitorBody.getAttribute('data-yaw'));
    if (
      face === targetFace &&
      ((targetFace === 'rear' && yaw >= 170) ||
        (targetFace === 'front' && yaw <= 10))
    ) {
      break;
    }
    const neededDeg = targetFace === 'rear' ? 180 - yaw : yaw;
    const delta = Math.min(
      Math.max(40, Math.round(neededDeg / 0.85)),
      vpBox!.width - 48,
    );
    const startX =
      direction === 'right' ? vpBox!.x + 24 : vpBox!.x + vpBox!.width - 24;
    const endX = direction === 'right' ? startX + delta : startX - delta;

    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(endX, y, { steps: 14 });
    await page.mouse.up();
    await page.waitForTimeout(160);
  }
  await expect(monitorBody).toHaveAttribute('data-face', targetFace);
}

async function clickMonitorRearAcCord(page: Page) {
  const monCanvasBox = await page.getByTestId('monitor-3d-canvas').boundingBox();
  expect(monCanvasBox).not.toBeNull();
  for (const [fx, fy] of [
    [0.71, 0.47],
    [0.72, 0.73],
    [0.70, 0.52],
    [0.68, 0.47],
    [0.74, 0.70],
  ] as const) {
    const mx = monCanvasBox!.x + monCanvasBox!.width * fx;
    const my = monCanvasBox!.y + monCanvasBox!.height * fy;
    await page.mouse.move(mx, my);
    await page.waitForTimeout(45);
    const hudText = await page.evaluate(
      () => document.querySelector('[data-testid="monitor-3d-hover-hud"]')?.textContent ?? '',
    );
    if (hudText.includes('220V IEC C14')) {
      await page.mouse.click(mx, my);
      await page.waitForTimeout(120);
      return;
    }
  }
  throw new Error('Could not hit 3D monitor 220V IEC C14 cord/socket on rear canvas');
}

async function assertMonitor3DSceneClean(
  page: Page,
  poseLabel: string,
  expectedFace: 'front' | 'rear',
) {
  await page.waitForTimeout(180);
  const issues = await page.evaluate(
    ({ pose, face }) => {
      const errs: string[] = [];
      const viewport = document.querySelector<HTMLElement>('.monitor-3d-viewport');
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid="monitor-3d-canvas"]',
      );
      const body = document.querySelector<HTMLElement>('[data-testid="monitor-3d-body"]');
      const frontFace = document.querySelector<HTMLElement>(
        '[data-testid="monitor-front-face"]',
      );
      const rearPanel = document.querySelector<HTMLElement>(
        '[data-testid="monitor-rear-panel"]',
      );

      if (!viewport || !canvas || !body || !frontFace || !rearPanel) {
        return [`[${pose}] Missing monitor 3D DOM nodes`];
      }

      if (viewport.getAttribute('data-webgl') !== 'true') {
        errs.push(`[${pose}] Monitor WebGL 3D renderer is not active`);
      }

      if (body.getAttribute('data-face') !== face) {
        errs.push(
          `[${pose}] Expected data-face="${face}", got "${body.getAttribute('data-face')}"`,
        );
      }

      // Removed toolbar controls must stay absent
      if (document.querySelector('[data-testid="monitor-rotate-slider"]')) {
        errs.push(`[${pose}] Removed monitor-rotate-slider is still rendered`);
      }
      if (document.querySelector('[data-testid="monitor-rotate-toggle-btn"]')) {
        errs.push(`[${pose}] Removed monitor-rotate-toggle-btn is still rendered`);
      }

      const vRect = viewport.getBoundingClientRect();
      const cRect = canvas.getBoundingClientRect();
      if (vRect.left < -1 || vRect.right > window.innerWidth + 1) {
        errs.push(
          `[${pose}] .monitor-3d-viewport clips horizontally: [${vRect.left.toFixed(1)}, ${vRect.right.toFixed(1)}] vs innerWidth=${window.innerWidth}`,
        );
      }
      if (cRect.width < 200 || cRect.height < 200) {
        errs.push(
          `[${pose}] Monitor 3D canvas too small: ${cRect.width.toFixed(0)}x${cRect.height.toFixed(0)}`,
        );
      }

      try {
        const dataUrl = canvas.toDataURL('image/png');
        if (!dataUrl || dataUrl.length < 3000) {
          errs.push(
            `[${pose}] Monitor 3D WebGL canvas appears blank (dataUrl len=${dataUrl?.length ?? 0})`,
          );
        }
      } catch (e) {
        errs.push(`[${pose}] Failed to sample Monitor 3D canvas: ${String(e)}`);
      }

      // Zero blocking white pills over the monitor 3D ports on BOTH front and rear faces!
      const pins = Array.from(
        viewport.querySelectorAll<HTMLButtonElement>('.scene3d-pin'),
      );
      const tags = Array.from(
        viewport.querySelectorAll<HTMLElement>('.scene3d-port-tag'),
      );
      if (pins.length > 0 || tags.length > 0) {
        errs.push(
          `[${pose}] Blocking pins/tags must NOT sit over the 3D monitor ports (pins=${pins.length}, tags=${tags.length})`,
        );
      }

      const frontStyle = window.getComputedStyle(frontFace);

      if (face === 'front') {
        if (frontStyle.visibility !== 'visible') {
          errs.push(`[${pose}] Front face must be visible on front pose`);
        }
        const fRect = frontFace.getBoundingClientRect();
        if (
          fRect.width < 120 ||
          fRect.height < 100 ||
          fRect.left < vRect.left - 2 ||
          fRect.right > vRect.right + 2 ||
          fRect.top < vRect.top - 2 ||
          fRect.bottom > vRect.bottom + 2
        ) {
          errs.push(
            `[${pose}] Front overlay quad out of viewport bounds: [${fRect.left.toFixed(1)},${fRect.top.toFixed(1)},${fRect.right.toFixed(1)},${fRect.bottom.toFixed(1)}] vs [${vRect.left.toFixed(1)},${vRect.top.toFixed(1)},${vRect.right.toFixed(1)},${vRect.bottom.toFixed(1)}]`,
          );
        }
      } else {
        if (frontStyle.visibility !== 'hidden') {
          errs.push(`[${pose}] Front face must be hidden on rear pose`);
        }
        const rearStyle = window.getComputedStyle(rearPanel);
        if (rearStyle.display === 'none') {
          errs.push(`[${pose}] Compact rear panel must be visible on rear pose`);
        }
      }

      return errs;
    },
    { pose: poseLabel, face: expectedFace },
  );

  expect(issues, `Monitor 3D issues at ${poseLabel}`).toEqual([]);
}

test.describe('PC Repair Simulator — 3D Case, 3D Monitor, Collapsible Workbench, BIOS, 5-Step OOBE OS Install & Responsive Layout', () => {
  test('renders collapsible Workbench Drawer, removes all quick-jump tabs, navigates all 5 3D case zones, and keeps banners non-occluding inside drawer', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await expect(page.getByTestId('topbar')).toBeVisible();
    await expect(page.getByTestId('case-3d-stage')).toBeVisible();
    await expect(page.getByTestId('pc-case-3d-canvas')).toBeVisible();
    await expect(page.getByTestId('monitor-3d-stage')).toBeVisible();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();

    // Desktop 1440x900: single-row sleek TopBar, enlarged viewports filling screen, zero vertical clipping, tactile power button centered inside POST-card bar above System Unit
    const desktopMetrics = await page.evaluate(() => ({
      topbarH: document.querySelector('.topbar')?.getBoundingClientRect().height ?? 999,
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      pcVpRect: document.querySelector('.scene3d-viewport')?.getBoundingClientRect(),
      monVpRect: document.querySelector('.monitor-3d-viewport')?.getBoundingClientRect(),
      postBarRect: document.querySelector('.post-card-bar')?.getBoundingClientRect(),
      postBoardRect: document.querySelector('.post-card-board')?.getBoundingClientRect(),
      postRightRect: document.querySelector('.post-card-right')?.getBoundingClientRect(),
      powerRect: document.querySelector('.post-card-bar [data-testid="power-btn"]')?.getBoundingClientRect(),
      powerSvgCount: document.querySelectorAll('.post-card-bar [data-testid="power-btn"] svg').length,
    }));
    expect(desktopMetrics.topbarH).toBeLessThanOrEqual(66);
    expect(desktopMetrics.scrollH).toBeLessThanOrEqual(desktopMetrics.innerH + 4);
    expect(desktopMetrics.pcVpRect?.height ?? 0).toBeGreaterThanOrEqual(680);
    expect(desktopMetrics.monVpRect?.height ?? 0).toBeGreaterThanOrEqual(680);
    expect(desktopMetrics.powerSvgCount).toBe(1);
    expect(desktopMetrics.powerRect?.bottom ?? 9999).toBeLessThanOrEqual(
      (desktopMetrics.pcVpRect?.top ?? 0) + 2,
    );
    expect(desktopMetrics.powerRect?.left ?? 0).toBeGreaterThanOrEqual(
      (desktopMetrics.postBoardRect?.right ?? 9999) - 1,
    );
    expect(desktopMetrics.powerRect?.right ?? 9999).toBeLessThanOrEqual(
      (desktopMetrics.postRightRect?.left ?? 0) + 1,
    );
    expect(desktopMetrics.powerRect?.top ?? 0).toBeGreaterThanOrEqual(
      (desktopMetrics.postBarRect?.top ?? 9999) - 1,
    );
    expect(desktopMetrics.powerRect?.bottom ?? 9999).toBeLessThanOrEqual(
      (desktopMetrics.postBarRect?.bottom ?? 0) + 1,
    );
    await expect(page.locator('.post-card-bar [data-testid="power-btn"]')).toContainText('Включить ПК');
    await expect(page.getByTestId('monitor-open-rear-btn')).toHaveCount(0);
    await assert3DSceneClean(page, 'overview (1440x900)');
    await assertMonitor3DSceneClean(page, 'monitor front 0° (1440x900)', 'front');

    // Workbench drawer is closed/unmounted by default; zero quick-jump zone tabs or deprecated TopBar/bottom-strip controls exist
    await expect(page.getByTestId('workbench-drawer')).toHaveCount(0);
    await expect(page.getByTestId('workbench-toggle-btn')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await assertNoQuickJumpTabs(page);
    await assertDeprecatedControlsRemoved(page);

    // Random scenario button prominent & scenario selector lists all 37 fault scenarios (+1 placeholder)
    await expect(page.getByTestId('random-fault-btn')).toBeVisible();
    await expect(page.locator('[data-testid="fault-select"] option')).toHaveCount(38);

    // Direct-click all 5 inspectable 3D case nodes and return via system-unit-back-btn
    const zones: Array<{
      nodeTestId:
        | 'case-node-cpu-ram'
        | 'case-node-power-panel'
        | 'case-node-gpu-pcie'
        | 'case-node-storage'
        | 'case-node-psu-io';
      zone: 'cpu_ram' | 'power_panel' | 'gpu_pcie' | 'storage' | 'psu_io';
    }> = [
      { nodeTestId: 'case-node-cpu-ram', zone: 'cpu_ram' },
      { nodeTestId: 'case-node-power-panel', zone: 'power_panel' },
      { nodeTestId: 'case-node-gpu-pcie', zone: 'gpu_pcie' },
      { nodeTestId: 'case-node-storage', zone: 'storage' },
      { nodeTestId: 'case-node-psu-io', zone: 'psu_io' },
    ];

    for (const item of zones) {
      await openZoneFromOverview(page, item.nodeTestId, item.zone);
      await assert3DSceneClean(page, `Test1 ${item.zone}`);
      await expect(page.locator('.scene3d-port-tag')).toHaveCount(0);
      await expect(page.locator('.scene3d-leader-tag')).toHaveCount(0);
      if (item.zone === 'cpu_ram') {
        await expect(page.getByTestId('svg-cpu-fan-plug')).toContainText('CPU_FAN 4-pin');
        await expect(page.getByTestId('svg-cooler-mount')).toBeVisible();
      } else if (item.zone === 'power_panel') {
        await expect(page.getByTestId('svg-atx-24pin-plug')).toContainText('ATX_PWR1 24-pin');
        await expect(page.getByTestId('svg-eps-cpu-plug')).toContainText('CPU_PWR1 8-pin');
        await expect(page.getByTestId('svg-fpanel-pwr-plug')).toContainText('JFP1 / F_PANEL');
        await expect(page.getByTestId('svg-cmos-battery')).toBeVisible();
      } else if (item.zone === 'gpu_pcie') {
        await expect(page.getByTestId('svg-gpu-seat')).toContainText('PCIe x16');
        await expect(page.getByTestId('svg-gpu-power-plug')).toContainText('PCIe 6+2 pin');
      } else if (item.zone === 'storage') {
        await expect(page.getByTestId('svg-sata-data-drive-1')).toContainText('7-pin SATA Data');
        await expect(page.getByTestId('svg-sata-power-drive-1')).toContainText('15-pin SATA Power');
      } else if (item.zone === 'psu_io') {
        await expect(page.getByTestId('svg-ac-cord')).toContainText('220V IEC C14');
        await expect(page.getByTestId('svg-psu-switch')).toContainText('I / O');
        await expect(page.getByTestId('svg-usb-keyboard')).toBeVisible();
        await expect(page.getByTestId('svg-usb-mouse')).toBeVisible();
        await expect(page.getByTestId('svg-ethernet')).toBeVisible();
        await expect(page.getByTestId('svg-bootable-usb')).toBeVisible();
        await expect(page.getByTestId('scene3d-zoom-readout')).toContainText('1.0×');

        // Mouse-wheel zoom on PC Rear Panel reaches full 4.0x smoothly without scrolling page
        const vpBox = await page.locator('.scene3d-viewport').boundingBox();
        expect(vpBox).not.toBeNull();
        await page.mouse.move(vpBox!.x + vpBox!.width * 0.5, vpBox!.y + vpBox!.height * 0.48);
        for (let step = 0; step < 12; step += 1) {
          await page.mouse.wheel(0, -140);
          await page.waitForTimeout(30);
        }
        await expect(page.locator('.scene3d-viewport')).toHaveAttribute(
          'data-camera-zoom',
          '4.00',
        );
        await expect(page.getByTestId('scene3d-zoom-readout')).toContainText('4.0×');
        await expect(page.getByTestId('scene3d-zoom-readout')).toHaveClass(/is-zoomed/);
        const scrollAfterWheel = await page.evaluate(() => window.scrollY);
        expect(scrollAfterWheel).toBe(0);
        await assert3DSceneClean(page, 'Test1 psu_io zoomed 4.0x');

        // Zoom back out smoothly to 1.0x
        for (let step = 0; step < 14; step += 1) {
          await page.mouse.wheel(0, 160);
          await page.waitForTimeout(25);
        }
        await expect(page.locator('.scene3d-viewport')).toHaveAttribute(
          'data-camera-zoom',
          '1.00',
        );
      }
      await page.getByTestId('system-unit-back-btn').click();
      await expect(page.getByTestId('case-3d-stage')).toBeVisible();
    }

    // Workbench Drawer open & close via close button and Escape
    await page.getByTestId('workbench-toggle-btn').click();
    const drawer = page.getByTestId('workbench-drawer');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('workbench-toggle-btn')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await assertNoQuickJumpTabs(page);

    await page.getByTestId('workbench-close-btn').click();
    await expect(drawer).toHaveCount(0);

    await page.getByTestId('workbench-toggle-btn').click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // Random Free Build preset inside Workbench Drawer generates a valid compatible rig that boots cleanly
    await loadPresetFromWorkbench(page, 'random');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();
    await page.getByTestId('power-btn').click();

    // Compatibility blocking inside Workbench Drawer without occluding workbench-close-btn
    await page.getByTestId('workbench-toggle-btn').click();
    await expect(drawer).toBeVisible();
    await drawer.getByTestId('preset-empty-btn').click();
    await page.getByTestId('catalog-category-motherboard').click();
    await page.getByTestId('catalog-item-mb-msi-pro-b660m-a-d4').click();

    await page.getByTestId('catalog-category-ram').click();
    await page.getByTestId('catalog-item-ram-ddr3-8g-1600').click();
    const compatBanner = drawer.getByTestId('compatibility-error-banner');
    await expect(compatBanner).toBeVisible();
    await expect(compatBanner).toContainText('DDR3-KEY');
    await expect(compatBanner).toContainText('DDR4-KEY');

    // Outer .banners-stack is suppressed while drawer is open and close button stays clear
    await expect(page.locator('.banners-stack')).toHaveCount(0);
    const closeBox = await page
      .getByTestId('workbench-close-btn')
      .boundingBox();
    const compatBox = await compatBanner.boundingBox();
    expect(closeBox).not.toBeNull();
    expect(compatBox).not.toBeNull();
    expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(
      compatBox!.y + 1,
    );

    await page.getByTestId('catalog-category-cpu').click();
    await page.getByTestId('catalog-item-cpu-r5-5600x').click();
    await expect(compatBanner).toContainText('AM4');

    // Load working preset from inside Workbench Drawer, close drawer, and verify Power-On Safety Guard
    await drawer.getByTestId('preset-working-btn').click();
    await page.getByTestId('workbench-close-btn').click();
    await expect(drawer).toHaveCount(0);

    // Power-On Safety Guard banner inside drawer & sticky outside drawer once closed
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();

    await page.getByTestId('workbench-toggle-btn').click();
    await expect(drawer).toBeVisible();
    await page.getByTestId('catalog-category-cpu').click();
    await page.getByTestId('catalog-item-cpu-i5-13400').click();
    const safetyBannerInDrawer = drawer.getByTestId('power-safety-banner');
    await expect(safetyBannerInDrawer).toBeVisible();
    await expect(safetyBannerInDrawer).toContainText('Сначала выключите ПК');
    await expect(safetyBannerInDrawer).toHaveAttribute('data-pulse-id', '1');
    const flashAnimName = await safetyBannerInDrawer.evaluate(
      (el) => window.getComputedStyle(el).animationName,
    );
    expect(flashAnimName).toContain('safety-banner-flash');

    // Repeated GPU install attempts while scrolled down in catalog keep safety banner pinned visible & strictly increment data-pulse-id (1 -> 2 -> 3)
    await page.getByTestId('catalog-category-gpu').click();
    await page.getByTestId('catalog-item-gpu-rtx-3060').click();
    await expect(safetyBannerInDrawer).toHaveAttribute('data-pulse-id', '2');
    await page.getByTestId('catalog-item-gpu-rtx-4060').click();
    await expect(safetyBannerInDrawer).toHaveAttribute('data-pulse-id', '3');
    await expect(safetyBannerInDrawer).toBeInViewport();
    await expect(page.locator('.banners-stack')).toHaveCount(0);

    const safetyBox = await safetyBannerInDrawer.boundingBox();
    const closeBox2 = await page
      .getByTestId('workbench-close-btn')
      .boundingBox();
    expect(safetyBox).not.toBeNull();
    expect(closeBox2).not.toBeNull();
    expect(closeBox2!.y + closeBox2!.height).toBeLessThanOrEqual(
      safetyBox!.y + 1,
    );

    await page.getByTestId('workbench-close-btn').click();
    await expect(drawer).toHaveCount(0);
    await expect(
      page.locator('.banners-stack').getByTestId('power-safety-banner'),
    ).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 600 });
    await page.evaluate(() => window.scrollTo(0, 380));
    const stickyMetrics = await page.locator('.banners-stack').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        position: window.getComputedStyle(el).position,
        scrollY: window.scrollY,
        top: r.top,
      };
    });
    expect(stickyMetrics.position).toBe('sticky');
    expect(stickyMetrics.scrollY).toBeGreaterThan(100);
    expect(stickyMetrics.top).toBeGreaterThanOrEqual(0);
    expect(stickyMetrics.top).toBeLessThanOrEqual(24);

    expect(errors).toEqual([]);
  });

  test('operates 3D Monitor rotation, rear ports/power/cable controls, BIOS 4 tabs, and full 5-step OOBE OS installation', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Power on working preset -> verify POST-card code A2, splash -> 3D monitor rotation & rear panel
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      '--',
    );
    await page.getByTestId('power-btn').click();
    const postLogo = page.getByTestId('monitor-phase-post_logo');
    await expect(postLogo).toBeVisible();
    await expect(postLogo).toContainText('Intel Core i5-12400F');
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      'A2',
    );

    // 1. Rotate to +45° and assert zero-reflow invariant (frontFace width/height/left/top stay pixel-identical & POST buttons stay on 1 row!)
    const monitorBody = page.getByTestId('monitor-3d-body');
    await expect(monitorBody).toHaveAttribute('data-face', 'front');
    await expect(page.getByTestId('monitor-rotate-slider')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rotate-toggle-btn')).toHaveCount(0);
    await assertMonitor3DSceneClean(page, 'test2 front 0°', 'front');

    const frontStyleAt0 = await page.evaluate(() => {
      const f = document.querySelector<HTMLElement>('[data-testid="monitor-front-face"]');
      const btns = Array.from(document.querySelectorAll<HTMLElement>('.post-actions button'));
      return {
        left: f?.style.left,
        top: f?.style.top,
        width: f?.style.width,
        height: f?.style.height,
        btnTopSpread:
          btns.length >= 3
            ? Math.max(...btns.map((b) => b.offsetTop)) - Math.min(...btns.map((b) => b.offsetTop))
            : 999,
      };
    });
    expect(frontStyleAt0.btnTopSpread).toBeLessThanOrEqual(2);

    const monVp45 = await page.locator('.monitor-3d-viewport').boundingBox();
    expect(monVp45).not.toBeNull();
    const dragStartX = monVp45!.x + monVp45!.width * 0.3;
    const dragY = monVp45!.y + monVp45!.height * 0.25;
    await page.mouse.move(dragStartX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragStartX + Math.round(45 / 0.85), dragY, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(180);

    const frontStyleAt45 = await page.evaluate(() => {
      const f = document.querySelector<HTMLElement>('[data-testid="monitor-front-face"]');
      const btns = Array.from(document.querySelectorAll<HTMLElement>('.post-actions button'));
      return {
        left: f?.style.left,
        top: f?.style.top,
        width: f?.style.width,
        height: f?.style.height,
        transform: f?.style.transform ?? '',
        btnTopSpread:
          btns.length >= 3
            ? Math.max(...btns.map((b) => b.offsetTop)) - Math.min(...btns.map((b) => b.offsetTop))
            : 999,
      };
    });
    expect(frontStyleAt45.transform.startsWith('matrix3d(')).toBe(true);
    expect(frontStyleAt45.width).toBe(frontStyleAt0.width);
    expect(frontStyleAt45.height).toBe(frontStyleAt0.height);
    expect(frontStyleAt45.left).toBe(frontStyleAt0.left);
    expect(frontStyleAt45.top).toBe(frontStyleAt0.top);
    expect(frontStyleAt45.btnTopSpread).toBeLessThanOrEqual(2);

    // Drag back to 0° then continue to rear 180° without text selection
    await page.mouse.move(dragStartX + Math.round(45 / 0.85), dragY);
    await page.mouse.down();
    await page.mouse.move(dragStartX, dragY, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(160);
    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-panel')).toBeVisible();
    await expect(page.getByTestId('monitor-front-face')).toHaveCSS(
      'visibility',
      'hidden',
    );
    await assertMonitor3DSceneClean(page, 'test2 rear 180°', 'rear');
    const rearHeightMetrics = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }));
    expect(rearHeightMetrics.scrollH).toBeLessThanOrEqual(rearHeightMetrics.innerH + 4);

    // Minimal monitor rear panel exposes ONLY Видеовход монитора (HDMI + DisplayPort) — zero power btn, zero PC cable dropdowns, zero yaw badge!
    await expect(page.locator('.monitor-yaw-badge')).toHaveCount(0);
    await expect(page.getByTestId('monitor-bezel-power-btn')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rear-power-btn')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rear-cable-target')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rear-cable-port')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rear-input-VGA')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rear-panel')).toContainText('Видеовход монитора');
    await expect(page.getByTestId('monitor-rear-panel')).not.toContainText(/Видеовыход на ПК|Разъём кабеля|VESA|VGA|DVI-D/i);

    // Click bare 3D DisplayPort & HDMI ports directly on the zoomed-in 180° rear canvas
    const monCanvasBox = await page
      .getByTestId('monitor-3d-canvas')
      .boundingBox();
    expect(monCanvasBox).not.toBeNull();
    let dpClicked = false;
    for (const fy of [0.60, 0.64, 0.56, 0.68, 0.52]) {
      const mx = monCanvasBox!.x + monCanvasBox!.width * 0.3;
      const my = monCanvasBox!.y + monCanvasBox!.height * fy;
      await page.mouse.move(mx, my);
      await page.waitForTimeout(45);
      const hudText = await page.evaluate(
        () => document.querySelector('[data-testid="monitor-3d-hover-hud"]')?.textContent ?? '',
      );
      if (hudText.includes('DisplayPort')) {
        await page.mouse.click(mx, my);
        dpClicked = true;
        break;
      }
    }
    expect(dpClicked, 'Expected bare 3D DisplayPort socket to be clickable').toBe(true);
    await expect(
      page.getByTestId('monitor-rear-input-DisplayPort'),
    ).toHaveAttribute('aria-pressed', 'true');

    let hdmiClicked = false;
    for (const fy of [0.40, 0.44, 0.36, 0.48, 0.32]) {
      const mx = monCanvasBox!.x + monCanvasBox!.width * 0.3;
      const my = monCanvasBox!.y + monCanvasBox!.height * fy;
      await page.mouse.move(mx, my);
      await page.waitForTimeout(45);
      const hudText = await page.evaluate(
        () => document.querySelector('[data-testid="monitor-3d-hover-hud"]')?.textContent ?? '',
      );
      if (hudText.includes('HDMI')) {
        await page.mouse.click(mx, my);
        hdmiClicked = true;
        break;
      }
    }
    expect(hdmiClicked, 'Expected bare 3D HDMI socket to be clickable').toBe(true);
    await expect(page.getByTestId('monitor-rear-input-HDMI')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Click bare 3D 220V IEC C14 power cord -> unplugs (monitor auto OFF) -> re-clicking hanging C13/socket plugs it back in (monitor auto ON)!
    await clickMonitorRearAcCord(page);
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    await rotateMonitorByDrag(page, 'rear', 'right');
    await clickMonitorRearAcCord(page);

    // Rotate back to front via leftward cursor drag -> POST logo is automatically restored!
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(postLogo).toBeVisible();
    await assertMonitor3DSceneClean(page, 'test2 back to front 0°', 'front');

    // 2. Bidirectional drag test: dragging LEFT from 0° also smoothly rotates to rear 180°, then right returns to 0°!
    await rotateMonitorByDrag(page, 'rear', 'left');
    await expect(page.getByTestId('monitor-rear-panel')).toBeVisible();
    await rotateMonitorByDrag(page, 'front', 'right');
    await expect(postLogo).toBeVisible();

    const selectionAfterDrag = await page.evaluate(
      () => window.getSelection()?.toString() ?? '',
    );
    expect(selectionAfterDrag).toBe('');

    // 3. No duplicate monitor-open-rear-btn, slider, or toggle button exists
    await expect(page.getByTestId('monitor-open-rear-btn')).toHaveCount(0);
    await assertMonitor3DSceneClean(page, 'test2 drag return 0°', 'front');

    // Enter BIOS -> check 4 tabs, POST codes ref modal, Hint modal (without jump button), Progress modal
    await page.getByTestId('post-bios-btn').click();
    const biosScreen = page.getByTestId('monitor-phase-bios');
    await expect(biosScreen).toBeVisible();
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      'A9',
    );
    await expect(biosScreen).toContainText('Crucial MX500');

    // Verify UEFI BIOS also has 0px layout reflow when rotated to +45°!
    const biosBox0 = await page.evaluate(() => {
      const f = document.querySelector<HTMLElement>('[data-testid="monitor-front-face"]');
      return { w: f?.style.width, h: f?.style.height, l: f?.style.left, t: f?.style.top };
    });
    await page.mouse.move(dragStartX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragStartX + Math.round(45 / 0.85), dragY, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(160);
    const biosBox45 = await page.evaluate(() => {
      const f = document.querySelector<HTMLElement>('[data-testid="monitor-front-face"]');
      return {
        w: f?.style.width,
        h: f?.style.height,
        l: f?.style.left,
        t: f?.style.top,
        transform: f?.style.transform ?? '',
      };
    });
    expect(biosBox45.transform.startsWith('matrix3d(')).toBe(true);
    expect(biosBox45.w).toBe(biosBox0.w);
    expect(biosBox45.h).toBe(biosBox0.h);
    expect(biosBox45.l).toBe(biosBox0.l);
    expect(biosBox45.t).toBe(biosBox0.t);
    await page.mouse.move(dragStartX + Math.round(45 / 0.85), dragY);
    await page.mouse.down();
    await page.mouse.move(dragStartX, dragY, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(160);

    await page.getByTestId('post-codes-ref-btn').click();
    const postModal = page.getByTestId('post-codes-modal');
    await expect(postModal).toBeVisible();
    await expect(postModal).toContainText('Сигнал спикера');
    await expect(postModal).toContainText('Тишина');
    await expect(postModal).toContainText('3 длинных сигнала');
    await expect(postModal).toContainText('1 длинный + 3 коротких сигнала');
    await expect(postModal).toContainText('2 коротких');
    await expect(postModal).toContainText('1 короткий сигнал');
    await expect(postModal).toContainText('d6');
    await expect(postModal).toContainText('F2');
    await expect(postModal).toContainText('A0');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('post-codes-modal')).toBeHidden();
    await expect(biosScreen).toBeVisible();

    await page.getByTestId('bios-tab-monitor').click();
    await expect(biosScreen).toContainText('1250 RPM');

    await page.getByTestId('hint-btn').click();
    await expect(page.getByTestId('hint-modal')).toBeVisible();
    await expect(page.getByTestId('hint-jump-zone-btn')).toHaveCount(0);
    await expect(page.getByTestId('hint-target-zone')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('hint-modal')).toBeHidden();
    await expect(biosScreen).toBeVisible();

    await expect(page.getByTestId('progress-btn')).toHaveCount(0);
    await expect(page.getByTestId('progress-modal')).toHaveCount(0);

    await page.getByTestId('bios-tab-boot').click();
    await expect(biosScreen).toContainText('Boot Option #1');
    await page.getByTestId('bios-tab-exit').click();
    await page.getByTestId('bios-discard-exit-btn').click();

    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toContainText(
      'Учебная ОС Pro',
    );

    // Power off, remove SATA drive via Workbench Drawer, install NVMe, attach USB via 3D Rear I/O, complete 5-step OOBE
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();

    await page.getByTestId('workbench-toggle-btn').click();
    await page.getByTestId('workbench-remove-drive-drive-1').click();
    await page.getByTestId('catalog-category-storage').click();
    await page.getByTestId('catalog-item-ssd-m2-970evo-500').click();
    await page.getByTestId('workbench-close-btn').click();

    await openZoneFromOverview(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-bootable-usb').click();

    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-bootmenu-btn').click();
    await expect(page.getByTestId('monitor-phase-boot_menu')).toBeVisible();
    await page.getByTestId('boot-menu-item-bootable_usb').click();

    await expect(page.getByTestId('monitor-phase-os_installer')).toBeVisible();
    await page
      .getByTestId('os-edition-select')
      .selectOption('alt_linux_workstation');
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-license-checkbox').check();
    await page.getByTestId('os-next-btn').click();

    await page.getByTestId('os-drive-drive-1').click();
    await page.getByTestId('os-format-btn').click();
    const gptTable = page.getByTestId('os-gpt-partition-table');
    await expect(gptTable).toBeVisible();
    await expect(gptTable).toContainText('EFI');
    await expect(gptTable).toContainText('ext4');
    await page.getByTestId('os-install-btn').click();

    await page.getByTestId('os-to-oobe-btn').click();
    await expect(page.getByTestId('os-oobe-form')).toBeVisible();
    await page.getByTestId('os-oobe-hostname').fill('COLLEGE-WS-12');
    await page.getByTestId('os-oobe-username').fill('petrov');
    await page.getByTestId('os-oobe-network-mode').selectOption('static');
    await page.getByTestId('os-oobe-ip').fill('192.168.42.10');
    await page.getByTestId('os-oobe-mask').fill('255.255.255.0');
    await page.getByTestId('os-oobe-gateway').fill('192.168.42.1');
    await page.getByTestId('os-finish-reboot-btn').click();

    const desktop = page.getByTestId('monitor-phase-os_desktop');
    await expect(desktop).toBeVisible();
    await expect(desktop).toContainText('Альт Линукс Рабочая станция');
    await expect(desktop).toContainText('COLLEGE-WS-12');
    await expect(desktop).toContainText('petrov');
    await expect(desktop).toContainText('192.168.42.10');
    await expect(desktop).toContainText('Samsung 970 EVO Plus');

    await desktop.getByRole('button', { name: 'Перезагрузка' }).click();
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('verifies real WebGL 3D rendering, camera transitions, and zero pin clipping/overlap across overview & all 5 close-up zones on default and longest-name builds', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    await assertNoQuickJumpTabs(page);
    await assert3DSceneClean(page, 'overview (default)');

    // Orbit-drag directly on the 3D WebGL canvas -> works cleanly without text selection and NEVER renders removed "Сброс ракурса" button
    const canvasBox = await page.getByTestId('pc-case-3d-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    await page.mouse.move(canvasBox!.x + 40, canvasBox!.y + canvasBox!.height - 40);
    await page.mouse.down();
    await page.mouse.move(canvasBox!.x + 170, canvasBox!.y + canvasBox!.height - 65, {
      steps: 8,
    });
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Сброс ракурса' })).toHaveCount(0);
    const canvasSelection = await page.evaluate(
      () => window.getSelection()?.toString() ?? '',
    );
    expect(canvasSelection).toBe('');

    const closeUpZones: Array<{
      nodeTestId:
        | 'case-node-cpu-ram'
        | 'case-node-power-panel'
        | 'case-node-gpu-pcie'
        | 'case-node-storage'
        | 'case-node-psu-io';
      zone: 'cpu_ram' | 'power_panel' | 'gpu_pcie' | 'storage' | 'psu_io';
    }> = [
      { nodeTestId: 'case-node-cpu-ram', zone: 'cpu_ram' },
      { nodeTestId: 'case-node-power-panel', zone: 'power_panel' },
      { nodeTestId: 'case-node-gpu-pcie', zone: 'gpu_pcie' },
      { nodeTestId: 'case-node-storage', zone: 'storage' },
      { nodeTestId: 'case-node-psu-io', zone: 'psu_io' },
    ];

    for (const item of closeUpZones) {
      await openZoneFromOverview(page, item.nodeTestId, item.zone);
      await assert3DSceneClean(page, item.zone);
    }
    await page.getByTestId('system-unit-back-btn').click();

    // Stress-test 3D scene & projected pins with the longest component names in the catalog
    await page.getByTestId('workbench-toggle-btn').click();
    await page.getByTestId('preset-empty-btn').click();
    await page.getByTestId('catalog-category-motherboard').click();
    await page.getByTestId('catalog-item-mb-asus-tuf-b760-plus-wifi').click();
    await page.getByTestId('catalog-category-cpu').click();
    await page.getByTestId('catalog-item-cpu-i7-14700k').click();
    await page.getByTestId('catalog-category-cooler').click();
    await page.getByTestId('catalog-item-cooler-cm-hyper212').click();
    await page.getByTestId('catalog-category-ram').click();
    await page.getByTestId('catalog-item-ram-ddr5-32g-6000').click();
    await page.getByTestId('catalog-item-ram-ddr5-32g-6000').click();
    await page.getByTestId('catalog-category-psu').click();
    await page.getByTestId('catalog-item-psu-bequiet-600w').click();
    await page.getByTestId('catalog-category-gpu').click();
    await page.getByTestId('catalog-item-gpu-gtx-1660s').click();
    await page.getByTestId('catalog-category-storage').click();
    await page.getByTestId('catalog-item-ssd-m2-970evo-500').click();
    await page.getByTestId('catalog-item-hdd-sata-barracuda-2000').click();
    await page.getByTestId('workbench-close-btn').click();

    await assert3DSceneClean(page, 'overview (longest names)');
    for (const item of closeUpZones) {
      await openZoneFromOverview(page, item.nodeTestId, item.zone);
      await assert3DSceneClean(page, `${item.zone} (longest names)`);
    }

    expect(errors).toEqual([]);
  });

  test('passes zero-overflow, compact-mobile-topbar, 2-tab mobile switcher, and responsive checks across 1440x900, 1024x768, 768x1024, and 390x844', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto('/');

    // Desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('power-btn').click();
    await assertResponsiveLayout(page, '1440x900 overview + post_logo');
    await openZoneFromOverview(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('post-bios-btn').click();
    await assertResponsiveLayout(page, '1440x900 psu_io + bios');

    await rotateMonitorByDrag(page, 'rear', 'right');
    await assertResponsiveLayout(page, '1440x900 psu_io + monitor rear');
    await rotateMonitorByDrag(page, 'front', 'left');

    await page.getByTestId('workbench-toggle-btn').click();
    await assertResponsiveLayout(page, '1440x900 workbench drawer open');
    await page.getByTestId('workbench-close-btn').click();

    // Laptop 1024x768 across 3D overview and all 5 close-up zones
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByTestId('system-unit-back-btn').click();
    await page.waitForTimeout(450);
    await assertResponsiveLayout(page, '1024x768 overview + bios');
    for (const item of [
      { node: 'case-node-cpu-ram', zone: 'cpu_ram' },
      { node: 'case-node-power-panel', zone: 'power_panel' },
      { node: 'case-node-gpu-pcie', zone: 'gpu_pcie' },
      { node: 'case-node-storage', zone: 'storage' },
      { node: 'case-node-psu-io', zone: 'psu_io' },
    ] as const) {
      await openZoneFromOverview(page, item.node, item.zone);
      await assertResponsiveLayout(page, `1024x768 ${item.zone} + bios`);
    }

    // Tablet 768x1024: 2-tab mobile switcher + Workbench Drawer via TopBar
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByTestId('mobile-panel-schematic')).toBeVisible();
    await expect(page.getByTestId('mobile-panel-monitor')).toBeVisible();
    await expect(page.getByTestId('mobile-panel-workbench')).toHaveCount(0);
    await expect(page.getByTestId('mobile-monitor-badge')).toContainText('BIOS');

    await page.getByTestId('mobile-panel-schematic').click();
    await page.getByTestId('system-unit-back-btn').click();
    await page.waitForTimeout(450);
    await assertResponsiveLayout(page, '768x1024 3D overview', 35.5);
    await openZoneFromOverview(page, 'case-node-cpu-ram', 'cpu_ram');
    await assertResponsiveLayout(page, '768x1024 closeup cpu_ram', 35.5);
    await openZoneFromOverview(page, 'case-node-psu-io', 'psu_io');
    await assertResponsiveLayout(page, '768x1024 closeup psu_io', 35.5);

    await page.getByTestId('workbench-toggle-btn').click();
    await assertResponsiveLayout(page, '768x1024 workbench drawer', 35.5);
    await page.getByTestId('workbench-close-btn').click();

    await page.getByTestId('mobile-panel-monitor').click();
    await assertResponsiveLayout(page, '768x1024 monitor bios', 35.5);

    // Mobile 390x844: compact TopBar <= 210px, zero quick-jump zones, direct 3D case click & 3D monitor
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('mobile-panel-schematic').click();
    await page.getByTestId('system-unit-back-btn').click();
    await assertNoQuickJumpTabs(page);

    const topbarHeight = await page
      .getByTestId('topbar')
      .evaluate((el) => el.getBoundingClientRect().height);
    expect(
      topbarHeight,
      `Mobile TopBar height (${topbarHeight.toFixed(1)}px) must stay compact (<= 210px)`,
    ).toBeLessThanOrEqual(210);

    await assertResponsiveLayout(
      page,
      '390x844 3D overview collapsed',
      35.5,
    );
    // Verify tactile power button beneath System Unit is visible & toggles PC power cleanly on mobile!
    const mobilePowerBtn = page.locator('.system-unit-panel [data-testid="power-btn"]');
    await expect(mobilePowerBtn).toBeVisible();
    await expect(mobilePowerBtn.locator('svg')).toHaveCount(1);
    await mobilePowerBtn.click();
    await expect(mobilePowerBtn).toHaveAttribute('aria-pressed', 'false');
    await mobilePowerBtn.click();
    await expect(mobilePowerBtn).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('topbar-tools-toggle').click();
    await assertResponsiveLayout(page, '390x844 topbar expanded', 35.5);
    await page.getByTestId('topbar-tools-toggle').click();

    await openZoneFromOverview(page, 'case-node-storage', 'storage');
    await assertResponsiveLayout(page, '390x844 closeup storage', 35.5);
    await assert3DSceneClean(page, '390x844 closeup storage');

    await page.getByTestId('workbench-toggle-btn').click();
    await assertResponsiveLayout(page, '390x844 workbench drawer', 35.5);
    await page.getByTestId('workbench-close-btn').click();

    await page.getByTestId('mobile-panel-monitor').click();
    await assertResponsiveLayout(page, '390x844 monitor front', 35.5);
    await assertMonitor3DSceneClean(page, '390x844 monitor front', 'front');
    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-panel')).toBeVisible();
    await assertResponsiveLayout(page, '390x844 monitor rear', 35.5);
    await assertMonitor3DSceneClean(page, '390x844 monitor rear', 'rear');

    expect(errors).toEqual([]);
  });

  test('renders all 4 drives cleanly in 3D storage close-up, tracks F12 Boot Menu OS drive on os_desktop, and passes 390x844 mobile bounds on BIOS Boot, OS Installer GPT/OOBE, and OS Desktop', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    async function assertMonitorInnerBounds(
      selector: string,
      contextLabel: string,
    ) {
      const result = await page.evaluate((sel) => {
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        const screenEl = document.querySelector('.monitor-screen');
        const screenRect = screenEl?.getBoundingClientRect();
        const nodes = Array.from(document.querySelectorAll(sel));
        const issues: string[] = [];

        if (scrollWidth > innerWidth) {
          issues.push(
            `Document horizontal overflow: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`,
          );
        }
        if (!screenRect) {
          issues.push('Missing .monitor-screen');
        }
        if (nodes.length === 0) {
          issues.push(`No elements matched "${sel}"`);
        }

        if (screenRect) {
          for (const node of nodes) {
            const elements = [node, ...Array.from(node.querySelectorAll('*'))];
            for (const el of elements) {
              const style = window.getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden') {
                continue;
              }
              const r = el.getBoundingClientRect();
              if (r.width === 0 && r.height === 0) continue;
              if (
                r.left < screenRect.left - 1 ||
                r.right > screenRect.right + 1 ||
                r.left < -1 ||
                r.right > innerWidth + 1
              ) {
                issues.push(
                  `${el.tagName}.${el.className} overflows bounds: [${r.left.toFixed(1)}, ${r.right.toFixed(1)}] vs screen=[${screenRect.left.toFixed(1)}, ${screenRect.right.toFixed(1)}], vw=${innerWidth}`,
                );
              }
            }
          }
        }
        return issues;
      }, selector);

      expect(result, `Bounds issues at ${contextLabel}`).toEqual([]);
    }

    // 1. 4-drive 3D storage close-up geometry check on desktop (working preset already has 2.5" SSD + 3.5" HDD; add 2 M.2 NVMe)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.getByTestId('workbench-toggle-btn').click();
    await page.getByTestId('catalog-category-storage').click();
    await expect(page.getByTestId('catalog-item-ssd-m2-970evo-500')).toContainText('M.2 NVMe');
    await expect(page.getByTestId('catalog-item-hdd-sata-barracuda-2000')).toContainText('3.5" SATA HDD');
    await page.getByTestId('catalog-item-ssd-m2-970evo-500').click();
    await page.getByTestId('catalog-item-ssd-m2-980pro-1000').click();
    await expect(page.locator('[data-testid^="workbench-remove-drive-"]')).toHaveCount(4);
    await page.getByTestId('workbench-close-btn').click();

    await openZoneFromOverview(page, 'case-node-storage', 'storage');
    await expect(page.locator('[data-testid^="closeup-strip-"]')).toHaveCount(0);
    await expect(page.getByTestId('svg-sata-data-drive-1')).toBeVisible();
    await expect(page.getByTestId('svg-sata-data-drive-2')).toBeVisible();
    await assert3DSceneClean(page, 'storage (4 drives)');

    // 2. Two OS drives + F12 Boot Menu override -> os_desktop displays exact booted drive
    await page.getByTestId('workbench-toggle-btn').click();
    await page.getByTestId('preset-working-btn').click();
    await page.getByTestId('catalog-category-storage').click();
    await page.getByTestId('catalog-item-ssd-m2-970evo-500').click();
    await page.getByTestId('workbench-close-btn').click();

    await openZoneFromOverview(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-bootable-usb').click();

    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-bootmenu-btn').click();
    await page.getByTestId('boot-menu-item-bootable_usb').click();
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-license-checkbox').check();
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-drive-drive-3').click();
    await page.getByTestId('os-format-btn').click();
    await page.getByTestId('os-install-btn').click();
    await page.getByTestId('os-to-oobe-btn').click();
    await page.getByTestId('os-finish-reboot-btn').click();

    const desktop = page.getByTestId('monitor-phase-os_desktop');
    await expect(desktop).toBeVisible();
    await expect(desktop).toContainText('[M2_1] Samsung 970 EVO Plus');

    await desktop.getByRole('button', { name: 'Перезагрузка' }).click();
    await page.getByTestId('post-bootmenu-btn').click();
    await page.getByTestId('boot-menu-item-drive-1').click();
    await expect(desktop).toBeVisible();
    await expect(desktop).toContainText('[SATA1] Crucial MX500');

    await desktop.getByRole('button', { name: 'Перезагрузка' }).click();
    await page.getByTestId('post-bootmenu-btn').click();
    await page.getByTestId('boot-menu-item-drive-3').click();
    await expect(desktop).toBeVisible();
    await expect(desktop).toContainText('[M2_1] Samsung 970 EVO Plus');

    // 3. Mobile (390x844) zero-overflow checks inside BiosScreen (boot), OsInstallerScreen (GPT + OOBE), and os_desktop
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('mobile-panel-monitor').click();
    await assertMonitorInnerBounds('.os-window-bar', '390x844 os_desktop');
    await assertResponsiveLayout(page, '390x844 os_desktop', 35.5);

    await desktop.getByRole('button', { name: 'Перезагрузка' }).click();
    await page.getByTestId('post-bios-btn').click();
    await page.getByTestId('bios-tab-boot').click();
    await assertMonitorInnerBounds('.bios-boot-row', '390x844 bios boot');
    await assertResponsiveLayout(page, '390x844 bios boot', 35.5);

    await page.getByTestId('bios-tab-exit').click();
    await page.getByTestId('bios-discard-exit-btn').click();
    await page.getByTestId('post-bootmenu-btn').click();
    await page.getByTestId('boot-menu-item-bootable_usb').click();
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-license-checkbox').check();
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-drive-drive-3').click();
    await page.getByTestId('os-format-btn').click();
    await expect(page.getByTestId('os-gpt-partition-table')).toBeVisible();
    await assertMonitorInnerBounds(
      '.installer-gpt-row',
      '390x844 installer step 3 GPT',
    );
    await assertResponsiveLayout(page, '390x844 installer step 3 GPT', 35.5);

    await page.getByTestId('os-install-btn').click();
    await page.getByTestId('os-to-oobe-btn').click();
    await expect(page.getByTestId('os-oobe-form')).toBeVisible();
    await page.getByTestId('os-oobe-network-mode').selectOption('static');
    await assertMonitorInnerBounds(
      '[data-testid="os-oobe-form"]',
      '390x844 installer step 5 OOBE',
    );
    await assertResponsiveLayout(page, '390x844 installer step 5 OOBE', 35.5);

    expect(errors).toEqual([]);
  });

  test('supports bare-mesh 3D raycast clicking (away from pins), 4 simultaneous SATA drives, zero vertical clipping across all 5 close-ups at 1440x900, and non-overlapping WebGL-disabled & context-lost fallbacks', async ({
    page,
    browser,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForTimeout(400);

    // 1. Zero vertical clipping across all 5 close-up zones at 1440x900
    for (const [nodeTestId, zone] of [
      ['case-node-cpu-ram', 'cpu_ram'],
      ['case-node-power-panel', 'power_panel'],
      ['case-node-gpu-pcie', 'gpu_pcie'],
      ['case-node-storage', 'storage'],
      ['case-node-psu-io', 'psu_io'],
    ] as const) {
      await openZoneFromOverview(page, nodeTestId, zone);
      await assert3DSceneClean(page, `1440x900 ${zone}`);
      const clip = await page.evaluate(() => ({
        scrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
      }));
      expect(
        clip.scrollH,
        `Vertical clipping in ${zone} at 1440x900`,
      ).toBeLessThanOrEqual(clip.innerH + 2);
    }
    await page.getByTestId('system-unit-back-btn').click();
    await page.waitForTimeout(450);

    // 2. Direct bare-mesh 3D raycast clicks directly on <canvas> pixels (away from .scene3d-pin buttons)
    const canvasBox = await page.getByTestId('pc-case-3d-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    for (const [fx, fy, expectedZone] of [
      [0.35, 0.34, 'cpu_ram'],
      [0.38, 0.56, 'gpu_pcie'],
      [0.3, 0.8, 'psu_io'],
      [0.72, 0.45, 'storage'],
    ] as const) {
      const back = page.getByTestId('system-unit-back-btn');
      if (await back.isVisible()) {
        await back.click();
        await page.waitForTimeout(450);
      }
      const cx = canvasBox!.x + canvasBox!.width * fx;
      const cy = canvasBox!.y + canvasBox!.height * fy;
      const hitTag = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? '',
        { x: cx, y: cy },
      );
      expect(hitTag, `Expected bare <canvas> click for ${expectedZone}`).toBe(
        'CANVAS',
      );
      await page.mouse.click(cx, cy);
      await expect(page.getByTestId(`closeup-zone-${expectedZone}`)).toBeVisible();
    }
    await page.getByTestId('system-unit-back-btn').click();

    // 3. 4 simultaneous SATA drives fit cleanly with zero overlapping pins (working preset has 2 SATA drives; add 2 more)
    await page.getByTestId('workbench-toggle-btn').click();
    await page.getByTestId('catalog-category-storage').click();
    await page.getByTestId('catalog-item-ssd-sata-mx500-500').click();
    await page.getByTestId('catalog-item-hdd-sata-barracuda-2000').click();
    await page.getByTestId('workbench-close-btn').click();
    await openZoneFromOverview(page, 'case-node-storage', 'storage');
    await expect(page.locator('.scene3d-pin')).toHaveCount(8);
    await assert3DSceneClean(page, 'storage (4 simultaneous SATA drives)');
    await page.getByTestId('system-unit-back-btn').click();

    // 4. WebGL context loss transitions cleanly to non-WebGL fallback for both Case and 3D Monitor
    const ctxLossPrevented = await page.evaluate(() => {
      const caseCanvas = document.querySelector('[data-testid="pc-case-3d-canvas"]');
      const monCanvas = document.querySelector('[data-testid="monitor-3d-canvas"]');
      if (!caseCanvas || !monCanvas) return false;
      const ev1 = new Event('webglcontextlost', { cancelable: true });
      const ev2 = new Event('webglcontextlost', { cancelable: true });
      caseCanvas.dispatchEvent(ev1);
      monCanvas.dispatchEvent(ev2);
      return ev1.defaultPrevented && ev2.defaultPrevented;
    });
    expect(ctxLossPrevented).toBe(true);
    await expect(page.locator('.scene3d-viewport')).toHaveAttribute(
      'data-webgl',
      'false',
    );
    await expect(page.locator('.scene3d-fallback-backdrop')).toBeVisible();
    await expect(page.locator('.monitor-3d-viewport')).toHaveAttribute(
      'data-webgl',
      'false',
    );
    await expect(page.locator('.monitor-fallback-backdrop')).toBeVisible();

    expect(errors).toEqual([]);

    // 5. WebGL completely disabled browser still projects & separates all Case and Monitor pins cleanly with 0 console/page errors
    const noGlPage = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const noGlErrors = trackRuntimeErrors(noGlPage);
    await noGlPage.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...args: unknown[]
      ) {
        if (
          type === 'webgl' ||
          type === 'webgl2' ||
          type === 'experimental-webgl'
        ) {
          return null;
        }
        return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await noGlPage.goto('/');
    await noGlPage.waitForTimeout(300);

    await expect(noGlPage.locator('.scene3d-viewport')).toHaveAttribute(
      'data-webgl',
      'false',
    );
    await expect(noGlPage.locator('.scene3d-fallback-backdrop')).toBeVisible();
    await expect(noGlPage.locator('.monitor-3d-viewport')).toHaveAttribute(
      'data-webgl',
      'false',
    );
    await expect(noGlPage.locator('.monitor-fallback-backdrop')).toBeVisible();
    await expect(noGlPage.getByTestId('monitor-phase-off')).toBeVisible();
    const fallbackPinCheck = await noGlPage.evaluate(() => {
      const vp = document
        .querySelector('.scene3d-viewport')!
        .getBoundingClientRect();
      const pins = Array.from(
        vp.width > 0
          ? document.querySelectorAll<HTMLElement>('.scene3d-viewport .scene3d-pin')
          : [],
      ).map((el) => ({
        id: el.getAttribute('data-testid') ?? 'pin',
        r: el.getBoundingClientRect(),
      }));
      const errs: string[] = [];
      for (const p of pins) {
        if (
          p.r.left < vp.left - 2 ||
          p.r.right > vp.right + 2 ||
          p.r.top < vp.top - 2 ||
          p.r.bottom > vp.bottom + 2
        ) {
          errs.push(`Out of bounds: ${p.id}`);
        }
      }
      for (let i = 0; i < pins.length; i += 1) {
        for (let j = i + 1; j < pins.length; j += 1) {
          const ox =
            Math.min(pins[i].r.right, pins[j].r.right) -
            Math.max(pins[i].r.left, pins[j].r.left);
          const oy =
            Math.min(pins[i].r.bottom, pins[j].r.bottom) -
            Math.max(pins[i].r.top, pins[j].r.top);
          if (ox > 2 && oy > 2) {
            errs.push(`Overlap: ${pins[i].id} vs ${pins[j].id}`);
          }
        }
      }
      return { count: pins.length, errs };
    });
    expect(fallbackPinCheck.count).toBe(5);
    expect(fallbackPinCheck.errs).toEqual([]);

    // Monitor3D fallback: front screen works & dragging to rear renders unobstructed fallback rear panel
    await noGlPage.getByTestId('power-btn').click();
    await expect(noGlPage.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await rotateMonitorByDrag(noGlPage, 'rear', 'right');
    await expect(noGlPage.getByTestId('monitor-rear-panel')).toBeVisible();
    await expect(
      noGlPage.locator('.monitor-3d-viewport .scene3d-pin, .monitor-3d-viewport .scene3d-port-tag'),
    ).toHaveCount(0);

    // Clicking a fallback pin opens the close-up view cleanly
    await noGlPage.getByTestId('case-node-cpu-ram').click();
    await expect(noGlPage.getByTestId('closeup-zone-cpu_ram')).toBeVisible();
    expect(noGlErrors).toEqual([]);
    await noGlPage.close();
  });
});
