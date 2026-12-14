export {
  canAttachGpuPower,
  canAttachMonitorCable,
  checkCoolerCompatibility,
  checkCpuMotherboardCompatibility,
  checkGpuCompatibility,
  checkPsuMotherboardCompatibility,
  checkRamMotherboardCompatibility,
  checkStorageCompatibility,
  getEffectiveRamSpeedMt,
  getRequiredGpuPcieConnectors,
  validateRigCompatibility,
  type RigValidationSummary,
} from './compatibility';

export {
  POST_CODE_REFERENCE,
  computeCpuTemperatureC,
  computeInitialScreenPhaseAfterPost,
  computeOsDiagnosticIssues,
  evaluatePost,
  evaluateVideoSignal,
  getDetectedDriveIds,
  getPostCardSnapshot,
  isRenderablePostErrorCode,
  type PostCodeReferenceEntry,
} from './postEngine';

export {
  commitBiosBootOrder,
  discardBiosPendingState,
  enterBiosState,
  getAllDetectedBootableIds,
  getBiosBootTargets,
  getBiosHwMonitorData,
  getBiosMainData,
  moveBootOption,
  normalizeBootOrder,
  type BiosBootTarget,
  type BiosHwMonitorData,
  type BiosMainData,
  type BiosRamSlotInfo,
  type BiosStoragePortInfo,
} from './biosEngine';

export {
  OS_EDITION_LABELS,
  advanceOsInstallerNext,
  createInitialOsInstallerState,
  evaluateBootTarget,
  finishOsInstallationAndReboot,
  formatOsInstallerDrive,
  getOsInstallerDetectedDrives,
  promoteDriveInBootOrder,
  resolveBootScreenPhase,
  selectOsInstallerDrive,
  setOsInstallerLicense,
  startOsInstallation,
  updateOsInstallerConfig,
  type BootEvaluationResult,
  type OsInstallerConfigPatch,
  type OsInstallerDriveOption,
} from './osEngine';

export {
  ALL_FAULT_IDS,
  FAULT_CATALOG,
  generateFaultRig,
  getHint,
  isFaultConditionFixed,
  isFaultResolved,
  pickRandomFaultId,
  type FaultCatalogEntry,
  type GenerateFaultOptions,
} from './faultGenerator';

export { rigReducer, type RigAction } from './rigReducer';
