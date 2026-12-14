import type { MonitorPeripheralSpec, PeripheralSpec } from '../types/hardware';

export const KEYBOARD: PeripheralSpec = {
  id: 'periph-usb-keyboard',
  name: 'USB-клавиатура',
  type: 'keyboard',
  interfaceLabel: 'USB 2.0 Type-A',
  descriptionRu:
    'Стандартная проводная клавиатура для входа в UEFI BIOS (DEL/F2), Boot Menu (F12) и работы в ОС.',
};

export const MOUSE: PeripheralSpec = {
  id: 'periph-usb-mouse',
  name: 'USB-мышь',
  type: 'mouse',
  interfaceLabel: 'USB 2.0 Type-A',
  descriptionRu:
    'Стандартная проводная оптическая мышь для навигации в мастере установки ОС и на рабочем столе.',
};

export const MONITOR: MonitorPeripheralSpec = {
  id: 'periph-monitor-24fhd',
  name: 'Монитор 24" Full HD',
  type: 'monitor',
  resolution: '1920x1080',
  diagonalInches: 24,
  inputs: ['VGA', 'HDMI', 'DisplayPort'],
  descriptionRu:
    'Учебный монитор 24" (1920x1080) с цифровыми и аналоговым входами VGA, HDMI и DisplayPort.',
};

export const BOOTABLE_USB: PeripheralSpec = {
  id: 'periph-bootable-usb',
  name: 'Загрузочная USB-флешка (Установщик ОС)',
  type: 'bootable_usb',
  interfaceLabel: 'USB 3.0 Type-A',
  descriptionRu:
    'Загрузочный носитель с образом операционной системы для установки на чистый накопитель.',
};

export const PERIPHERALS = {
  KEYBOARD,
  MOUSE,
  MONITOR,
  BOOTABLE_USB,
} as const;
