import {
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getStorageById,
} from '../data';
import type {
  PostCardSnapshot,
  PostLedStatus,
  PostResult,
  PostVideoSignal,
  RigState,
  ScreenPhase,
} from '../types/rig';
import {
  getEffectiveRamSpeedMt,
  getRequiredGpuPcieConnectors,
  validateRigCompatibility,
} from './compatibility';

const EMPTY_LEDS: PostLedStatus = {
  cpu: false,
  dram: false,
  vga: false,
  boot: false,
};

export function getDetectedDriveIds(state: RigState): string[] {
  if (!state.motherboardId) {
    return [];
  }

  const detected: string[] = [];
  for (const drive of state.drives) {
    const spec = getStorageById(drive.storageId);
    if (!spec) continue;
    if (spec.interface === 'M2_NVME') {
      detected.push(drive.instanceId);
    } else if (drive.sataDataConnected && drive.sataPowerConnected) {
      detected.push(drive.instanceId);
    }
  }
  return detected;
}

export function evaluateVideoSignal(
  state: RigState,
  postReachedVideoInit = true,
): PostVideoSignal {
  if (!postReachedVideoInit) {
    return {
      hasSignal: false,
      reasonRu: 'Нет видеосигнала (POST не дошёл до инициализации графики)',
    };
  }

  if (!state.monitor.powerOn) {
    return {
      hasSignal: false,
      reasonRu: 'Нет питания монитора (220V IEC C14)',
    };
  }

  const { target, port } = state.cables.monitorCable;
  if (target === 'none' || !port) {
    return {
      hasSignal: false,
      reasonRu: 'Видеокабель монитора не подключён к ПК',
    };
  }

  const motherboard = getMotherboardById(state.motherboardId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;

  if (gpu) {
    if (target === 'mobo') {
      return {
        hasSignal: false,
        reasonRu:
          'Нет сигнала (кабель монитора подключён к материнской плате, но при установленной видеокарте активны только её выходы)',
      };
    }

    if (!gpu.videoOutputs.includes(port)) {
      return {
        hasSignal: false,
        reasonRu: `Нет сигнала (на видеокарте ${gpu.name} отсутствует порт ${port})`,
      };
    }

    if (state.monitor.inputSource !== port) {
      return {
        hasSignal: false,
        reasonRu: `Нет сигнала (Выбран вход ${state.monitor.inputSource}, кабель подключён к ${port})`,
      };
    }

    return {
      hasSignal: true,
      reasonRu: null,
    };
  }

  if (!motherboard) {
    return {
      hasSignal: false,
      reasonRu: 'Нет сигнала (материнская плата не установлена)',
    };
  }

  if (target === 'gpu') {
    return {
      hasSignal: false,
      reasonRu: 'Нет сигнала (дискретная видеокарта не установлена)',
    };
  }

  if (!motherboard.onboardVideoOutputs.includes(port)) {
    return {
      hasSignal: false,
      reasonRu: `Нет сигнала (на плате ${motherboard.name} отсутствует порт ${port})`,
    };
  }

  if (state.monitor.inputSource !== port) {
    return {
      hasSignal: false,
      reasonRu: `Нет сигнала (Выбран вход ${state.monitor.inputSource}, кабель подключён к ${port})`,
    };
  }

  return {
    hasSignal: true,
    reasonRu: null,
  };
}

export function evaluatePost(state: RigState): PostResult {
  const motherboard = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;

  const effectiveRamSpeedMt = getEffectiveRamSpeedMt(
    cpu,
    motherboard,
    state.ramSticks,
  );
  const detectedDriveIds = getDetectedDriveIds(state);

  const hasStandbyPower = Boolean(
    psu &&
      motherboard &&
      state.cables.acCordConnected &&
      state.cables.psuSwitchOn &&
      state.cables.atx24Pin,
  );

  if (!psu) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: false,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'no_psu',
      errorMessageRu: 'Блок питания не установлен',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет питания (блок питания не установлен)',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.acCordConnected) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: false,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'no_ac_power',
      errorMessageRu: 'Сетевой кабель 220В не подключён к блоку питания',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет питания 220В',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.psuSwitchOn) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: false,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'psu_switch_off',
      errorMessageRu:
        'Тумблер на блоке питания выключен (положение «O») — дежурное питание отсутствует',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Питание отключено тумблером на БП',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.atx24Pin) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: false,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'missing_atx_24pin',
      errorMessageRu:
        'Не подключён основной разъём питания материнской платы ATX 24-pin',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет дежурного питания платы (ATX 24-pin)',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  if (!motherboard) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'no_motherboard',
      errorMessageRu: 'Материнская плата не установлена',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Материнская плата не установлена',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.frontPanelPowerSw) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: true,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'missing_fpanel_power_sw',
      errorMessageRu:
        'Дежурное питание 5VSB подано, но кнопка питания не реагирует: отключён кабель PWR_SW на колодке F_PANEL',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'ПК не запускается (отключён PWR_SW на F_PANEL)',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  const peakDraw = Math.round(
    (cpu?.tdpWatts ?? 0) * 1.25 + (gpu?.tdpWatts ?? 0) * 1.15 + 75,
  );
  if (psu.wattage < peakDraw) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: true,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: 'psu_overload',
      errorMessageRu: `Перегрузка блока питания (${psu.wattage} Вт): расчётная нагрузка системы ~${peakDraw} Вт — сработала защита от перегрузки`,
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Защита БП от перегрузки (psu_overload)',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  const compat = validateRigCompatibility(state);
  const fatalHardwareIssue = compat.errors.find(
    (err) =>
      err.code === 'CPU_SOCKET_MISMATCH' ||
      err.code === 'CPU_GEN_UNSUPPORTED' ||
      err.code === 'CPU_MEMORY_MISMATCH' ||
      err.code === 'RAM_TYPE_MISMATCH' ||
      err.code === 'RAM_SLOTS_FULL' ||
      err.code === 'RAM_CAPACITY_EXCEEDED' ||
      err.code === 'COOLER_SOCKET_MISMATCH',
  );
  if (fatalHardwareIssue) {
    return {
      ok: false,
      fansSpinning: false,
      hasStandbyPower: true,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: null,
      errorCode: fatalHardwareIssue.code ?? 'compatibility_error',
      errorMessageRu:
        fatalHardwareIssue.reasonRu ??
        'Обнаружена критическая несовместимость комплектующих',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Запуск заблокирован из-за несовместимости комплектующих',
      },
      detectedDriveIds: [],
      effectiveRamSpeedMt,
    };
  }

  // CPU presence and EPS power checks
  if (!cpu) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { cpu: true, dram: false, vga: false, boot: false },
      beepCodeRu: null,
      errorCode: 'no_cpu',
      errorMessageRu:
        'Процессор не установлен — горит диагностический индикатор CPU',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет сигнала (Ошибка CPU: процессор не установлен)',
      },
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.epsCpuPower) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { cpu: true, dram: false, vga: false, boot: false },
      beepCodeRu: null,
      errorCode: 'missing_cpu_power',
      errorMessageRu:
        'Не подключён кабель питания процессора 4+4 pin EPS (CPU_PWR) — горит индикатор CPU',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет сигнала (Ошибка CPU: отсутствует питание CPU_PWR)',
      },
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  // DRAM checks
  if (state.ramSticks.length === 0) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { cpu: false, dram: true, vga: false, boot: false },
      beepCodeRu: '3 длинных сигнала (ошибка ОЗУ — модули не установлены)',
      errorCode: 'no_ram',
      errorMessageRu:
        'Оперативная память не установлена — горит диагностический индикатор DRAM',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет сигнала (Ошибка DRAM: память не установлена)',
      },
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  if (state.ramSticks.some((stick) => !stick.seated)) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { cpu: false, dram: true, vga: false, boot: false },
      beepCodeRu: '3 длинных сигнала (ошибка инициализации ОЗУ)',
      errorCode: 'ram_unseated',
      errorMessageRu:
        'Модуль ОЗУ не защёлкнут до конца в слоте DIMM — горит индикатор DRAM',
      videoSignal: {
        hasSignal: false,
        reasonRu: 'Нет сигнала (Ошибка DRAM: модуль ОЗУ не защёлкнут)',
      },
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  // VGA checks
  if (gpu) {
    if (!state.gpuSeated) {
      return {
        ok: false,
        fansSpinning: true,
        hasStandbyPower: true,
        ledStatus: { cpu: false, dram: false, vga: true, boot: false },
        beepCodeRu: '1 длинный + 3 коротких сигнала (ошибка VGA)',
        errorCode: 'gpu_unseated',
        errorMessageRu:
          'Видеокарта не до конца вставлена в слот PCIe x16 — контакт нарушен, код POST d6',
        videoSignal: {
          hasSignal: false,
          reasonRu:
            'Нет сигнала (Ошибка VGA: видеокарта не зафиксирована в слоте PCIe x16)',
        },
        detectedDriveIds,
        effectiveRamSpeedMt,
      };
    }

    const requiredConnectors = getRequiredGpuPcieConnectors(gpu);
    if (requiredConnectors > 0 && !state.cables.gpuPowerConnected) {
      const videoSignal = evaluateVideoSignal(state, true);
      return {
        ok: false,
        fansSpinning: true,
        hasStandbyPower: true,
        ledStatus: { cpu: false, dram: false, vga: true, boot: false },
        beepCodeRu: '1 длинный + 3 коротких сигнала (ошибка VGA)',
        errorCode: 'missing_gpu_power',
        errorMessageRu:
          'PLEASE POWER DOWN AND CONNECT THE PCIe POWER CABLE(S) FOR THIS GRAPHICS CARD.',
        videoSignal,
        detectedDriveIds,
        effectiveRamSpeedMt,
      };
    }
  } else {
    if (cpu.integratedGraphics === null) {
      return {
        ok: false,
        fansSpinning: true,
        hasStandbyPower: true,
        ledStatus: { cpu: false, dram: false, vga: true, boot: false },
        beepCodeRu: '1 длинный + 3 коротких сигнала (видеоадаптер не найден)',
        errorCode: 'no_graphics_device',
        errorMessageRu: `Дискретная видеокарта не установлена, а процессор ${cpu.name} не имеет встроенного видеоядра — горит индикатор VGA`,
        videoSignal: {
          hasSignal: false,
          reasonRu: 'Нет сигнала (Ошибка VGA: нет графического адаптера)',
        },
        detectedDriveIds,
        effectiveRamSpeedMt,
      };
    }

    if (motherboard.onboardVideoOutputs.length === 0) {
      return {
        ok: false,
        fansSpinning: true,
        hasStandbyPower: true,
        ledStatus: { cpu: false, dram: false, vga: true, boot: false },
        beepCodeRu: '1 длинный + 3 коротких сигнала (нет видеовыходов на плате)',
        errorCode: 'no_video_outputs',
        errorMessageRu: `На материнской плате ${motherboard.name} отсутствуют видеовыходы — требуется дискретная видеокарта`,
        videoSignal: {
          hasSignal: false,
          reasonRu: 'Нет сигнала (Ошибка VGA: отсутствуют видеовыходы на плате)',
        },
        detectedDriveIds,
        effectiveRamSpeedMt,
      };
    }
  }

  // Video subsystem initialized cleanly; evaluate monitor signal
  const videoSignal = evaluateVideoSignal(state, true);

  // Cooling checks (renderable POST errors on monitor)
  if (!cooler) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { cpu: true, dram: false, vga: false, boot: false },
      beepCodeRu: 'Прерывистый сигнал перегрева CPU',
      errorCode: 'no_cooler',
      errorMessageRu:
        'CPU Over Temperature Error! Система остановлена для защиты процессора',
      videoSignal,
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.cpuFanConnected) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { cpu: false, dram: false, vga: false, boot: false },
      beepCodeRu: '2 коротких сигнала (ошибка вентилятора CPU_FAN)',
      errorCode: 'cpu_fan_disconnected',
      errorMessageRu:
        'CPU Fan Error! Speed 0 RPM detected. Press F1 to Run SETUP.',
      videoSignal,
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  // USB console input device checks (AMI UEFI DXE codes 98 / 99)
  if (!state.cables.usbKeyboardConnected) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: '2 коротких сигнала (ошибка USB-клавиатуры)',
      errorCode: 'missing_usb_keyboard',
      errorMessageRu: 'Keyboard Error or No Keyboard Present. System Halted.',
      videoSignal,
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  if (!state.cables.usbMouseConnected) {
    return {
      ok: false,
      fansSpinning: true,
      hasStandbyPower: true,
      ledStatus: { ...EMPTY_LEDS },
      beepCodeRu: '2 коротких сигнала (ошибка USB-мыши)',
      errorCode: 'missing_usb_mouse',
      errorMessageRu: 'Mouse Error: USB Pointer Device Not Detected. System Halted.',
      videoSignal,
      detectedDriveIds,
      effectiveRamSpeedMt,
    };
  }

  return {
    ok: true,
    fansSpinning: true,
    hasStandbyPower: true,
    ledStatus: { ...EMPTY_LEDS },
    beepCodeRu: '1 короткий сигнал (POST пройден успешно)',
    errorCode: null,
    errorMessageRu: null,
    videoSignal,
    detectedDriveIds,
    effectiveRamSpeedMt,
  };
}

