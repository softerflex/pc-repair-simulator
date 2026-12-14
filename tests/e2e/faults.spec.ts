import { expect, test, type Page } from '@playwright/test';
import type { FaultId } from '../../src/types/rig';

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

async function selectFault(page: Page, faultId: FaultId) {
  await page.getByTestId('fault-select').selectOption(faultId);
  await expect(page.getByTestId('mode-training-btn')).toHaveClass(
    /btn-active-amber/,
  );
  await expect(page.getByTestId('case-3d-stage')).toBeVisible();
}

async function openCaseNode(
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
  }
  await expect(page.getByTestId('case-3d-stage')).toBeVisible();
  await page.getByTestId(nodeTestId).click();
  await expect(page.getByTestId(`closeup-zone-${expectedZone}`)).toBeVisible();
}

async function openHintAndVerifyTarget(
  page: Page,
  expectedText?: RegExp,
  expectedZoneText?: RegExp,
) {
  await page.getByTestId('hint-btn').click();
  const modal = page.getByTestId('hint-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Теория для демоэкзамена');
  if (expectedText) {
    await expect(modal).toContainText(expectedText);
  }
  await expect(page.getByTestId('hint-jump-zone-btn')).toHaveCount(0);
  const targetZone = page.getByTestId('hint-target-zone');
  await expect(targetZone).toBeVisible();
  if (expectedZoneText) {
    await expect(targetZone).toContainText(expectedZoneText);
  }
  await modal.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(modal).toBeHidden();
}

