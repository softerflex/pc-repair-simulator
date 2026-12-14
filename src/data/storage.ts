import type { StorageSpec } from '../types/hardware';

export const STORAGE_DRIVES: StorageSpec[] = [
  // M.2 NVMe SSD
  {
    id: 'ssd-m2-nv2-250',
    name: 'Kingston NV2 250GB M.2 NVMe',
    interface: 'M2_NVME',
    capacityGb: 250,
    readMbps: 3000,
  },
  {
    id: 'ssd-m2-970evo-500',
    name: 'Samsung 970 EVO Plus 500GB M.2 NVMe',
    interface: 'M2_NVME',
    capacityGb: 500,
    readMbps: 3500,
  },
  {
    id: 'ssd-m2-980pro-1000',
    name: 'Samsung 980 PRO 1TB M.2 NVMe',
    interface: 'M2_NVME',
    capacityGb: 1000,
    readMbps: 7000,
  },
  {
    id: 'ssd-m2-sn850x-2000',
    name: 'WD Black SN850X 2TB M.2 NVMe',
    interface: 'M2_NVME',
    capacityGb: 2000,
    readMbps: 7300,
  },

  // 2.5" SATA SSD
  {
    id: 'ssd-sata-a400-240',
    name: 'Kingston A400 240GB 2.5" SATA SSD',
    interface: 'SATA_25_SSD',
    capacityGb: 240,
    readMbps: 500,
  },
  {
    id: 'ssd-sata-mx500-500',
    name: 'Crucial MX500 500GB 2.5" SATA SSD',
    interface: 'SATA_25_SSD',
    capacityGb: 500,
    readMbps: 560,
  },
  {
    id: 'ssd-sata-wdblue-1000',
    name: 'WD Blue SA510 1TB 2.5" SATA SSD',
    interface: 'SATA_25_SSD',
    capacityGb: 1000,
    readMbps: 560,
  },
  {
    id: 'ssd-sata-870evo-1000',
    name: 'Samsung 870 EVO 1TB 2.5" SATA SSD',
    interface: 'SATA_25_SSD',
    capacityGb: 1000,
    readMbps: 560,
  },

  // 3.5" SATA HDD (7200 RPM)
  {
    id: 'hdd-sata-wdblue-1000',
    name: 'WD Blue 1TB 7200 RPM 3.5" SATA HDD',
    interface: 'SATA_35_HDD',
    capacityGb: 1000,
    readMbps: 150,
  },
  {
    id: 'hdd-sata-toshiba-p300-1000',
    name: 'Toshiba P300 1TB 7200 RPM 3.5" SATA HDD',
    interface: 'SATA_35_HDD',
    capacityGb: 1000,
    readMbps: 190,
  },
  {
    id: 'hdd-sata-barracuda-2000',
    name: 'Seagate BarraCuda 2TB 7200 RPM 3.5" SATA HDD',
    interface: 'SATA_35_HDD',
    capacityGb: 2000,
    readMbps: 220,
  },
  {
    id: 'hdd-sata-wdblack-4000',
    name: 'WD Black 4TB 7200 RPM 3.5" SATA HDD',
    interface: 'SATA_35_HDD',
    capacityGb: 4000,
    readMbps: 240,
  },
];
