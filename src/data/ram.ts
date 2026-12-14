import type { RamSpec } from '../types/hardware';

export const RAM_MODULES: RamSpec[] = [
  // DDR3 (240-pin)
  {
    id: 'ram-ddr3-4g-1600',
    name: 'Kingston ValueRAM 4GB DDR3-1600',
    memoryType: 'DDR3',
    pinCount: 240,
    notchKey: 'DDR3-KEY',
    capacityGb: 4,
    speedMt: 1600,
  },
  {
    id: 'ram-ddr3-8g-1600',
    name: 'Crucial 8GB DDR3-1600',
    memoryType: 'DDR3',
    pinCount: 240,
    notchKey: 'DDR3-KEY',
    capacityGb: 8,
    speedMt: 1600,
  },
  {
    id: 'ram-ddr3-8g-1866',
    name: 'Kingston HyperX Fury 8GB DDR3-1866',
    memoryType: 'DDR3',
    pinCount: 240,
    notchKey: 'DDR3-KEY',
    capacityGb: 8,
    speedMt: 1866,
  },

  // DDR4 (288-pin)
  {
    id: 'ram-ddr4-8g-2666',
    name: 'Samsung 8GB DDR4-2666',
    memoryType: 'DDR4',
    pinCount: 288,
    notchKey: 'DDR4-KEY',
    capacityGb: 8,
    speedMt: 2666,
  },
  {
    id: 'ram-ddr4-8g-3200',
    name: 'Kingston FURY Beast 8GB DDR4-3200',
    memoryType: 'DDR4',
    pinCount: 288,
    notchKey: 'DDR4-KEY',
    capacityGb: 8,
    speedMt: 3200,
  },
  {
    id: 'ram-ddr4-16g-3200',
    name: 'Corsair Vengeance LPX 16GB DDR4-3200',
    memoryType: 'DDR4',
    pinCount: 288,
    notchKey: 'DDR4-KEY',
    capacityGb: 16,
    speedMt: 3200,
  },
  {
    id: 'ram-ddr4-16g-3600',
    name: 'G.Skill Ripjaws V 16GB DDR4-3600',
    memoryType: 'DDR4',
    pinCount: 288,
    notchKey: 'DDR4-KEY',
    capacityGb: 16,
    speedMt: 3600,
  },

  // DDR5 (288-pin)
  {
    id: 'ram-ddr5-16g-4800',
    name: 'Crucial 16GB DDR5-4800',
    memoryType: 'DDR5',
    pinCount: 288,
    notchKey: 'DDR5-KEY',
    capacityGb: 16,
    speedMt: 4800,
  },
  {
    id: 'ram-ddr5-16g-5600',
    name: 'Kingston FURY Beast 16GB DDR5-5600',
    memoryType: 'DDR5',
    pinCount: 288,
    notchKey: 'DDR5-KEY',
    capacityGb: 16,
    speedMt: 5600,
  },
  {
    id: 'ram-ddr5-32g-6000',
    name: 'G.Skill Trident Z5 32GB DDR5-6000',
    memoryType: 'DDR5',
    pinCount: 288,
    notchKey: 'DDR5-KEY',
    capacityGb: 32,
    speedMt: 6000,
  },
];