async function assertOverviewSpoilerFree(page: Page) {
  const caseStage = page.getByTestId('case-3d-stage');
  await expect(caseStage).toBeVisible();
  await expect(caseStage.locator('.badge-error, .badge-warn')).toHaveCount(0);
  await expect(caseStage.locator('.scene3d-port-tag')).toHaveCount(0);

  const overviewText = (await caseStage.textContent()) ?? '';
  const forbiddenSnippets = [
    'D:OK · P:НЕТ',
    'F_PANEL PWR_SW!',
    'НЕТ ПИТАНИЯ PCIe!',
    'FAN ОТКЛ!',
    'PWR !',
    '220В: нет',
    'БП: O',
    'Не защёлкнут',
    'Перекос',
    'отключён',
    'Отключён',
  ];
  for (const snippet of forbiddenSnippets) {
    expect(overviewText).not.toContain(snippet);
  }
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

async function switchMonitorToOppositeDigitalInput(page: Page) {
  const hdmiBtn = page.getByTestId('monitor-rear-input-HDMI');
  const isHdmiSelected = (await hdmiBtn.getAttribute('aria-pressed')) === 'true';
  if (isHdmiSelected) {
    await page.getByTestId('monitor-rear-input-DisplayPort').click();
  } else {
    await hdmiBtn.click();
  }
}

async function clickPcRearGpuPort(page: Page, preferredPort?: 'HDMI' | 'DP') {
  await page.waitForTimeout(450);
  const canvasBox = await page.getByTestId('pc-case-3d-canvas').boundingBox();
  expect(canvasBox).not.toBeNull();
  const candidates: Array<[number, number]> =
    preferredPort === 'DP'
      ? [
          [0.525, 0.50],
          [0.51, 0.50],
          [0.54, 0.50],
          [0.47, 0.50],
        ]
      : [
          [0.465, 0.50],
          [0.45, 0.50],
          [0.48, 0.50],
          [0.525, 0.50],
        ];
  for (const [fx, fy] of candidates) {
    const px = canvasBox!.x + canvasBox!.width * fx;
    const py = canvasBox!.y + canvasBox!.height * fy;
    await page.mouse.move(px, py);
    await page.waitForTimeout(45);
    const tipText = await page.evaluate(
      () => document.querySelector('[data-testid="scene3d-hover-tooltip"]')?.textContent ?? '',
    );
    if (
      tipText.includes('Видеокарта (GPU)') &&
      (!preferredPort || tipText.includes(preferredPort))
    ) {
      await page.mouse.click(px, py);
      await page.waitForTimeout(120);
      return tipText.includes('DP') ? 'DisplayPort' : 'HDMI';
    }
  }
  throw new Error(`Could not hit 3D GPU rear port (preferred=${preferredPort ?? 'any'})`);
}

async function clickLooseVideoCableOnDesk(page: Page) {
  await page.waitForTimeout(450);
  const canvasBox = await page.getByTestId('pc-case-3d-canvas').boundingBox();
  expect(canvasBox).not.toBeNull();
  for (const [fx, fy] of [
    [0.24, 0.88],
    [0.26, 0.87],
    [0.22, 0.87],
    [0.28, 0.88],
    [0.25, 0.85],
    [0.30, 0.88],
  ] as const) {
    const px = canvasBox!.x + canvasBox!.width * fx;
    const py = canvasBox!.y + canvasBox!.height * fy;
    await page.mouse.move(px, py);
    await page.waitForTimeout(45);
    const tipText = await page.evaluate(
      () => document.querySelector('[data-testid="scene3d-hover-tooltip"]')?.textContent ?? '',
    );
    if (tipText.includes('Видеокабель монитора')) {
      await page.mouse.click(px, py);
      await page.waitForTimeout(120);
      return;
    }
  }
  throw new Error('Could not hit loose video cable lying on workbench desk');
}

async function verifyRecoveredOs(page: Page) {
  const monitorBody = page.getByTestId('monitor-3d-body');
  if ((await monitorBody.getAttribute('data-face')) === 'rear') {
    await rotateMonitorByDrag(page, 'front', 'left');
  }
  await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();
  const banner = page.getByTestId('repair-success-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Неисправность устранена!');
  await expect(page.getByTestId('training-status-pill')).toContainText(
    'Задача решена ✓',
  );
}

async function assert3DSceneClean(page: Page, zoneLabel: string) {
  await page.waitForTimeout(160);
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
      const label = pin.getAttribute('data-testid') || 'pin';
      if (
        r.left < vRect.left - 2 ||
        r.right > vRect.right + 2 ||
        r.top < vRect.top - 2 ||
        r.bottom > vRect.bottom + 2
      ) {
        errs.push(`[${zone}] 3D pin "${label}" escapes viewport bounds`);
      }
      rects.push({ label, r });
    }
    for (const tag of portTags) {
      const style = window.getComputedStyle(tag);
      const label = tag.getAttribute('data-testid') || 'port-tag';
      if (style.pointerEvents !== 'none') {
        errs.push(`[${zone}] 3D port tag "${label}" must have pointer-events: none`);
      }
      if (Number.parseFloat(style.opacity || '1') < 0.05) {
        continue;
      }
      const r = tag.getBoundingClientRect();
      if (
        r.width === 0 ||
        r.height === 0 ||
        r.left < vRect.left - 2 ||
        r.right > vRect.right + 2 ||
        r.top < vRect.top - 2 ||
        r.bottom > vRect.bottom + 2
      ) {
        errs.push(`[${zone}] 3D port tag "${label}" escapes viewport bounds`);
      }
      rects.push({ label: `tag:${label}`, r });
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

test.describe('PC Repair Simulator — Spoiler-Free 3D Overview, POST Card & All 37 Fault Repairs', () => {
  test('keeps mystery fault & 3D case overview spoiler-free, removes deprecated controls, verifies non-repeating random scenarios & Hint+Theory', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Zero quick-jump tabs, zero TopBar presets/progress/audio/restart, zero bottom hints/strips
    await expect(page.locator('.zoom-tabs')).toHaveCount(0);
    await expect(page.locator('.zoom-tab-btn')).toHaveCount(0);
    await expect(page.locator('.mobile-quick-zones')).toHaveCount(0);
    await expect(page.getByTestId('progress-btn')).toHaveCount(0);
    await expect(page.getByTestId('progress-modal')).toHaveCount(0);
    await expect(page.getByTestId('audio-toggle-btn')).toHaveCount(0);
    await expect(page.getByTestId('restart-btn')).toHaveCount(0);
    await expect(page.locator('.overview-status-bar')).toHaveCount(0);
    await expect(page.locator('[data-testid^="closeup-strip-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="fault-select"] option')).toHaveCount(38);

    // Explicit spoiler-free 3D overview verification on key hardware/cable/USB faults
    await selectFault(page, 'ram_unseated');
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('case-node-cpu-ram')).toContainText(/ОЗУ \d+ ГБ/);
    await expect(page.getByTestId('mobo-5vsb-led')).toHaveClass(/is-lit/);

    await selectFault(page, 'gpu_unseated');
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('case-node-gpu-pcie')).toContainText('ГБ');

    await selectFault(page, 'psu_switch_off');
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('mobo-5vsb-led')).toHaveClass(/is-off/);

    await selectFault(page, 'ac_cord_unplugged');
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('mobo-5vsb-led')).toHaveClass(/is-off/);

    await selectFault(page, 'usb_keyboard_disconnected');
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('mobo-5vsb-led')).toHaveClass(/is-lit/);

    await selectFault(page, 'sata_both_disconnected');
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('case-node-storage')).toContainText('SATA');

    for (const v4Fault of [
      'ethernet_disconnected',
      'cmos_battery_missing',
      'missing_thermal_paste',
      'cpu_unseated',
      'cooler_unmounted',
      'igpu_no_dgpu_cable_unplugged',
    ] as const) {
      await selectFault(page, v4Fault);
      await assertOverviewSpoilerFree(page);
    }

    // Click Random Fault -> mystery scenario must NOT be leaked in fault-select or 3D overview
    await page.getByTestId('random-fault-btn').click();
    await expect(page.getByTestId('mode-training-btn')).toHaveClass(
      /btn-active-amber/,
    );
    await expect(page.getByTestId('fault-select')).toHaveValue('');
    await expect(page.getByTestId('training-status-pill')).toContainText(
      'Тренировка: найдите неисправность',
    );
    await assertOverviewSpoilerFree(page);
    await expect(page.getByTestId('mobo-5vsb-led')).toBeVisible();

    // Open Hint modal -> displays all 4 structured educational sections, target zone guidance (no jump button), & reveals scenario
    await page.getByTestId('hint-btn').click();
    const modal = page.getByTestId('hint-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Симптом');
    await expect(modal).toContainText('Вероятная причина');
    await expect(modal).toContainText('Что нужно сделать');
    await expect(modal).toContainText('Теория для демоэкзамена');
    await expect(page.getByTestId('hint-jump-zone-btn')).toHaveCount(0);
    await expect(page.getByTestId('hint-target-zone')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    // After opening hint, scenario ID is revealed in select
    const firstRevealedId = await page.getByTestId('fault-select').inputValue();
    expect(firstRevealedId.length).toBeGreaterThan(0);

    // Next random click avoids immediately repeating the same fault ID
    await page.getByTestId('random-fault-btn').click();
    await expect(page.getByTestId('fault-select')).toHaveValue('');
    await page.getByTestId('hint-btn').click();
    await page.keyboard.press('Escape');
    const secondRevealedId = await page.getByTestId('fault-select').inputValue();
    expect(secondRevealedId.length).toBeGreaterThan(0);
    expect(secondRevealedId).not.toBe(firstRevealedId);

    // Solve psu_switch_off independently via direct 3D pin click
    await selectFault(page, 'psu_switch_off');
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-psu-switch').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);
    await expect(page.getByTestId('repair-success-banner')).toContainText(
      'Самостоятельно',
    );

    expect(errors).toEqual([]);
  });

  test('verifies spoiler-free BIOS/Monitor OSD and repairs sata_no_power, sata_no_data, and monitor_on_mobo_with_dgpu via 3D case & 3D monitor', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 1. sata_no_power (verify BIOS has NO impossible cable spoiler, repair via direct 3D case click)
    await selectFault(page, 'sata_no_power');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    const sataNoPowerBootErr = page.getByTestId('monitor-phase-boot_error');
    await expect(sataNoPowerBootErr).toBeVisible();
    await expect(sataNoPowerBootErr.locator('.boot-error-msg')).toContainText(
      'Reboot and Select proper Boot device',
    );
    await expect(sataNoPowerBootErr.locator('.boot-error-msg')).not.toContainText(
      /Проверьте|Boot Priority|Boot Menu/i,
    );

    await page.getByTestId('boot-error-restart-btn').click();
    await page.getByTestId('post-bios-btn').click();
    const bios = page.getByTestId('monitor-phase-bios');
    await expect(bios).toContainText('[Не обнаружен]');
    await expect(bios).not.toContainText('отсутствует питание SATA Power');
    await page.getByTestId('bios-tab-boot').click();
    await expect(bios).not.toContainText('SATA Data + Power');

    await openHintAndVerifyTarget(page, /SATA Power/i, /Накопители/i);
    await openCaseNode(page, 'case-node-storage', 'storage');
    await expect(page.locator('.zone-view .badge-error')).toHaveCount(0);
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-sata-power-drive-1').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 2. sata_no_data
    await selectFault(page, 'sata_no_data');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    const sataNoDataBootErr = page.getByTestId('monitor-phase-boot_error');
    await expect(sataNoDataBootErr).toBeVisible();
    await expect(sataNoDataBootErr.locator('.boot-error-msg')).toContainText(
      'Reboot and Select proper Boot device',
    );
    await expect(sataNoDataBootErr.locator('.boot-error-msg')).not.toContainText(
      /Проверьте|Boot Priority|Boot Menu/i,
    );
    await openHintAndVerifyTarget(page, /SATA Data/i, /Накопители/i);
    await openCaseNode(page, 'case-node-storage', 'storage');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-sata-data-drive-1').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 3. monitor_on_mobo_with_dgpu (verify Monitor OSD is spoiler-free, repair directly via 3D PC Rear Panel GPU port!)
    await selectFault(page, 'monitor_on_mobo_with_dgpu');
    await page.getByTestId('power-btn').click();
    const noSig = page.getByTestId('monitor-phase-no_signal');
    await expect(noSig).toBeVisible();
    await expect(noSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(noSig).not.toContainText('Проверьте');
    await expect(noSig).not.toContainText('материнской плате');
    await expect(page.getByTestId('post-speaker-badge')).toContainText(
      '1 короткий',
    );
    await openHintAndVerifyTarget(page, /видеокарт/i, /БП, Rear I\/O/i);

    const activeOsdText = (await noSig.textContent()) ?? '';
    const desiredPort: 'HDMI' | 'DP' = activeOsdText.includes('DisplayPort')
      ? 'DP'
      : 'HDMI';
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await clickPcRearGpuPort(page, desiredPort);
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    expect(errors).toEqual([]);
  });

  test('diagnoses and repairs remaining 14 core faults end-to-end via 3D case & 3D monitor across randomized builds (including POST-card codes, rail LEDs & direct 3D clicks)', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 4. psu_switch_off
    await selectFault(page, 'psu_switch_off');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    const psuBanner = page.getByTestId('compatibility-error-banner');
    await expect(psuBanner).toContainText('вентиляторы не запускаются');
    await expect(psuBanner).not.toContainText(
      /Проверьте|Убедитесь|Сделайте|тумблер|5VSB|разъёмы/i,
    );
    await openHintAndVerifyTarget(page, /тумблер/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-psu-switch').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 5. ac_cord_unplugged
    await selectFault(page, 'ac_cord_unplugged');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    const acBanner = page.getByTestId('compatibility-error-banner');
    await expect(acBanner).toContainText('вентиляторы не запускаются');
    await expect(acBanner).not.toContainText(
      /Проверьте|Убедитесь|Сделайте|220В|5VSB|разъёмы/i,
    );
    await openHintAndVerifyTarget(page, /220В/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-ac-cord').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 6. missing_atx_24pin
    await selectFault(page, 'missing_atx_24pin');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    const atxBanner = page.getByTestId('compatibility-error-banner');
    await expect(atxBanner).toContainText('вентиляторы не запускаются');
    await expect(atxBanner).not.toContainText(
      /Проверьте|Убедитесь|Сделайте|ATX 24-pin|5VSB|разъёмы/i,
    );
    await openHintAndVerifyTarget(page, /ATX 24-pin/i, /Питание, F_PANEL и CMOS/i);
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await page.getByTestId('svg-atx-24pin-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 7. missing_cpu_power (POST-card 00, rail LEDs, EZ Debug CPU LED red)
    await selectFault(page, 'missing_cpu_power');
    await page.getByTestId('power-btn').click();
    const cpuNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(cpuNoSig).toBeVisible();
    await expect(cpuNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(cpuNoSig).not.toContainText(/Проверьте|CPU_PWR/i);
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      '00',
    );
    await expect(page.getByTestId('post-rail-v12')).toHaveClass(/on-green/);
    await expect(page.getByTestId('post-rail-rst')).toHaveClass(/on-red/);
    await expect(page.getByTestId('ez-led-cpu')).toHaveClass(/led-error/);
    await openHintAndVerifyTarget(page, /CPU_PWR/i, /Питание, F_PANEL и CMOS/i);
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-eps-cpu-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 8. missing_gpu_power (VBIOS post_error, POST-card d6, EZ Debug VGA LED red, speaker 1L+3S)
    await selectFault(page, 'missing_gpu_power');
    await page.getByTestId('power-btn').click();
    const gpuPostErr = page.getByTestId('monitor-phase-post_error');
    await expect(gpuPostErr).toBeVisible();
    await expect(gpuPostErr).toContainText(
      'PLEASE POWER DOWN AND CONNECT THE PCIe POWER CABLE(S) FOR THIS GRAPHICS CARD',
    );
    await expect(gpuPostErr).not.toContainText(
      /Проверьте|Убедитесь|Сделайте|каталоге|в зоне|Звуковой сигнал/i,
    );
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      'd6',
    );
    await expect(page.getByTestId('ez-led-vga')).toHaveClass(/led-error/);
    await expect(page.getByTestId('post-speaker-badge')).toContainText(
      '1 длинный + 3 коротких',
    );
    await openHintAndVerifyTarget(page, /PCIe/i, /Видеокарта/i);
    await openCaseNode(page, 'case-node-gpu-pcie', 'gpu_pcie');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-gpu-power-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 9. gpu_unseated (POST-card d6, direct SVG click seats tilted GPU into PCIe x16)
    await selectFault(page, 'gpu_unseated');
    await page.getByTestId('power-btn').click();
    const gpuUnseatedNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(gpuUnseatedNoSig).toBeVisible();
    await expect(gpuUnseatedNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(gpuUnseatedNoSig).not.toContainText(/Проверьте|PCIe/i);
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      'd6',
    );
    await expect(page.getByTestId('ez-led-vga')).toHaveClass(/led-error/);
    await openHintAndVerifyTarget(page, /PCIe x16/i, /Видеокарта/i);
    await openCaseNode(page, 'case-node-gpu-pcie', 'gpu_pcie');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-gpu-seat').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 10. ram_unseated (POST-card 55, EZ Debug DRAM LED red, speaker 3 long)
    await selectFault(page, 'ram_unseated');
    await page.getByTestId('power-btn').click();
    const ramNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(ramNoSig).toBeVisible();
    await expect(ramNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(ramNoSig).not.toContainText(/Проверьте|ОЗУ|DRAM/i);
    await expect(page.getByTestId('post-card-code')).toHaveAttribute(
      'data-final-code',
      '55',
    );
    await expect(page.getByTestId('ez-led-dram')).toHaveClass(/led-error/);
    await expect(page.getByTestId('post-speaker-badge')).toContainText(
      '3 длинных',
    );
    await openHintAndVerifyTarget(page, /ОЗУ/i, /CPU и ОЗУ/i);
    await openCaseNode(page, 'case-node-cpu-ram', 'cpu_ram');
    await expect(page.locator('.zone-view .badge-error')).toHaveCount(0);
    // Spoiler-free Training close-up invariant: ZERO "Защёлкнуть" / "Ослабить" text spoilers on buttons!
    await expect(
      page.getByRole('button', { name: /Защёлкнуть|Ослабить/i }),
    ).toHaveCount(0);
    await page.getByTestId('power-btn').click();
    const unseatedStickPin = page.locator(
      '[data-testid^="svg-ram-slot-"][data-seated="false"]',
    );
    await expect(unseatedStickPin).toHaveCount(1);
    await unseatedStickPin.click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 11. missing_fpanel_power_sw
    await selectFault(page, 'missing_fpanel_power_sw');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    const fpanelBanner = page.getByTestId('compatibility-error-banner');
    await expect(fpanelBanner).toContainText('вентиляторы не запускаются');
    await expect(fpanelBanner).not.toContainText(
      /Проверьте|Убедитесь|Сделайте|PWR_SW|5VSB|разъёмы/i,
    );
    await openHintAndVerifyTarget(page, /PWR_SW/i, /Питание, F_PANEL и CMOS/i);
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await page.getByTestId('svg-fpanel-pwr-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 12. cpu_fan_disconnected (verify BIOS shows 0 RPM [ERROR] and 64 °C warning)
    await selectFault(page, 'cpu_fan_disconnected');
    await page.getByTestId('power-btn').click();
    const fanPostErr = page.getByTestId('monitor-phase-post_error');
    await expect(fanPostErr).toBeVisible();
    await expect(fanPostErr).toContainText('CPU Fan Error!');
    await expect(fanPostErr).not.toContainText('Проверьте разъём CPU_FAN');
    await expect(fanPostErr).not.toContainText('Звуковой сигнал');
    await page.getByTestId('post-f1-bios-btn').click();
    await expect(page.getByTestId('monitor-phase-bios')).toContainText(
      '0 RPM [ERROR]',
    );
    await expect(page.getByTestId('monitor-phase-bios')).toContainText('64 °C');
    const cpuTempWarn = page
      .getByTestId('monitor-phase-bios')
      .locator('.bios-text-warn');
    await expect(cpuTempWarn).toHaveText('64 °C [ПОВЫШЕНА]');
    await expect(cpuTempWarn).toHaveCSS('color', 'rgb(252, 211, 77)');
    await openHintAndVerifyTarget(page, /CPU_FAN/i, /CPU и ОЗУ/i);
    await openCaseNode(page, 'case-node-cpu-ram', 'cpu_ram');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-cpu-fan-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 13. wrong_boot_order
    await selectFault(page, 'wrong_boot_order');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    const wrongBootErr = page.getByTestId('monitor-phase-boot_error');
    await expect(wrongBootErr).toBeVisible();
    await expect(wrongBootErr.locator('.boot-error-msg')).toContainText('Operating System not found');
    await expect(wrongBootErr.locator('.boot-error-msg')).toContainText(
      'Reboot and Select proper Boot device',
    );
    await expect(wrongBootErr.locator('.boot-error-msg')).not.toContainText(
      /Проверьте|Boot Priority|UEFI BIOS|Boot Menu/i,
    );
    await openHintAndVerifyTarget(page, /приоритета загрузки/i);
    await page.getByTestId('boot-error-bios-btn').click();
    await page.getByTestId('bios-tab-boot').click();
    await page.getByTestId('bios-boot-up-1').click();
    await page.getByTestId('bios-tab-exit').click();
    await page.getByTestId('bios-save-exit-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 14. monitor_wrong_input (repaired directly via minimal Monitor rear video input bar!)
    await selectFault(page, 'monitor_wrong_input');
    await page.getByTestId('power-btn').click();
    const wrongInputNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(wrongInputNoSig).toBeVisible();
    await expect(wrongInputNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(wrongInputNoSig).not.toContainText('Проверьте');
    await openHintAndVerifyTarget(page, /вход/i, /БП, Rear I\/O/i);

    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-panel')).toBeVisible();
    await switchMonitorToOppositeDigitalInput(page);
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 15. monitor_power_off (repaired directly by plugging the 3D Monitor 220V IEC C14 power cord!)
    await selectFault(page, 'monitor_power_off');
    await page.getByTestId('power-btn').click();
    const monitorOffScreen = page.getByTestId('monitor-phase-off');
    await expect(monitorOffScreen).toBeVisible();
    await expect(monitorOffScreen).not.toContainText(
      'Питание монитора выключено',
    );
    await expect(monitorOffScreen.locator('.monitor-standby-dot')).toHaveCount(
      0,
    );
    await expect(monitorOffScreen).toHaveText('');
    // Monitor chin has zero bezel power button, zero ВЫКЛ badge, and zero OSD while AC cord is unplugged
    const monitorChin = page.locator('.monitor-bezel-chin');
    await expect(monitorChin).not.toContainText('ВЫКЛ');
    await expect(monitorChin).not.toContainText('OSD:');
    await expect(page.getByTestId('monitor-bezel-power-btn')).toHaveCount(0);
    await expect(page.getByTestId('post-speaker-badge')).toContainText(
      '1 короткий',
    );
    await openHintAndVerifyTarget(page, /220V|IEC C14|питания/i);

    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-power-btn')).toHaveCount(0);
    await expect(page.locator('.monitor-rocker-half')).toHaveCount(0);
    await clickMonitorRearAcCord(page);
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 16. monitor_cable_disconnected (repaired directly by clicking the loose video cable lying on the workbench desk in psu_io!)
    await selectFault(page, 'monitor_cable_disconnected');
    await page.getByTestId('power-btn').click();
    const discNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(discNoSig).toBeVisible();
    await expect(discNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(discNoSig).not.toContainText('Проверьте');
    await openHintAndVerifyTarget(page, /видеокабель/i, /БП, Rear I\/O/i);

    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await clickLooseVideoCableOnDesk(page);
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 17. no_os_installed (complete full 5-step wizard including OOBE)
    await selectFault(page, 'no_os_installed');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    const noOsBootErr = page.getByTestId('monitor-phase-boot_error');
    await expect(noOsBootErr).toBeVisible();
    await expect(noOsBootErr.locator('.boot-error-msg')).toContainText('Operating System not found');
    await expect(noOsBootErr.locator('.boot-error-msg')).toContainText(
      'Reboot and Select proper Boot device',
    );
    await expect(noOsBootErr.locator('.boot-error-msg')).not.toContainText(
      /Проверьте|Boot Priority|UEFI BIOS|Boot Menu|USB-флешк/i,
    );
    await openHintAndVerifyTarget(page, /USB-флешк/i, /БП, Rear I\/O/i);
    await page.getByTestId('boot-error-restart-btn').click();
    await page.getByTestId('post-bootmenu-btn').click();
    await page.getByTestId('boot-menu-item-bootable_usb').click();
    await expect(page.getByTestId('monitor-phase-os_installer')).toBeVisible();
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-license-checkbox').check();
    await page.getByTestId('os-next-btn').click();
    await page.getByTestId('os-drive-drive-1').click();
    await page.getByTestId('os-format-btn').click();
    await page.getByTestId('os-install-btn').click();
    await page.getByTestId('os-to-oobe-btn').click();
    await expect(page.getByTestId('os-oobe-form')).toBeVisible();
    await page.getByTestId('os-finish-reboot-btn').click();
    await verifyRecoveredOs(page);

    expect(errors).toEqual([]);
  });

  test('diagnoses and repairs 7 peripheral, compound & digital-input faults (USB Keyboard/Mouse OS alerts, compound power/SATA/GPU, monitor off + wrong input)', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 18. usb_keyboard_disconnected (boots to OS Desktop with missing-keyboard alert, live hot-plug recovery in psu_io)
    await selectFault(page, 'usb_keyboard_disconnected');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();
    await expect(page.getByTestId('os-error-no_keyboard')).toBeVisible();
    await expect(page.getByTestId('os-error-no_keyboard')).not.toContainText(/Проверьте|Подключите/i);
    await expect(page.getByTestId('repair-success-banner')).toHaveCount(0);
    await openHintAndVerifyTarget(page, /клавиатур/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await expect(page.getByTestId('svg-usb-keyboard')).toHaveAttribute('data-connected', 'false');
    await page.getByTestId('svg-usb-keyboard').click();
    await expect(page.getByTestId('svg-usb-keyboard')).toHaveAttribute('data-connected', 'true');
    await expect(page.getByTestId('os-error-no_keyboard')).toHaveCount(0);
    await verifyRecoveredOs(page);

    // 19. usb_mouse_disconnected (boots to OS Desktop with missing-mouse alert, live hot-plug recovery in psu_io)
    await selectFault(page, 'usb_mouse_disconnected');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();
    await expect(page.getByTestId('os-error-no_mouse')).toBeVisible();
    await expect(page.getByTestId('os-error-no_mouse')).not.toContainText(/Проверьте|Подключите/i);
    await expect(page.getByTestId('repair-success-banner')).toHaveCount(0);
    await openHintAndVerifyTarget(page, /мыш/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await expect(page.getByTestId('svg-usb-mouse')).toHaveAttribute('data-connected', 'false');
    await page.getByTestId('svg-usb-mouse').click();
    await expect(page.getByTestId('svg-usb-mouse')).toHaveAttribute('data-connected', 'true');
    await expect(page.getByTestId('os-error-no_mouse')).toHaveCount(0);
    await verifyRecoveredOs(page);

    // 20. sata_both_disconnected
    await selectFault(page, 'sata_both_disconnected');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-boot_error')).toBeVisible();
    await openCaseNode(page, 'case-node-storage', 'storage');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-sata-data-drive-1').click();
    await page.getByTestId('svg-sata-power-drive-1').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 21. psu_off_and_ac_unplugged
    await selectFault(page, 'psu_off_and_ac_unplugged');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-ac-cord').click();
    await page.getByTestId('svg-psu-switch').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 22. both_atx_and_eps_disconnected
    await selectFault(page, 'both_atx_and_eps_disconnected');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await page.getByTestId('svg-atx-24pin-plug').click();
    await page.getByTestId('svg-eps-cpu-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 23. gpu_unseated_and_no_power
    await selectFault(page, 'gpu_unseated_and_no_power');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-no_signal')).toBeVisible();
    await expect(page.getByTestId('post-card-code')).toHaveAttribute('data-final-code', 'd6');
    await openCaseNode(page, 'case-node-gpu-pcie', 'gpu_pcie');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-gpu-seat').click();
    await page.getByTestId('svg-gpu-power-plug').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 24. monitor_off_and_wrong_input (unplugged monitor 220V AC cord + wrong digital HDMI/DP input)
    await selectFault(page, 'monitor_off_and_wrong_input');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    await expect(page.getByTestId('monitor-phase-off')).toHaveText('');
    await openHintAndVerifyTarget(page, /220V|IEC C14|монитор|вход/i);
    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-input-VGA')).toHaveCount(0);
    await expect(page.getByTestId('monitor-rear-power-btn')).toHaveCount(0);
    await clickMonitorRearAcCord(page);
    await switchMonitorToOppositeDigitalInput(page);
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    expect(errors).toEqual([]);
  });

  test('diagnoses and repairs all 13 new v4 scenarios (Ethernet, CMOS CR2032, CPU seating/thermal paste/cooler mount/TDP, iGPU no-dGPU, and 3.5" HDD SATA)', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 25. ethernet_disconnected (OS Desktop "Нет подключения к интернету" -> hot-plug RJ-45 in psu_io)
    await selectFault(page, 'ethernet_disconnected');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-os_desktop')).toBeVisible();
    await expect(page.getByTestId('os-error-no_internet')).toBeVisible();
    await expect(page.getByTestId('os-taskbar-net')).toContainText('Нет сети');
    await expect(page.getByTestId('repair-success-banner')).toHaveCount(0);
    await openHintAndVerifyTarget(page, /Ethernet|RJ-45/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await assert3DSceneClean(page, 'psu_io (ethernet_disconnected)');
    await expect(page.getByTestId('svg-ethernet')).toHaveAttribute('data-connected', 'false');
    await page.getByTestId('svg-ethernet').click();
    await expect(page.getByTestId('svg-ethernet')).toHaveAttribute('data-connected', 'true');
    await expect(page.getByTestId('os-error-no_internet')).toHaveCount(0);
    await verifyRecoveredOs(page);

    // 26. usb_keyboard_and_mouse_disconnected
    await selectFault(page, 'usb_keyboard_and_mouse_disconnected');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('os-error-no_keyboard')).toBeVisible();
    await expect(page.getByTestId('os-error-no_mouse')).toBeVisible();
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-usb-keyboard').click();
    await page.getByTestId('svg-usb-mouse').click();
    await verifyRecoveredOs(page);

    // 27. ethernet_and_usb_mouse_disconnected
    await selectFault(page, 'ethernet_and_usb_mouse_disconnected');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('os-error-no_internet')).toBeVisible();
    await expect(page.getByTestId('os-error-no_mouse')).toBeVisible();
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-ethernet').click();
    await page.getByTestId('svg-usb-mouse').click();
    await verifyRecoveredOs(page);

    // 28. cmos_battery_missing (BIOS 01.01.2000 [Сброс CMOS] + OS RTC time error -> install CR2032 in power_panel)
    await selectFault(page, 'cmos_battery_missing');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-bios-btn').click();
    await expect(page.getByTestId('bios-system-datetime')).toContainText('01.01.2000');
    await page.getByTestId('bios-tab-exit').click();
    await page.getByTestId('bios-discard-exit-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('os-error-rtc_time_error')).toBeVisible();
    await expect(page.getByTestId('os-error-rtc_time_error')).not.toContainText(/CR2032|Вставьте/i);
    await expect(page.getByTestId('os-taskbar-clock')).toContainText('01.01.2000');
    await openHintAndVerifyTarget(page, /CR2032/i, /Питание, F_PANEL и CMOS/i);
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await assert3DSceneClean(page, 'power_panel (cmos_battery_missing)');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('svg-cmos-battery')).toHaveAttribute('data-installed', 'false');
    await page.getByTestId('svg-cmos-battery').click();
    await expect(page.getByTestId('svg-cmos-battery')).toHaveAttribute('data-installed', 'true');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 29. ethernet_and_cmos_missing
    await selectFault(page, 'ethernet_and_cmos_missing');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('os-error-no_internet')).toBeVisible();
    await expect(page.getByTestId('os-error-rtc_time_error')).toBeVisible();
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.getByTestId('svg-ethernet').click();
    await page.getByTestId('power-btn').click();
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await page.getByTestId('svg-cmos-battery').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 30. cpu_unseated (POST '00', CPU LED -> lift cooler, seat CPU, remount cooler)
    await selectFault(page, 'cpu_unseated');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('post-card-code')).toHaveAttribute('data-final-code', '00');
    await expect(page.getByTestId('ez-led-cpu')).toHaveClass(/led-error/);
    await openCaseNode(page, 'case-node-cpu-ram', 'cpu_ram');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-cooler-mount').click();
    await expect(page.getByTestId('svg-cpu-seat')).toHaveAttribute('data-seated', 'false');
    await page.getByTestId('svg-cpu-seat').click();
    await expect(page.getByTestId('svg-cpu-seat')).toHaveAttribute('data-seated', 'true');
    await page.getByTestId('svg-cooler-mount').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 31. cooler_unmounted (POST error 'CPU Over Temperature Error!', BIOS 99°C -> mount cooler)
    await selectFault(page, 'cooler_unmounted');
    await page.getByTestId('power-btn').click();
    const overTempErr = page.getByTestId('monitor-phase-post_error');
    await expect(overTempErr).toBeVisible();
    await expect(overTempErr).toContainText('CPU Over Temperature Error');
    await page.getByTestId('post-f1-bios-btn').click();
    await expect(page.getByTestId('bios-cpu-temp')).toContainText('99 °C');
    await openCaseNode(page, 'case-node-cpu-ram', 'cpu_ram');
    await assert3DSceneClean(page, 'cpu_ram (cooler_unmounted)');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('svg-cooler-mount')).toHaveAttribute('data-mounted', 'false');
    await page.getByTestId('svg-cooler-mount').click();
    await expect(page.getByTestId('svg-cooler-mount')).toHaveAttribute('data-mounted', 'true');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 32. missing_thermal_paste (OS 94°C overheat, zero spoiler -> unmount cooler, apply 3D paste, remount cooler)
    await selectFault(page, 'missing_thermal_paste');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('os-error-cpu_overheat')).toBeVisible();
    await expect(page.getByTestId('os-error-cpu_overheat')).toContainText('94 °C');
    await expect(page.getByTestId('os-error-cpu_overheat')).not.toContainText(/термопаст/i);
    await openCaseNode(page, 'case-node-cpu-ram', 'cpu_ram');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('svg-cooler-mount').click();
    await assert3DSceneClean(page, 'cpu_ram (lifted cooler + dry IHS)');
    await expect(page.getByTestId('svg-thermal-paste')).toHaveAttribute('data-applied', 'false');
    await page.getByTestId('svg-thermal-paste').click();
    await expect(page.getByTestId('svg-thermal-paste')).toHaveAttribute('data-applied', 'true');
    await page.getByTestId('svg-cooler-mount').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 33. underpowered_cooler_overheat (OS 91°C overheat -> replace cooler with 260W dual-tower / AIO in Workbench)
    await selectFault(page, 'underpowered_cooler_overheat');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('os-error-cpu_overheat')).toBeVisible();
    await expect(page.getByTestId('os-error-cpu_overheat')).toContainText('91 °C');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('workbench-toggle-btn').click();
    await page.getByTestId('catalog-category-cooler').click();
    await expect(page.getByTestId('catalog-item-cooler-deepcool-ls520')).toContainText('СЖО 240мм');
    // Pick compatible high-TDP dual-tower/AIO cooler (AK620 supports all 9 sockets at 260W)
    for (const coolerId of [
      'cooler-deepcool-ak620',
      'cooler-deepcool-ls520',
      'cooler-noctua-nhd15',
      'cooler-arctic-lf3-240',
    ]) {
      const btn = page.getByTestId(`catalog-item-${coolerId}`);
      if (await btn.isVisible()) {
        await btn.click();
        const errCount = await page.getByTestId('compatibility-error-banner').count();
        if (errCount === 0) break;
      }
    }
    await page.getByTestId('workbench-close-btn').click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 34. igpu_no_dgpu_cable_unplugged (iGPU CPU, no dGPU -> connect loose video cable on desk to mobo Rear I/O)
    await selectFault(page, 'igpu_no_dgpu_cable_unplugged');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-no_signal')).toBeVisible();
    await expect(page.getByTestId('post-card-code')).toHaveAttribute('data-final-code', 'A2');
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await clickLooseVideoCableOnDesk(page);
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 35. igpu_no_dgpu_wrong_input (iGPU CPU, no dGPU -> switch monitor input HDMI <-> DisplayPort)
    await selectFault(page, 'igpu_no_dgpu_wrong_input');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-no_signal')).toBeVisible();
    await rotateMonitorByDrag(page, 'rear', 'right');
    await switchMonitorToOppositeDigitalInput(page);
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 36. hdd_no_power (3.5" SATA HDD missing 15-pin SATA Power in multi-drive build)
    await selectFault(page, 'hdd_no_power');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-boot_error')).toBeVisible();
    await openCaseNode(page, 'case-node-storage', 'storage');
    await assert3DSceneClean(page, 'storage (hdd_no_power)');
    await page.getByTestId('power-btn').click();
    await page.locator('[data-testid^="svg-sata-power-"][data-connected="false"]').first().click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 37. hdd_no_data (3.5" SATA HDD missing 7-pin SATA Data in multi-drive build)
    await selectFault(page, 'hdd_no_data');
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await expect(page.getByTestId('monitor-phase-boot_error')).toBeVisible();
    await openCaseNode(page, 'case-node-storage', 'storage');
    await page.getByTestId('power-btn').click();
    await page.locator('[data-testid^="svg-sata-data-"][data-connected="false"]').first().click();
    await page.getByTestId('power-btn').click();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    expect(errors).toEqual([]);
  });

  test('verifies 3D WebGL geometry & direct connector interactions across fault states and BIOS H/W warn styling', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    const faultZones: Array<{
      faultId: FaultId;
      nodeTestId:
        | 'case-node-cpu-ram'
        | 'case-node-power-panel'
        | 'case-node-gpu-pcie'
        | 'case-node-storage'
        | 'case-node-psu-io';
      zone: 'cpu_ram' | 'power_panel' | 'gpu_pcie' | 'storage' | 'psu_io';
    }> = [
      { faultId: 'ram_unseated', nodeTestId: 'case-node-cpu-ram', zone: 'cpu_ram' },
      { faultId: 'gpu_unseated', nodeTestId: 'case-node-gpu-pcie', zone: 'gpu_pcie' },
      { faultId: 'missing_fpanel_power_sw', nodeTestId: 'case-node-power-panel', zone: 'power_panel' },
      { faultId: 'missing_atx_24pin', nodeTestId: 'case-node-power-panel', zone: 'power_panel' },
      { faultId: 'missing_cpu_power', nodeTestId: 'case-node-power-panel', zone: 'power_panel' },
      { faultId: 'missing_gpu_power', nodeTestId: 'case-node-gpu-pcie', zone: 'gpu_pcie' },
      { faultId: 'sata_no_power', nodeTestId: 'case-node-storage', zone: 'storage' },
      { faultId: 'cpu_fan_disconnected', nodeTestId: 'case-node-cpu-ram', zone: 'cpu_ram' },
      { faultId: 'monitor_cable_disconnected', nodeTestId: 'case-node-psu-io', zone: 'psu_io' },
    ];

    for (const { faultId, nodeTestId, zone } of faultZones) {
      await selectFault(page, faultId);
      await assertOverviewSpoilerFree(page);
      await openCaseNode(page, nodeTestId, zone);
      await assert3DSceneClean(page, `${zone} (${faultId})`);
      await expect(page.locator('.scene3d-port-tag')).toHaveCount(0);
      if (zone === 'power_panel') {
        await expect(page.getByTestId('svg-atx-24pin-plug')).toContainText('ATX_PWR1 24-pin');
      } else if (zone === 'storage') {
        await expect(page.getByTestId('svg-sata-power-drive-1')).toContainText('15-pin SATA Power');
        await expect(page.getByTestId('svg-sata-data-drive-1')).toContainText('7-pin SATA Data');
      } else if (zone === 'psu_io') {
        await expect(page.getByTestId('svg-ac-cord')).toContainText('220V IEC C14');
        await expect(page.getByTestId('svg-usb-keyboard')).toBeVisible();
      }
    }

    // 1. Power panel 3D direct click: EPS 8-pin toggles disconnected -> connected
    await selectFault(page, 'missing_cpu_power');
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await expect(page.getByTestId('svg-eps-cpu-plug')).toHaveAttribute(
      'data-connected',
      'false',
    );
    await page.getByTestId('svg-eps-cpu-plug').click();
    await expect(page.getByTestId('svg-eps-cpu-plug')).toHaveAttribute(
      'data-connected',
      'true',
    );

    // 2. Power panel 3D direct click: ATX 24-pin toggles disconnected -> connected
    await selectFault(page, 'missing_atx_24pin');
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await expect(page.getByTestId('svg-atx-24pin-plug')).toHaveAttribute(
      'data-connected',
      'false',
    );
    await page.getByTestId('svg-atx-24pin-plug').click();
    await expect(page.getByTestId('svg-atx-24pin-plug')).toHaveAttribute(
      'data-connected',
      'true',
    );

    // 3. GPU 3D direct click: bare-mesh click directly on the GPU's empty 8-pin PCIe socket connects power WITHOUT unseating the GPU!
    await page.setViewportSize({ width: 1440, height: 900 });
    await selectFault(page, 'missing_gpu_power');
    await openCaseNode(page, 'case-node-gpu-pcie', 'gpu_pcie');
    await page.waitForTimeout(550);
    await expect(page.getByTestId('svg-gpu-power-plug')).toHaveAttribute(
      'data-connected',
      'false',
    );
    await expect(page.getByTestId('svg-gpu-seat')).toHaveAttribute(
      'data-seated',
      'true',
    );
    const gpuCanvasBox = await page
      .getByTestId('pc-case-3d-canvas')
      .boundingBox();
    expect(gpuCanvasBox).not.toBeNull();
    const gpuSocketX = gpuCanvasBox!.x + gpuCanvasBox!.width * 0.458;
    const gpuSocketY = gpuCanvasBox!.y + gpuCanvasBox!.height * 0.468;
    const gpuHitTag = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? '',
      { x: gpuSocketX, y: gpuSocketY },
    );
    expect(gpuHitTag).toBe('CANVAS');
    await page.mouse.click(gpuSocketX, gpuSocketY);
    await expect(page.getByTestId('svg-gpu-power-plug')).toHaveAttribute(
      'data-connected',
      'true',
    );
    await expect(page.getByTestId('svg-gpu-seat')).toHaveAttribute(
      'data-seated',
      'true',
    );

    // 3a. Power panel bare-mesh click on 9-pin F_PANEL header connects POWER SW directly
    await selectFault(page, 'missing_fpanel_power_sw');
    await openCaseNode(page, 'case-node-power-panel', 'power_panel');
    await page.waitForTimeout(550);
    await expect(page.getByTestId('svg-fpanel-pwr-plug')).toHaveAttribute(
      'data-connected',
      'false',
    );
    const fpCanvasBox = await page
      .getByTestId('pc-case-3d-canvas')
      .boundingBox();
    expect(fpCanvasBox).not.toBeNull();
    const fpX = fpCanvasBox!.x + fpCanvasBox!.width * 0.56;
    const fpY = fpCanvasBox!.y + fpCanvasBox!.height * 0.87;
    const fpHitTag = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? '',
      { x: fpX, y: fpY },
    );
    expect(fpHitTag).toBe('CANVAS');
    await page.mouse.click(fpX, fpY);
    await expect(page.getByTestId('svg-fpanel-pwr-plug')).toHaveAttribute(
      'data-connected',
      'true',
    );

    // 3b. Manual overview camera orbit works smoothly without rendering removed "Сброс ракурса" button
    await page.getByTestId('system-unit-back-btn').click();
    const ovBox = await page.getByTestId('pc-case-3d-canvas').boundingBox();
    expect(ovBox).not.toBeNull();
    await page.mouse.move(ovBox!.x + 60, ovBox!.y + 80);
    await page.mouse.down();
    await page.mouse.move(ovBox!.x + 260, ovBox!.y + 95, { steps: 6 });
    await page.mouse.up();
    await expect(
      page.getByRole('button', { name: 'Сброс ракурса' }),
    ).toHaveCount(0);
    await selectFault(page, 'ac_cord_unplugged');
    await expect(
      page.getByRole('button', { name: 'Сброс ракурса' }),
    ).toHaveCount(0);

    // 4. PSU 3D rear orbit direct clicks: hover tooltip, loose 220V AC cord lying on desk, & bare-mesh 3D rocker switch I/O
    await selectFault(page, 'ac_cord_unplugged');
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.waitForTimeout(550);
    await expect(page.getByTestId('svg-ac-cord')).toHaveAttribute(
      'data-connected',
      'false',
    );
    // Hover over 3D pin shows crisp non-blocking tooltip pill
    await page.getByTestId('svg-ac-cord').hover();
    await expect(page.getByTestId('scene3d-hover-tooltip')).toBeVisible();
    await expect(page.getByTestId('scene3d-hover-tooltip')).toContainText('220V IEC C14');
    await page.getByTestId('svg-ac-cord').click();
    await expect(page.getByTestId('svg-ac-cord')).toHaveAttribute(
      'data-connected',
      'true',
    );

    // Unplug AC cord again and verify clicking directly on the loose 220V AC cord lying on the desk beside the tower connects it!
    await page.getByTestId('svg-ac-cord').click();
    await expect(page.getByTestId('svg-ac-cord')).toHaveAttribute(
      'data-connected',
      'false',
    );
    await page.waitForTimeout(200);
    const acCanvasBox = await page
      .getByTestId('pc-case-3d-canvas')
      .boundingBox();
    expect(acCanvasBox).not.toBeNull();
    // Sweep across the left desk region where the loose IEC C13 plug lies to verify direct 3D mesh hit
    let looseCordHit = false;
    for (const [fx, fy] of [
      [0.34, 0.87],
      [0.32, 0.86],
      [0.36, 0.86],
      [0.33, 0.89],
    ] as const) {
      const lx = acCanvasBox!.x + acCanvasBox!.width * fx;
      const ly = acCanvasBox!.y + acCanvasBox!.height * fy;
      await page.mouse.move(lx, ly);
      await page.waitForTimeout(45);
      const tipText = await page.evaluate(
        () => document.querySelector('[data-testid="scene3d-hover-tooltip"]')?.textContent ?? '',
      );
      if (tipText.includes('лежит слева') || tipText.includes('IEC C13')) {
        await page.mouse.click(lx, ly);
        looseCordHit = true;
        break;
      }
    }
    expect(looseCordHit, 'Expected loose 220V AC cord on left workbench desk to be directly hoverable & clickable').toBe(true);
    await expect(page.getByTestId('svg-ac-cord')).toHaveAttribute(
      'data-connected',
      'true',
    );

    await selectFault(page, 'psu_switch_off');
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await page.waitForTimeout(550);
    await expect(page.getByTestId('svg-psu-switch')).toHaveAttribute(
      'data-on',
      'false',
    );
    const psuCanvasBox = await page
      .getByTestId('pc-case-3d-canvas')
      .boundingBox();
    expect(psuCanvasBox).not.toBeNull();
    let rockerHit = false;
    for (const [fx, fy] of [
      [0.495, 0.77],
      [0.50, 0.75],
      [0.49, 0.79],
      [0.51, 0.77],
      [0.495, 0.73],
    ] as const) {
      const swX = psuCanvasBox!.x + psuCanvasBox!.width * fx;
      const swY = psuCanvasBox!.y + psuCanvasBox!.height * fy;
      const swHitTag = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? '',
        { x: swX, y: swY },
      );
      if (swHitTag !== 'CANVAS') continue;
      await page.mouse.move(swX, swY);
      await page.waitForTimeout(45);
      const tipText = await page.evaluate(
        () => document.querySelector('[data-testid="scene3d-hover-tooltip"]')?.textContent ?? '',
      );
      if (tipText.includes('Тумблер БП')) {
        await page.mouse.click(swX, swY);
        rockerHit = true;
        break;
      }
    }
    expect(
      rockerHit,
      'Expected bare-mesh 3D PSU rocker switch on rear panel to be directly hoverable & clickable',
    ).toBe(true);
    await expect(page.getByTestId('svg-psu-switch')).toHaveAttribute(
      'data-on',
      'true',
    );

    // 5. BiosScreen cpu_fan_disconnected H/W Monitor .bios-text-warn color verification
    await selectFault(page, 'cpu_fan_disconnected');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-post_error')).toBeVisible();
    await page.getByTestId('post-f1-bios-btn').click();
    const biosScreen = page.getByTestId('monitor-phase-bios');
    await expect(biosScreen).toBeVisible();
    const warnCell = biosScreen.locator('.bios-text-warn');
    await expect(warnCell).toHaveText('64 °C [ПОВЫШЕНА]');
    await expect(warnCell).toHaveCSS('color', 'rgb(252, 211, 77)');

    expect(errors).toEqual([]);
  });
});
