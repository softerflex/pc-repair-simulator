import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { DEFAULT_RIG_STATE } from './data';
import {
  FAULT_CATALOG,
  isFaultResolved,
  rigReducer,
  validateRigCompatibility,
  type RigAction,
} from './engine';
import { HintModal } from './components/HintModal';
import { Monitor3D } from './components/Monitor3D';
import { ProgressModal } from './components/ProgressModal';
import { SystemUnit3D } from './components/SystemUnit3D/SystemUnit3D';
import { TopBar } from './components/TopBar';
import { WorkbenchDrawer } from './components/WorkbenchDrawer';
import type { ScreenPhase } from './types/rig';
import { playPostBeepPattern } from './utils/postAudio';
import {
  getProgressCounts,
  loadAudioEnabled,
  loadTrainingProgress,
  recordFaultSolved,
  resetTrainingProgress,
  saveAudioEnabled,
  type TrainingProgressMap,
} from './utils/progressStorage';

type MobilePanel = 'schematic' | 'monitor';

const POWER_SAFETY_TEXT =
  'Сначала выключите ПК перед заменой внутренних компонентов или кабелей!';

const MOBILE_MONITOR_BADGE: Record<
  ScreenPhase,
  { label: string; tone: 'off' | 'warn' | 'err' | 'ok' | 'info' }
> = {
  off: { label: 'OFF', tone: 'off' },
  no_signal: { label: 'НЕТ СИГН.', tone: 'warn' },
  post_error: { label: 'POST ERR', tone: 'err' },
  post_logo: { label: 'POST', tone: 'info' },
  bios: { label: 'BIOS', tone: 'info' },
  boot_menu: { label: 'BOOT', tone: 'info' },
  boot_error: { label: 'ОШИБКА', tone: 'err' },
  os_installer: { label: 'УСТАН.', tone: 'info' },
  os_desktop: { label: 'ОС OK', tone: 'ok' },
};

