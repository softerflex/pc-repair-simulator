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
  if ((await monitorBody.getAttribute('data-face')) === targetFace) {
    return;
  }
  const vpBox = await page.locator('.monitor-3d-viewport').boundingBox();
  expect(vpBox).not.toBeNull();
  const y = vpBox!.y + vpBox!.height * 0.25;
  const startX =
    direction === 'right' ? vpBox!.x + 28 : vpBox!.x + vpBox!.width - 28;
  const delta = Math.min(250, vpBox!.width - 56);
  const endX = direction === 'right' ? startX + delta : startX - delta;

  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(endX, y, { steps: 14 });
  await page.mouse.up();
  await expect(monitorBody).toHaveAttribute('data-face', targetFace);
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

test.describe('PC Repair Simulator — Spoiler-Free 3D Overview, POST Card & All 24 Fault Repairs', () => {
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
    await expect(page.locator('[data-testid="fault-select"] option')).toHaveCount(25);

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

    // 3. monitor_on_mobo_with_dgpu (verify Monitor OSD is spoiler-free, repair directly via 3D Monitor rear panel!)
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

    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-panel')).toBeVisible();
    await page.getByTestId('monitor-rear-cable-target').selectOption('gpu');
    await rotateMonitorByDrag(page, 'front', 'left');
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
    await openHintAndVerifyTarget(page, /ATX 24-pin/i, /Питание \/ F_PANEL/i);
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
    await openHintAndVerifyTarget(page, /CPU_PWR/i, /Питание \/ F_PANEL/i);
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
    await openHintAndVerifyTarget(page, /PWR_SW/i, /Питание \/ F_PANEL/i);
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

    // 14. monitor_wrong_input (repaired directly via 3D Monitor rear ports!)
    await selectFault(page, 'monitor_wrong_input');
    await page.getByTestId('power-btn').click();
    const wrongInputNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(wrongInputNoSig).toBeVisible();
    await expect(wrongInputNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(wrongInputNoSig).not.toContainText('Проверьте');
    await openHintAndVerifyTarget(page, /вход/i, /БП, Rear I\/O/i);

    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-panel')).toBeVisible();
    const cablePort = await page
      .getByTestId('monitor-rear-cable-port')
      .inputValue();
    await page.getByTestId(`monitor-rear-input-${cablePort}`).click();
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 15. monitor_power_off (repaired directly via 3D Monitor rear power switch!)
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
    // Monitor chin must stay realistic & spoiler-free (no screaming "ВЫКЛ" amber badge or lit OSD while powered off!)
    const monitorChin = page.locator('.monitor-bezel-chin');
    await expect(monitorChin).not.toContainText('ВЫКЛ');
    await expect(monitorChin).not.toContainText('OSD:');
    await expect(page.getByTestId('monitor-bezel-power-btn')).not.toHaveClass(
      /is-off/,
    );
    await expect(page.getByTestId('post-speaker-badge')).toContainText(
      '1 короткий',
    );
    await openHintAndVerifyTarget(page, /монитор/i, /БП, Rear I\/O/i);

    await rotateMonitorByDrag(page, 'rear', 'right');
    // Rear rocker O (OFF) uses active-off styling, NOT green active-on!
    await expect(
      page.locator('.monitor-rocker-half.active-off'),
    ).toHaveText('O');
    await expect(page.locator('.monitor-rocker-half.active-on')).toHaveCount(0);
    await page.getByTestId('monitor-rear-power-btn').click();
    await expect(page.getByTestId('monitor-rear-power-btn')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('.monitor-rocker-half.active-on')).toHaveText('I');
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 16. monitor_cable_disconnected (repaired directly via 3D Monitor rear cable & input controls!)
    await selectFault(page, 'monitor_cable_disconnected');
    await page.getByTestId('power-btn').click();
    const discNoSig = page.getByTestId('monitor-phase-no_signal');
    await expect(discNoSig).toBeVisible();
    await expect(discNoSig).toContainText('НЕТ СИГНАЛА (NO SIGNAL)');
    await expect(discNoSig).not.toContainText('Проверьте');
    await openHintAndVerifyTarget(page, /видеокабель/i, /БП, Rear I\/O/i);

    await rotateMonitorByDrag(page, 'rear', 'right');
    const gpuOptionDisabled = await page
      .locator('[data-testid="monitor-rear-cable-target"] option[value="gpu"]')
      .isDisabled();
    await page
      .getByTestId('monitor-rear-cable-target')
      .selectOption(gpuOptionDisabled ? 'mobo' : 'gpu');
    const attachedPort = await page
      .getByTestId('monitor-rear-cable-port')
      .inputValue();
    await page.getByTestId(`monitor-rear-input-${attachedPort}`).click();
    await rotateMonitorByDrag(page, 'front', 'left');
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

  test('diagnoses and repairs all 7 new fault scenarios (USB Keyboard/Mouse POST 98/99, compound power/SATA/GPU faults, and monitor off + wrong digital input)', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 18. usb_keyboard_disconnected (AMI POST 98, live hot-plug recovery in psu_io)
    await selectFault(page, 'usb_keyboard_disconnected');
    await page.getByTestId('power-btn').click();
    const kbdPostErr = page.getByTestId('monitor-phase-post_error');
    await expect(kbdPostErr).toBeVisible();
    await expect(kbdPostErr).toContainText('Keyboard Error or No Keyboard Present');
    await expect(kbdPostErr).not.toContainText(/Проверьте|Убедитесь/i);
    await expect(page.getByTestId('post-card-code')).toHaveAttribute('data-final-code', '98');
    await openHintAndVerifyTarget(page, /клавиатур/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await expect(page.getByTestId('svg-usb-keyboard')).toHaveAttribute('data-connected', 'false');
    await page.getByTestId('svg-usb-keyboard').click();
    await expect(page.getByTestId('svg-usb-keyboard')).toHaveAttribute('data-connected', 'true');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
    await verifyRecoveredOs(page);

    // 19. usb_mouse_disconnected (AMI POST 99, live hot-plug recovery in psu_io)
    await selectFault(page, 'usb_mouse_disconnected');
    await page.getByTestId('power-btn').click();
    const mousePostErr = page.getByTestId('monitor-phase-post_error');
    await expect(mousePostErr).toBeVisible();
    await expect(mousePostErr).toContainText('Mouse Error: USB Pointer Device Not Detected');
    await expect(mousePostErr).not.toContainText(/Проверьте|Убедитесь/i);
    await expect(page.getByTestId('post-card-code')).toHaveAttribute('data-final-code', '99');
    await openHintAndVerifyTarget(page, /мыш/i, /БП, Rear I\/O/i);
    await openCaseNode(page, 'case-node-psu-io', 'psu_io');
    await expect(page.getByTestId('svg-usb-mouse')).toHaveAttribute('data-connected', 'false');
    await page.getByTestId('svg-usb-mouse').click();
    await expect(page.getByTestId('svg-usb-mouse')).toHaveAttribute('data-connected', 'true');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
    await page.getByTestId('post-continue-btn').click();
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

    // 24. monitor_off_and_wrong_input (HDMI/DisplayPort digital mismatch + monitor power OFF)
    await selectFault(page, 'monitor_off_and_wrong_input');
    await page.getByTestId('power-btn').click();
    await expect(page.getByTestId('monitor-phase-off')).toBeVisible();
    await expect(page.getByTestId('monitor-phase-off')).toHaveText('');
    await openHintAndVerifyTarget(page, /монитор|вход/i, /БП, Rear I\/O/i);
    await rotateMonitorByDrag(page, 'rear', 'right');
    await expect(page.getByTestId('monitor-rear-input-VGA')).toHaveCount(0);
    await page.getByTestId('monitor-rear-power-btn').click();
    const targetDigitalPort = await page
      .getByTestId('monitor-rear-cable-port')
      .inputValue();
    expect(['HDMI', 'DisplayPort']).toContain(targetDigitalPort);
    await page.getByTestId(`monitor-rear-input-${targetDigitalPort}`).click();
    await rotateMonitorByDrag(page, 'front', 'left');
    await expect(page.getByTestId('monitor-phase-post_logo')).toBeVisible();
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
      await page.waitForTimeout(40);
      const tipText = (await page.locator('[data-testid="scene3d-hover-tooltip"]').textContent().catch(() => '')) ?? '';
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
      await page.waitForTimeout(40);
      const tipText =
        (await page
          .locator('[data-testid="scene3d-hover-tooltip"]')
          .textContent()
          .catch(() => '')) ?? '';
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
