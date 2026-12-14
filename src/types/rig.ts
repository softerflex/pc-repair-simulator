import type { MonitorInput, ZoomZoneId } from './hardware';
export type { MonitorInput, ZoomZoneId } from './hardware';

export type AppMode = 'free' | 'training';

export type PowerState = 'off' | 'on';

export type ScreenPhase =
  | 'off'
  | 'no_signal'
  | 'post_error'
  | 'post_logo'
  | 'bios'
  | 'boot_menu'
  | 'boot_error'
  | 'os_installer'
  | 'os_desktop';

export type BiosTab = 'main' | 'monitor' | 'boot' | 'exit';

export type OsInstallerStep =
  | 'language'
  | 'edition'
  | 'partition'
  | 'installing'
  | 'oobe_complete';

export type OsEditionId = 'win11_edu' | 'alt_linux_workstation';

export type NetworkMode = 'dhcp' | 'static';

export type FaultId =
  | 'sata_no_power'
  | 'sata_no_data'
  | 'sata_both_disconnected'
  | 'hdd_no_power'
  | 'hdd_no_data'
  | 'monitor_on_mobo_with_dgpu'
  | 'igpu_no_dgpu_cable_unplugged'
  | 'igpu_no_dgpu_wrong_input'
  | 'psu_switch_off'
  | 'ac_cord_unplugged'
  | 'psu_off_and_ac_unplugged'
  | 'missing_atx_24pin'
  | 'missing_cpu_power'
  | 'both_atx_and_eps_disconnected'
  | 'missing_gpu_power'
  | 'gpu_unseated'
  | 'gpu_unseated_and_no_power'
  | 'ram_unseated'
  | 'missing_fpanel_power_sw'
  | 'cpu_fan_disconnected'
  | 'cpu_unseated'
  | 'cooler_unmounted'
  | 'missing_thermal_paste'
  | 'underpowered_cooler_overheat'
  | 'cmos_battery_missing'
  | 'ethernet_disconnected'
  | 'usb_keyboard_disconnected'
  | 'usb_mouse_disconnected'
  | 'usb_keyboard_and_mouse_disconnected'
  | 'ethernet_and_usb_mouse_disconnected'
  | 'ethernet_and_cmos_missing'
  | 'wrong_boot_order'
  | 'monitor_wrong_input'
  | 'monitor_off_and_wrong_input'
  | 'monitor_power_off'
  | 'monitor_cable_disconnected'
  | 'no_os_installed';

export interface InstalledRamStick {
  slotIndex: number;
  ramId: string;
  seated: boolean;
}

export interface InstalledStorageDrive {
  instanceId: string;
  storageId: string;
  slotLabel: string;
  hasOs: boolean;
  sataDataConnected: boolean;
  sataPowerConnected: boolean;
}

export interface MonitorCableState {
  target: 'none' | 'mobo' | 'gpu';
  port: MonitorInput | null;
}

export interface RigCables {
  acCordConnected: boolean;
  psuSwitchOn: boolean;
  atx24Pin: boolean;
  epsCpuPower: boolean;
  frontPanelPowerSw: boolean;
  cpuFanConnected: boolean;
  gpuPowerConnected: boolean;
  monitorCable: MonitorCableState;
  ethernetConnected: boolean;
  usbKeyboardConnected: boolean;
  usbMouseConnected: boolean;
  bootableUsbConnected: boolean;
}

export interface MonitorState {
  powerOn: boolean;
  inputSource: MonitorInput;
}

export interface PostLedStatus {
  cpu: boolean;
  dram: boolean;
  vga: boolean;
  boot: boolean;
}

export interface PostVideoSignal {
  hasSignal: boolean;
  reasonRu: string | null;
}

export interface PostCardRails {
  sb3v3: boolean;
  v12: boolean;
  v5: boolean;
  v33: boolean;
  clk: boolean;
  rst: boolean;
}

export interface PostCardSnapshot {
  code: string;
  sequence: string[];
  rails: PostCardRails;
}

export type OsDiagnosticIssueCode =
  | 'no_internet'
  | 'no_keyboard'
  | 'no_mouse'
  | 'rtc_time_error'
  | 'cpu_overheat';

export interface OsDiagnosticIssue {
  code: OsDiagnosticIssueCode;
  severity: 'warning' | 'error';
  titleRu: string;
  detailRu: string;
}

export interface PostResult {
  ok: boolean;
  fansSpinning: boolean;
  hasStandbyPower: boolean;
  ledStatus: PostLedStatus;
  beepCodeRu: string | null;
  errorCode: string | null;
  errorMessageRu: string | null;
  videoSignal: PostVideoSignal;
  detectedDriveIds: string[];
  effectiveRamSpeedMt: number | null;
  cpuTempC: number;
  rtcReset: boolean;
  osIssues: OsDiagnosticIssue[];
}

export interface BiosState {
  activeTab: BiosTab;
  pendingBootOrder: string[];
}

export interface OsInstalledConfig {
  osEdition: OsEditionId;
  osEditionLabelRu: string;
  languageRu: string;
  keyboardLayoutRu: string;
  hostname: string;
  username: string;
  networkMode: NetworkMode;
  ipAddress: string;
  subnetMask: string;
  gateway: string;
}

export interface OsInstallerState {
  step: OsInstallerStep;
  osEdition: OsEditionId;
  languageRu: string;
  keyboardLayoutRu: string;
  licenseAccepted: boolean;
  selectedDriveInstanceId: string | null;
  formatted: boolean;
  hostname: string;
  username: string;
  networkMode: NetworkMode;
  ipAddress: string;
  subnetMask: string;
  gateway: string;
}

export interface HintInfo {
  titleRu: string;
  symptomRu: string;
  causeRu: string;
  actionRu: string;
  stepsRu: string[];
  theoryRu: string;
  targetZone: ZoomZoneId;
}

export interface CompatibilityResult {
  compatible: boolean;
  severity: 'ok' | 'warning' | 'error';
  reasonRu?: string;
  code?: string;
}

export interface RigState {
  mode: AppMode;
  activeZoomZone: ZoomZoneId;
  motherboardId: string | null;
  cpuId: string | null;
  cpuSeated: boolean;
  thermalPasteApplied: boolean;
  coolerId: string | null;
  coolerMounted: boolean;
  cmosBatteryInstalled: boolean;
  gpuId: string | null;
  gpuSeated: boolean;
  psuId: string | null;
  ramSticks: InstalledRamStick[];
  drives: InstalledStorageDrive[];
  bootOrder: string[];
  cables: RigCables;
  monitor: MonitorState;
  powerState: PowerState;
  screenPhase: ScreenPhase;
  resumeScreenPhase?: ScreenPhase;
  bootedDriveId?: string | null;
  bootCycleId: number;
  postResult: PostResult;
  bios: BiosState;
  osInstaller: OsInstallerState;
  installedOsConfig: OsInstalledConfig;
  activeFaultId: FaultId | null;
  isMysteryFault: boolean;
  hintUsedForCurrentFault: boolean;
  hintOpen: boolean;
  lastNoticeRu: string | null;
  noticePulseId?: number;
}