export function isRenderablePostErrorCode(errorCode: string | null): boolean {
  return (
    errorCode === 'no_cooler' ||
    errorCode === 'cpu_fan_disconnected' ||
    errorCode === 'missing_gpu_power' ||
    errorCode === 'missing_usb_keyboard' ||
    errorCode === 'missing_usb_mouse'
  );
}

export function computeInitialScreenPhaseAfterPost(
  state: RigState,
  postResult: PostResult,
): ScreenPhase {
  if (state.powerState === 'off' || !postResult.fansSpinning) {
    return 'off';
  }

  if (!state.monitor.powerOn) {
    return 'off';
  }

  if (isRenderablePostErrorCode(postResult.errorCode)) {
    return postResult.videoSignal.hasSignal ? 'post_error' : 'no_signal';
  }

  if (!postResult.ok || !postResult.videoSignal.hasSignal) {
    return 'no_signal';
  }

  return 'post_logo';
}

export interface PostCodeReferenceEntry {
  code: string;
  stageRu: string;
  meaningRu: string;
}

export const POST_CODE_REFERENCE: readonly PostCodeReferenceEntry[] = [
  {
    code: '--',
    stageRu: 'Нет старта / Дежурный режим',
    meaningRu:
      'Плата не запущена. Если горит светодиод 3V3SB — дежурное питание в норме (проверьте кнопку питания и колодку F_PANEL PWR_SW). Если 3V3SB не горит — проверьте кабель 220В, тумблер БП и ATX 24-pin.',
  },
  {
    code: '00',
    stageRu: 'Инициализация CPU не началась',
    meaningRu:
      'Основные напряжения (+12V/+5V/+3.3V) поданы, но процессор не стартует (часто активен RST). Проверьте установку процессора и питание CPU_PWR (4+4 pin EPS).',
  },
  {
    code: '55',
    stageRu: 'Оперативная память (DRAM)',
    meaningRu:
      'AMI UEFI: память не обнаружена или ошибка инициализации DIMM. Проверьте наличие модулей ОЗУ, их посадку до щелчка защёлок и совместимость слота.',
  },
  {
    code: 'd6',
    stageRu: 'Видеоподсистема (VGA / PCIe)',
    meaningRu:
      'AMI UEFI: не найдено устройство вывода изображения (No Console Output Devices). Проверьте посадку видеокарты в PCIe x16, кабель доп. питания PCIe 6+2 pin или наличие iGPU.',
  },
  {
    code: 'F2',
    stageRu: 'Остановка POST (Охлаждение)',
    meaningRu:
      'POST остановлен из-за критического предупреждения: отсутствует кулер процессора или не подключён вентилятор CPU_FAN (0 RPM).',
  },
  {
    code: '98',
    stageRu: 'Консоль ввода (USB-клавиатура)',
    meaningRu:
      'AMI UEFI: ошибка инициализации устройств ввода (Console Input Devices Connect) — USB-клавиатура не обнаружена на задней панели Rear I/O.',
  },
  {
    code: '99',
    stageRu: 'Указательное устройство (USB-мышь)',
    meaningRu:
      'AMI UEFI: ошибка инициализации указательного устройства — USB-мышь не обнаружена на задней панели Rear I/O.',
  },
  {
    code: 'A2',
    stageRu: 'Определение накопителей / POST OK',
    meaningRu:
      'Оборудование прошло POST (CPU/DRAM/VGA исправны), идёт опрос SATA/M.2 и ожидание загрузки. Если на мониторе чёрный экран при коде A2 — проверьте питание монитора, видеокабель и выбранный вход.',
  },
  {
    code: 'A9',
    stageRu: 'Настройка UEFI BIOS',
    meaningRu: 'Система находится в интерактивном меню конфигурации UEFI BIOS Setup.',
  },
  {
    code: 'Ab',
    stageRu: 'Выбор загрузочного устройства / Boot Error',
    meaningRu:
      'Открыто меню Boot Menu либо не найдено загрузочное устройство / ОС. Проверьте подключение SATA Data + SATA Power, M.2 и порядок загрузки в BIOS.',
  },
  {
    code: 'AA',
    stageRu: 'Загрузка с установочного носителя / ACPI',
    meaningRu: 'Управление передано загрузочной USB-флешке (мастер установки ОС).',
  },
  {
    code: 'A0',
    stageRu: 'Операционная система запущена',
    meaningRu: 'POST и загрузка завершены успешно, управление передано ОС.',
  },
] as const;

