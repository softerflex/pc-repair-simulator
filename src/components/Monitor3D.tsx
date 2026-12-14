import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import * as THREE from 'three';
import { getGpuById, getMotherboardById } from '../data';
import type { RigAction } from '../engine';
import type { MonitorInput } from '../types/hardware';
import type { RigState } from '../types/rig';
import {
  MONITOR_CAMERA_FOV,
  MONITOR_CAMERA_TARGET_Y,
  MONITOR_MAX_YAW,
  MONITOR_MIN_YAW,
  MONITOR_VIDEO_INPUTS,
  clampMonitorYaw,
  computeMonitorCameraDistance,
  computeMonitorOverlayRect,
  isMonitorRearVisible,
  resolveMonitorCableSelection,
  snapMonitorYaw,
} from '../utils/monitor3d';
import { deoverlapHotspots } from '../utils/scene3dLayout';
import { MonitorScreen } from './MonitorScreen';
import {
  buildMonitorScene,
  updateMonitorScreenTexture,
  type BuiltMonitorScene,
} from './monitorBuilder';

export interface Monitor3DProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

const PORT_META: Record<
  MonitorInput,
  { shortLabel: string; specLabel: string }
> = {
  VGA: { shortLabel: 'VGA', specLabel: 'D-Sub 15-pin' },
  HDMI: { shortLabel: 'HDMI', specLabel: 'HDMI Digital' },
  DisplayPort: { shortLabel: 'DP', specLabel: 'DisplayPort' },
};