export default function App() {
  const [state, rawDispatch] = useReducer(rigReducer, DEFAULT_RIG_STATE);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>('schematic');
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [progress, setProgress] = useState<TrainingProgressMap>(() =>
    loadTrainingProgress(),
  );
  const [progressModalOpen, setProgressModalOpen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(() =>
    loadAudioEnabled(),
  );
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const lastPlayedCycleRef = useRef(state.bootCycleId);

  const dispatch = useCallback((action: RigAction) => {
    rawDispatch(action);
    if (action.type === 'SET_ZOOM_ZONE') {
      setMobilePanel('schematic');
    }
  }, []);

  // Play Web Audio POST beep strictly when a new bootCycleId completes power-on/restart
  useEffect(() => {
    if (state.bootCycleId === lastPlayedCycleRef.current) {
      return;
    }
    lastPlayedCycleRef.current = state.bootCycleId;
    if (state.powerState === 'on' && state.postResult.fansSpinning) {
      playPostBeepPattern(
        state.postResult.errorCode,
        state.postResult.ok,
        audioEnabledRef.current,
      );
    }
  }, [
    state.bootCycleId,
    state.powerState,
    state.postResult.fansSpinning,
    state.postResult.errorCode,
    state.postResult.ok,
  ]);

  const faultResolved =
    state.mode === 'training' &&
    state.screenPhase === 'os_desktop' &&
    isFaultResolved(state);

  // Record solved scenario in session-only progress tracker (resets on page reload)
  useEffect(() => {
    if (faultResolved && state.activeFaultId) {
      setProgress((prev) =>
        recordFaultSolved(
          prev,
          state.activeFaultId!,
          state.hintUsedForCurrentFault,
        ),
      );
    }
  }, [faultResolved, state.activeFaultId, state.hintUsedForCurrentFault]);

  const handleToggleAudio = useCallback(() => {
    setAudioEnabled((prev) => {
      const next = !prev;
      saveAudioEnabled(next);
      return next;
    });
  }, []);

  const handleResetProgress = useCallback(() => {
    setProgress(resetTrainingProgress());
  }, []);

  const counts = getProgressCounts(progress);
  const compatSummary = validateRigCompatibility(state);
  const isPowerSafetyNotice = state.lastNoticeRu === POWER_SAFETY_TEXT;
  const compatBannerMessage = !isPowerSafetyNotice
    ? (state.lastNoticeRu ?? compatSummary.errors[0]?.reasonRu ?? null)
    : null;

  const solvedFaultTitle =
    faultResolved && state.activeFaultId
      ? FAULT_CATALOG[state.activeFaultId].titleRu
      : null;

  const hideMysteryProgressHighlight =
    state.mode === 'training' &&
    state.isMysteryFault &&
    !faultResolved &&
    !state.hintUsedForCurrentFault;

  const monitorTabBadge = MOBILE_MONITOR_BADGE[state.screenPhase];

  const hasNoticeBanners = Boolean(
    faultResolved || isPowerSafetyNotice || compatBannerMessage,
  );

  const noticeBanners = hasNoticeBanners ? (
    <>
      {faultResolved && (
        <div
          className="banner banner-success"
          role="status"
          data-testid="repair-success-banner"
        >
          <div className="banner-content">
            <strong>Неисправность устранена!</strong>
            <span>
              {solvedFaultTitle
                ? `Сценарий «${solvedFaultTitle}» выполнен — ПК прошёл POST и загрузил ОС.`
                : 'ПК успешно прошёл POST и загрузил ОС.'}
            </span>
            <span
              className={`badge ${state.hintUsedForCurrentFault ? 'badge-warn' : 'badge-ok'}`}
            >
              {state.hintUsedForCurrentFault ? 'С подсказкой' : 'Самостоятельно'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-amber"
            onClick={() => dispatch({ type: 'START_FAULT_SCENARIO' })}
          >
            Следующая неисправность
          </button>
        </div>
      )}

      {isPowerSafetyNotice && (
        <div
          className="banner banner-power-safety"
          role="alert"
          data-testid="power-safety-banner"
        >
          <div className="banner-content">
            <strong>Техника безопасности:</strong>
            <span>{state.lastNoticeRu}</span>
          </div>
          <div className="banner-actions">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => dispatch({ type: 'POWER_OFF' })}
            >
              Выключить ПК
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              aria-label="Скрыть предупреждение"
              onClick={() => dispatch({ type: 'CLEAR_NOTICE' })}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {compatBannerMessage && (
        <div
          className="banner banner-error"
          role="alert"
          data-testid="compatibility-error-banner"
        >
          <div className="banner-content">
            <strong>Внимание / Совместимость:</strong>
            <span>{compatBannerMessage}</span>
          </div>
          {state.lastNoticeRu && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              aria-label="Закрыть уведомление"
              onClick={() => dispatch({ type: 'CLEAR_NOTICE' })}
            >
              ✕
            </button>
          )}
        </div>
      )}
    </>
  ) : null;

  return (
    <div className="app-shell">
      <TopBar
        state={state}
        dispatch={dispatch}
        solvedCount={counts.solved}
        totalFaults={counts.total}
        audioEnabled={audioEnabled}
        workbenchOpen={workbenchOpen}
        onToggleAudio={handleToggleAudio}
        onOpenProgress={() => setProgressModalOpen(true)}
        onToggleWorkbench={() => setWorkbenchOpen((prev) => !prev)}
      />

      {!workbenchOpen && noticeBanners && (
        <div className="banners-stack">{noticeBanners}</div>
      )}

      {/* Responsive mobile panel switcher (<= 960px) */}
      <nav className="mobile-panel-tabs" aria-label="Разделы стенда">
        <button
          type="button"
          data-testid="mobile-panel-schematic"
          className={`mobile-tab-btn ${mobilePanel === 'schematic' ? 'active' : ''}`}
          onClick={() => setMobilePanel('schematic')}
        >
          Корпус 3D
        </button>
        <button
          type="button"
          data-testid="mobile-panel-monitor"
          className={`mobile-tab-btn ${mobilePanel === 'monitor' ? 'active' : ''}`}
          onClick={() => setMobilePanel('monitor')}
        >
          <span>Монитор 3D</span>
          <span
            data-testid="mobile-monitor-badge"
            className={`mobile-tab-badge badge-tone-${monitorTabBadge.tone}`}
          >
            {monitorTabBadge.label}
          </span>
        </button>
      </nav>

      <main className={`workspace mobile-active-${mobilePanel}`}>
        <div className="workspace-col-left">
          <SystemUnit3D state={state} dispatch={dispatch} />
        </div>
        <div className="workspace-col-right">
          <Monitor3D state={state} dispatch={dispatch} />
        </div>
      </main>

      <WorkbenchDrawer
        open={workbenchOpen}
        onClose={() => setWorkbenchOpen(false)}
        state={state}
        dispatch={dispatch}
        noticeBanner={workbenchOpen ? noticeBanners : undefined}
      />

      <HintModal state={state} dispatch={dispatch} />
      <ProgressModal
        open={progressModalOpen}
        progress={progress}
        activeFaultId={hideMysteryProgressHighlight ? null : state.activeFaultId}
        onClose={() => setProgressModalOpen(false)}
        onReset={handleResetProgress}
        dispatch={dispatch}
      />
    </div>
  );
}