export function getPostCardSnapshot(state: RigState): PostCardSnapshot {
  const standby = state.postResult.hasStandbyPower;

  if (state.powerState !== 'on' || !state.postResult.fansSpinning) {
    return {
      code: '--',
      sequence: ['--'],
      rails: {
        sb3v3: standby,
        v12: false,
        v5: false,
        v33: false,
        clk: false,
        rst: false,
      },
    };
  }

  const err = state.postResult.errorCode;

  if (err === 'no_cpu' || err === 'missing_cpu_power') {
    return {
      code: '00',
      sequence: ['00'],
      rails: {
        sb3v3: true,
        v12: true,
        v5: true,
        v33: true,
        clk: false,
        rst: true,
      },
    };
  }

  if (err === 'no_ram' || err === 'ram_unseated') {
    return {
      code: '55',
      sequence: ['00', '10', '55'],
      rails: {
        sb3v3: true,
        v12: true,
        v5: true,
        v33: true,
        clk: true,
        rst: false,
      },
    };
  }

  if (
    err === 'gpu_unseated' ||
    err === 'missing_gpu_power' ||
    err === 'no_graphics_device' ||
    err === 'no_video_outputs'
  ) {
    return {
      code: 'd6',
      sequence: ['00', '10', '55', 'd6'],
      rails: {
        sb3v3: true,
        v12: true,
        v5: true,
        v33: true,
        clk: true,
        rst: false,
      },
    };
  }

  if (err === 'no_cooler' || err === 'cpu_fan_disconnected') {
    return {
      code: 'F2',
      sequence: ['00', '10', '55', 'd6', 'F2'],
      rails: {
        sb3v3: true,
        v12: true,
        v5: true,
        v33: true,
        clk: true,
        rst: false,
      },
    };
  }

  if (err === 'missing_usb_keyboard') {
    return {
      code: '98',
      sequence: ['00', '10', '55', 'd6', '98'],
      rails: {
        sb3v3: true,
        v12: true,
        v5: true,
        v33: true,
        clk: true,
        rst: false,
      },
    };
  }

  if (err === 'missing_usb_mouse') {
    return {
      code: '99',
      sequence: ['00', '10', '55', 'd6', '98', '99'],
      rails: {
        sb3v3: true,
        v12: true,
        v5: true,
        v33: true,
        clk: true,
        rst: false,
      },
    };
  }

  let code = 'A2';
  const seq = ['00', '10', '55', 'd6', 'A2'];

  if (state.screenPhase === 'bios') {
    code = 'A9';
    seq.push('A9');
  } else if (
    state.screenPhase === 'boot_error' ||
    state.screenPhase === 'boot_menu'
  ) {
    code = 'Ab';
    seq.push('Ab');
  } else if (state.screenPhase === 'os_installer') {
    code = 'AA';
    seq.push('AA');
  } else if (state.screenPhase === 'os_desktop') {
    code = 'A0';
    seq.push('A0');
  }

  return {
    code,
    sequence: seq,
    rails: {
      sb3v3: true,
      v12: true,
      v5: true,
      v33: true,
      clk: true,
      rst: false,
    },
  };
}