export function Monitor3D({ state, dispatch }: Monitor3DProps) {
  const [yawDeg, setYawDeg] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [webglReady, setWebglReady] = useState<boolean>(true);
  const [hoveredHitId, setHoveredHitId] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontFaceRef = useRef<HTMLDivElement | null>(null);
  const rearPinRefs = useRef<Map<string, HTMLElement>>(new Map());

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const builtRef = useRef<BuiltMonitorScene | null>(null);
  const webglReadyRef = useRef<boolean>(true);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const yawRef = useRef<number>(0);
  yawRef.current = yawDeg;

  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startYaw: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startYaw: 0,
    moved: false,
  });

  const rearVisible = isMonitorRearVisible(yawDeg);
  const roundedYaw = Math.round(yawDeg);

  const mb = getMotherboardById(state.motherboardId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const { monitor, cables } = state;
  const cableTarget = cables.monitorCable.target;
  const cablePort = cables.monitorCable.port;

  // Synchronous camera, overlay quad, rear pin de-overlap & WebGL render projection
  const syncProjectionNow = useCallback((targetYaw: number, forceRender = false) => {
    const viewport = viewportRef.current;
    const camera = cameraRef.current;
    const built = builtRef.current;
    if (!viewport || !camera) return;

    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    if (w <= 0 || h <= 0) return;

    const rear = isMonitorRearVisible(targetYaw);
    const aspect = w / h;
    const dist = computeMonitorCameraDistance(aspect, MONITOR_CAMERA_FOV, rear);

    camera.fov = MONITOR_CAMERA_FOV;
    camera.aspect = aspect;
    camera.position.set(0, MONITOR_CAMERA_TARGET_Y, dist);
    camera.lookAt(0, MONITOR_CAMERA_TARGET_Y, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    if (built) {
      built.turntable.rotation.y = THREE.MathUtils.degToRad(targetYaw);
      built.turntable.updateMatrixWorld(true);
    }

    // Position live interactive front overlay quad over the 3D screen + chin cavity
    const frontEl = frontFaceRef.current;
    if (frontEl) {
      const rect = computeMonitorOverlayRect({
        viewportWidth: w,
        viewportHeight: h,
        cameraDistance: dist,
        cameraTargetY: MONITOR_CAMERA_TARGET_Y,
        fovDeg: MONITOR_CAMERA_FOV,
        yawDeg: targetYaw,
      });
      frontEl.style.left = `${rect.left.toFixed(2)}px`;
      frontEl.style.top = `${rect.top.toFixed(2)}px`;
      frontEl.style.width = `${rect.width.toFixed(2)}px`;
      frontEl.style.height = `${rect.height.toFixed(2)}px`;
      frontEl.style.transformOrigin = 'center center';
      frontEl.style.transform = rect.transform;
      frontEl.style.opacity = `${rect.opacity}`;
    }

    // Project and de-overlap rear 3D pins + passive IEC C14 tag when rear face is visible
    if (rear && built) {
      const tmp = new THREE.Vector3();
      const inputs = built.rearAnchors.map((anchor) => {
        tmp.copy(anchor.localPos).applyMatrix4(built.turntable.matrixWorld);
        tmp.project(camera);
        const px = (tmp.x * 0.5 + 0.5) * w;
        const py = (-tmp.y * 0.5 + 0.5) * h;
        const el = rearPinRefs.current.get(anchor.id);
        const measuredW = el ? el.offsetWidth : anchor.interactive ? 124 : 112;
        const measuredH = el ? el.offsetHeight : anchor.interactive ? 38 : 30;
        return {
          id: anchor.id,
          x: px,
          y: py,
          width: Math.max(84, measuredW),
          height: Math.max(28, measuredH),
        };
      });

      const resolved = deoverlapHotspots(
        inputs,
        w,
        h,
        { top: 10, right: 10, bottom: 10, left: 10 },
        8,
        48,
      );

      for (const pos of resolved) {
        const el = rearPinRefs.current.get(pos.id);
        if (el) {
          el.style.left = `${pos.x}px`;
          el.style.top = `${pos.y}px`;
          el.style.opacity = '1';
        }
      }
    }

    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    if (renderer && scene && webglReadyRef.current) {
      if (lastSizeRef.current.w !== w || lastSizeRef.current.h !== h) {
        renderer.setSize(w, h, false);
        lastSizeRef.current = { w, h };
      }
      if (forceRender) {
        renderer.render(scene, camera);
      }
    }
  }, []);

  // 1. Initialize PerspectiveCamera (always, pure CPU math), pre-probe WebGL cleanly, Scene & Lights, ResizeObserver
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;

    const initW = Math.max(280, viewport.clientWidth);
    const initH = Math.max(240, viewport.clientHeight);
    const initDist = computeMonitorCameraDistance(
      initW / initH,
      MONITOR_CAMERA_FOV,
      isMonitorRearVisible(yawRef.current),
    );

    const camera = new THREE.PerspectiveCamera(
      MONITOR_CAMERA_FOV,
      initW / initH,
      0.1,
      50,
    );
    camera.position.set(0, MONITOR_CAMERA_TARGET_Y, initDist);
    camera.lookAt(0, MONITOR_CAMERA_TARGET_Y, 0);
    cameraRef.current = camera;

    const built = buildMonitorScene(state);
    builtRef.current = built;

    // WebGL Pre-Probe before instantiating THREE.WebGLRenderer so disabled WebGL logs ZERO console errors
    const contextAttrs: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    };
    let probedGl: RenderingContext | null = null;
    try {
      probedGl =
        canvas.getContext('webgl2', contextAttrs) ??
        canvas.getContext('webgl', contextAttrs);
    } catch {
      probedGl = null;
    }

    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;

    if (probedGl) {
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          context: probedGl as WebGLRenderingContext,
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        if (viewport.clientWidth > 0 && viewport.clientHeight > 0) {
          renderer.setSize(viewport.clientWidth, viewport.clientHeight, false);
          lastSizeRef.current = {
            w: viewport.clientWidth,
            h: viewport.clientHeight,
          };
        }
        rendererRef.current = renderer;

        scene = new THREE.Scene();
        sceneRef.current = scene;

        // Matching calm daylight workshop lighting from CaseScene3D
        const hemi = new THREE.HemisphereLight(0xfffdf8, 0x7b756b, 1.38);
        scene.add(hemi);

        const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.5);
        keyLight.position.set(4.2, 5.2, 7.2);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xeef4ff, 0.72);
        fillLight.position.set(-4.0, 2.2, 4.8);
        scene.add(fillLight);

        const rearLight = new THREE.DirectionalLight(0xfffbf2, 1.35);
        rearLight.position.set(-2.4, 3.2, -6.2);
        scene.add(rearLight);

        scene.add(built.root);
        webglReadyRef.current = true;
        setWebglReady(true);
      } catch {
        renderer = null;
        scene = null;
        rendererRef.current = null;
        sceneRef.current = null;
        webglReadyRef.current = false;
        setWebglReady(false);
      }
    } else {
      webglReadyRef.current = false;
      setWebglReady(false);
    }

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      webglReadyRef.current = false;
      setWebglReady(false);
    };

    const handleContextRestored = () => {
      if (rendererRef.current) {
        webglReadyRef.current = true;
        setWebglReady(true);
        syncProjectionNow(yawRef.current, true);
      }
    };

    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    // Sync initial frame before paint
    syncProjectionNow(yawRef.current, true);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          syncProjectionNow(yawRef.current, true);
        }
      }
    });
    resizeObserver.observe(viewport);

    return () => {
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
        false,
      );
      if (scene && builtRef.current) {
        scene.remove(builtRef.current.root);
      }
      builtRef.current?.dispose();
      builtRef.current = null;
      renderer?.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      lastSizeRef.current = { w: 0, h: 0 };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Update reusable screen CanvasTexture, LEDs, rocker switch & video cable in-place without rebuilding geometry
  useEffect(() => {
    const built = builtRef.current;
    if (!built) return;
    updateMonitorScreenTexture(built, state);
    built.updateDynamicState(state);
    if (rendererRef.current && sceneRef.current && cameraRef.current && webglReadyRef.current) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [
    state.screenPhase,
    state.monitor.powerOn,
    state.monitor.inputSource,
    state.cables.monitorCable,
    state.postResult,
    state.installedOsConfig,
    state.mode,
    state.activeFaultId,
  ]);

  // 3. Synchronously project overlay quad & rear pins whenever yaw or rear visibility changes (zero first-frame lag)
  useLayoutEffect(() => {
    syncProjectionNow(yawDeg, true);
  }, [yawDeg, rearVisible, syncProjectionNow]);

  const handleTargetChange = (nextTarget: 'none' | 'mobo' | 'gpu') => {
    const resolved = resolveMonitorCableSelection(
      nextTarget,
      cables.monitorCable.port,
      monitor.inputSource,
      mb,
      gpu,
    );
    dispatch({
      type: 'SET_MONITOR_CABLE',
      target: resolved.target,
      port: resolved.port,
    });
  };

  const handlePortChange = (nextPort: MonitorInput) => {
    const target =
      cableTarget === 'none' ? (gpu ? 'gpu' : 'mobo') : cableTarget;
    dispatch({
      type: 'SET_MONITOR_CABLE',
      target,
      port: nextPort,
    });
  };

  const pickInteractiveAt = (
    clientX: number,
    clientY: number,
  ): { hitId: string; action: RigAction } | null => {
    if (!webglReadyRef.current) return null;
    const canvas = canvasRef.current;
    const camera = cameraRef.current;
    const built = builtRef.current;
    if (!canvas || !camera || !built || built.interactiveMeshes.length === 0) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(built.interactiveMeshes, true);
    const isRear = isMonitorRearVisible(yawRef.current);

    for (const hit of hits) {
      const { hitId, action } = hit.object.userData as {
        hitId?: string;
        action?: RigAction;
      };
      if (!hitId || !action) continue;
      if (isRear && hitId === 'monitor-bezel-power') continue;
      if (!isRear && hitId !== 'monitor-bezel-power') continue;
      return { hitId, action };
    }
    return null;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    const targetEl = event.target as HTMLElement | null;
    if (
      targetEl?.closest(
        'button, input, select, label, a, .monitor-screen, .monitor-3d-face-rear',
      )
    ) {
      return;
    }

    event.preventDefault();

    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startYaw: yawRef.current,
      moved: false,
    };
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures in headless tests
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.active && drag.pointerId === event.pointerId) {
      const deltaX = event.clientX - drag.startX;
      if (Math.abs(deltaX) > 4) {
        drag.moved = true;
      }
      const nextYaw = clampMonitorYaw(drag.startYaw + deltaX * 0.75);
      yawRef.current = nextYaw;
      setYawDeg(nextYaw);
      return;
    }

    const targetEl = event.target as HTMLElement | null;
    if (
      targetEl?.closest(
        'button, input, select, label, a, .monitor-screen, .monitor-3d-face-rear',
      )
    ) {
      if (hoveredHitId !== null) setHoveredHitId(null);
      return;
    }

    const picked = pickInteractiveAt(event.clientX, event.clientY);
    if (picked) {
      if (hoveredHitId !== picked.hitId) setHoveredHitId(picked.hitId);
    } else if (hoveredHitId !== null) {
      setHoveredHitId(null);
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) {
      return;
    }
    const wasClick = !drag.moved;
    drag.active = false;
    drag.pointerId = null;
    drag.moved = false;
    setIsDragging(false);

    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture release failures
    }

    if (wasClick) {
      const targetEl = event.target as HTMLElement | null;
      if (targetEl?.closest('.monitor-3d-viewport')) {
        const picked = pickInteractiveAt(event.clientX, event.clientY);
        if (picked) {
          dispatchRef.current(picked.action);
        }
      }
    } else {
      const snapped = snapMonitorYaw(yawRef.current);
      yawRef.current = snapped;
      setYawDeg(snapped);
    }
  };

  const handleToggleFace = () => {
    const nextYaw = rearVisible ? 0 : 180;
    yawRef.current = nextYaw;
    setYawDeg(nextYaw);
  };

  const handleSliderChange = (nextVal: number) => {
    const clamped = clampMonitorYaw(nextVal);
    yawRef.current = clamped;
    setYawDeg(clamped);
  };

  const rearAnchors = builtRef.current?.rearAnchors ?? [];

  return (
    <section
      className="panel monitor-panel monitor-3d-stage"
      data-testid="monitor-3d-stage"
      aria-label="Интерактивный 3D-монитор"
    >
      <div className="monitor-3d-toolbar">
        <div className="monitor-3d-toolbar-info">
          <h2 className="panel-title">Монитор 24&quot;</h2>
          <span className="monitor-yaw-badge" data-testid="monitor-yaw-badge">
            {roundedYaw}° · {rearVisible ? 'Задняя панель' : 'Экран'}
          </span>
        </div>

        <div className="monitor-3d-toolbar-controls">
          <label className="monitor-rotate-slider-wrap">
            <span className="monitor-rotate-slider-label">Угол</span>
            <input
              type="range"
              min={MONITOR_MIN_YAW}
              max={MONITOR_MAX_YAW}
              step={1}
              value={roundedYaw}
              data-testid="monitor-rotate-slider"
              className="monitor-rotate-slider"
              aria-label="Угол поворота монитора в 3D"
              onChange={(e) => handleSliderChange(Number(e.target.value))}
            />
          </label>

          <button
            type="button"
            data-testid="monitor-rotate-toggle-btn"
            className="btn btn-xs btn-secondary monitor-rotate-toggle-btn"
            onClick={handleToggleFace}
          >
            {rearVisible ? 'Вернуть к экрану ↺' : 'Повернуть к портам ↻'}
          </button>
        </div>
      </div>

      <div
        className="monitor-3d-drag-surface"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div
          ref={viewportRef}
          className={`monitor-3d-viewport ${rearVisible ? 'is-rear' : 'is-front'} ${hoveredHitId ? 'cursor-pointer' : ''}`}
          data-webgl={webglReady ? 'true' : 'false'}
        >
          <canvas
            ref={canvasRef}
            className="monitor-3d-canvas"
            data-testid="monitor-3d-canvas"
          />

          {!webglReady && (
            <svg
              className="monitor-fallback-backdrop"
              viewBox="0 0 640 460"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
            >
              {/* Workbench surface */}
              <rect x="0" y="388" width="640" height="72" fill="#ded7c8" />
              <ellipse cx="320" cy="410" rx="140" ry="12" fill="rgba(24,27,32,0.16)" />
              {/* Weighted stand base & brushed aluminum neck */}
              <rect x="230" y="392" width="180" height="14" rx="4" fill="#9ca3af" stroke="#6b7280" strokeWidth="1.5" />
              <rect x="304" y="294" width="32" height="100" fill="#b4bcc6" stroke="#6b7280" strokeWidth="1.5" />
              <rect x="292" y="256" width="56" height="44" rx="4" fill="#232830" stroke="#3f4752" strokeWidth="1.5" />
              {/* Sculpted monitor outer shell */}
              <rect x="92" y="26" width="456" height="270" rx="8" fill="#1e2228" stroke="#3f4752" strokeWidth="3" />
              {rearVisible && (
                <g>
                  <rect x="164" y="54" width="312" height="214" rx="5" fill="#252a32" stroke="#475569" strokeWidth="2" />
                  <rect x="284" y="122" width="72" height="72" rx="4" fill="#2f3540" stroke="#64748b" strokeWidth="1.5" />
                  <rect x="184" y="114" width="42" height="104" rx="3" fill="#14181f" stroke="#4b5563" strokeWidth="1.2" />
                  <rect x="414" y="114" width="42" height="104" rx="3" fill="#14181f" stroke="#4b5563" strokeWidth="1.2" />
                </g>
              )}
            </svg>
          )}

          {/* Logical orientation & drag state host + Projected Interactive Front Overlay */}
          <div
            className="monitor-3d-body"
            data-testid="monitor-3d-body"
            data-yaw={roundedYaw}
            data-face={rearVisible ? 'rear' : 'front'}
            data-dragging={isDragging ? 'true' : 'false'}
          >
            <div
              ref={frontFaceRef}
              className={`monitor-3d-face monitor-3d-face-front ${rearVisible ? 'is-inactive' : 'is-active'}`}
              data-testid="monitor-front-face"
              aria-hidden={rearVisible ? 'true' : undefined}
            >
              <MonitorScreen state={state} dispatch={dispatch} />
            </div>
          </div>

          {/* Rear projected 3D pins + passive IEC C14 port tag (ONLY mounted when rearVisible === true) */}
          {rearVisible && (
            <div className="scene3d-pins-layer">
              {rearAnchors.map((anchor) => {
                if (!anchor.interactive) {
                  return (
                    <span
                      key={anchor.id}
                      ref={(el) => {
                        if (el) rearPinRefs.current.set(anchor.id, el);
                        else rearPinRefs.current.delete(anchor.id);
                      }}
                      data-testid={anchor.testId}
                      className="scene3d-port-tag"
                      style={{ left: '78%', top: '34%' }}
                    >
                      <strong>{anchor.label}</strong>
                      {anchor.sublabel && <small>{anchor.sublabel}</small>}
                    </span>
                  );
                }

                const isSelectedInput =
                  anchor.kind === 'video' && monitor.inputSource === anchor.id;
                const isPlugged =
                  anchor.kind === 'video' &&
                  cableTarget !== 'none' &&
                  cablePort === anchor.id;
                const isHovered =
                  hoveredHitId === `monitor-3d-port-${anchor.id}` ||
                  (anchor.kind === 'power_switch' &&
                    hoveredHitId === 'monitor-3d-rocker-switch');

                return (
                  <button
                    key={anchor.id}
                    ref={(el) => {
                      if (el) rearPinRefs.current.set(anchor.id, el);
                      else rearPinRefs.current.delete(anchor.id);
                    }}
                    type="button"
                    data-testid={anchor.testId}
                    aria-label={anchor.ariaLabel}
                    aria-pressed={
                      anchor.kind === 'power_switch'
                        ? monitor.powerOn
                        : isSelectedInput
                    }
                    className={`scene3d-pin scene3d-pin-port ${isSelectedInput ? 'is-selected' : ''} ${isPlugged ? 'is-plugged' : ''} ${isHovered ? 'is-hovered' : ''}`}
                    style={{ left: '50%', top: '50%' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (anchor.kind === 'power_switch') {
                        dispatch({ type: 'TOGGLE_MONITOR_POWER' });
                      } else {
                        dispatch({
                          type: 'SET_MONITOR_INPUT',
                          inputSource: anchor.id as MonitorInput,
                        });
                      }
                    }}
                  >
                    <span className="scene3d-pin-dot" aria-hidden="true" />
                    <span className="scene3d-pin-text">
                      <strong>{anchor.label}</strong>
                      {anchor.sublabel && <small>{anchor.sublabel}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!webglReady && (
            <div className="scene3d-fallback-note">
              Упрощённый режим отображения 3D (WebGL недоступен)
            </div>
          )}
        </div>

        {/* Accessible compact rear I/O & cable routing strip (<= 185px tall when rearVisible) */}
        <div
          className={`monitor-3d-face-rear ${rearVisible ? 'is-active' : 'is-inactive'}`}
          data-testid="monitor-rear-panel"
          aria-hidden={!rearVisible ? 'true' : undefined}
        >
          <div className="monitor-rear-header">
            <span className="monitor-rear-heading">
              Задняя панель · VESA 100×100
            </span>
            <span className="monitor-input-pill">
              OSD вход: {monitor.inputSource} ·{' '}
              {monitor.powerOn ? 'ВКЛ' : 'ВЫКЛ'}
            </span>
          </div>

          <div className="monitor-rear-compact-grid">
            <div className="monitor-rear-inputs-row">
              {MONITOR_VIDEO_INPUTS.map((port) => {
                const isActiveInput = monitor.inputSource === port;
                const isPluggedHere =
                  cableTarget !== 'none' && cablePort === port;

                return (
                  <button
                    key={port}
                    type="button"
                    data-testid={`monitor-rear-input-${port}`}
                    aria-pressed={isActiveInput}
                    className={`monitor-rear-port-btn ${isActiveInput ? 'is-selected' : ''} ${isPluggedHere ? 'is-plugged' : ''}`}
                    onClick={() =>
                      dispatch({
                        type: 'SET_MONITOR_INPUT',
                        inputSource: port,
                      })
                    }
                  >
                    <span className="monitor-rear-port-info">
                      <strong>{port}</strong>
                      <small>{PORT_META[port].specLabel}</small>
                    </span>
                    {(isActiveInput || isPluggedHere) && (
                      <span className="monitor-rear-port-badges">
                        {isActiveInput && (
                          <span className="monitor-port-tag monitor-port-tag-active">
                            {PORT_META[port].shortLabel}
                          </span>
                        )}
                        {isPluggedHere && (
                          <span className="monitor-port-tag monitor-port-tag-plugged">
                            {cableTarget === 'gpu' ? 'GPU' : 'Плата'}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                data-testid="monitor-rear-power-btn"
                aria-pressed={monitor.powerOn}
                className={`monitor-rear-power-btn ${monitor.powerOn ? 'is-on' : 'is-off'}`}
                onClick={() => dispatch({ type: 'TOGGLE_MONITOR_POWER' })}
              >
                <span className="monitor-rocker-switch" aria-hidden="true">
                  <span
                    className={`monitor-rocker-half ${monitor.powerOn ? 'active-on' : ''}`}
                  >
                    I
                  </span>
                  <span
                    className={`monitor-rocker-half ${!monitor.powerOn ? 'active-off' : ''}`}
                  >
                    O
                  </span>
                </span>
                <span className="monitor-power-btn-text">
                  <strong>
                    Питание: {monitor.powerOn ? 'ВКЛ (I)' : 'ВЫКЛ (O)'}
                  </strong>
                  <small>220V IEC C14</small>
                </span>
              </button>
            </div>

            <div className="monitor-rear-cable-strip">
              <label className="monitor-rear-select-field">
                <span>Видеовыход на ПК:</span>
                <select
                  data-testid="monitor-rear-cable-target"
                  className="select-control select-xs"
                  value={cableTarget}
                  onChange={(e) =>
                    handleTargetChange(
                      e.target.value as 'none' | 'mobo' | 'gpu',
                    )
                  }
                >
                  <option value="none">Не подключён</option>
                  <option value="mobo">
                    Плата (
                    {mb && mb.onboardVideoOutputs.length > 0
                      ? mb.onboardVideoOutputs.join('/')
                      : 'нет'}
                    )
                  </option>
                  <option value="gpu" disabled={!gpu}>
                    Видеокарта ({gpu ? gpu.videoOutputs.join('/') : 'нет'})
                  </option>
                </select>
              </label>

              <label className="monitor-rear-select-field">
                <span>Разъём кабеля:</span>
                <select
                  data-testid="monitor-rear-cable-port"
                  className="select-control select-xs"
                  value={cablePort ?? monitor.inputSource}
                  disabled={cableTarget === 'none'}
                  onChange={(e) =>
                    handlePortChange(e.target.value as MonitorInput)
                  }
                >
                  {MONITOR_VIDEO_INPUTS.map((port) => (
                    <option key={port} value={port}>
                      {port}
                    </option>
                  ))}
                </select>
              </label>

              <p className="monitor-rear-cable-summary">
                {cableTarget === 'none'
                  ? 'Видеокабель отключён от системного блока.'
                  : `Кабель: ${cableTarget === 'gpu' ? 'видеокарта' : 'мат. плата'} (${cablePort ?? monitor.inputSource}) → монитор (${cablePort ?? monitor.inputSource}).`}
                {(mb?.onboardVideoOutputs.includes('DVI-D') ||
                  gpu?.videoOutputs.includes('DVI-D')) &&
                  ' · DVI-D не поддерживается.'}
              </p>
            </div>
          </div>
        </div>

        <p className="monitor-3d-drag-hint">
          {rearVisible
            ? 'Потяните область монитора в сторону или нажмите «Вернуть к экрану»'
            : 'Потяните область монитора в сторону или нажмите «Повернуть к портам»'}
        </p>
      </div>
    </section>
  );
}
