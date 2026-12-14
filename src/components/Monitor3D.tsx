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
import type { RigAction } from '../engine';
import type { MonitorInput } from '../types/hardware';
import type { RigState } from '../types/rig';
import {
  MONITOR_CAMERA_FOV,
  MONITOR_VIDEO_INPUTS,
  computeMonitorCameraDistance,
  computeMonitorCameraTargetY,
  computeMonitorOverlayRect,
  isMonitorRearVisible,
  normalizeMonitorYaw,
  snapMonitorYaw,
} from '../utils/monitor3d';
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
  HDMI: { shortLabel: 'HDMI', specLabel: 'HDMI Digital' },
  DisplayPort: { shortLabel: 'DP', specLabel: 'DisplayPort' },
};

function getMonitorHoverLabel(hitId: string, powerOn: boolean): string | null {
  if (hitId === 'monitor-3d-port-HDMI') {
    return 'HDMI (цифровой) — нажмите для выбора входа';
  }
  if (hitId === 'monitor-3d-port-DisplayPort') {
    return 'DisplayPort (DP) — нажмите для выбора входа';
  }
  if (hitId === 'monitor-3d-ac-cord') {
    return powerOn
      ? 'Кабель питания 220V IEC C14 (подключён) — нажмите, чтобы отключить'
      : '220V IEC C14 (кабель отключён) — нажмите, чтобы вставить провод питания';
  }
  return null;
}

function isObjectVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

const NON_DRAG_INTERACTIVE_SELECTOR =
  'button, input, select, option, textarea, label, a, .monitor-3d-face-rear';

export function Monitor3D({ state, dispatch }: Monitor3DProps) {
  const [yawDeg, setYawDeg] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [webglReady, setWebglReady] = useState<boolean>(true);
  const [hoveredHitId, setHoveredHitId] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontFaceRef = useRef<HTMLDivElement | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const builtRef = useRef<BuiltMonitorScene | null>(null);
  const webglReadyRef = useRef<boolean>(true);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const yawRef = useRef<number>(0);
  yawRef.current = yawDeg;

  const raycasterRef = useRef<THREE.Raycaster>(new THREE.Raycaster());
  const ndcRef = useRef<THREE.Vector2>(new THREE.Vector2());
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverPosRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredHitIdRef = useRef<string | null>(null);
  hoveredHitIdRef.current = hoveredHitId;

  const animRafRef = useRef<number | null>(null);
  const animLastTsRef = useRef<number>(0);
  const hasInitializedDynamicRef = useRef<boolean>(false);
  const screenMirrorDirtyRef = useRef<boolean>(false);

  const stateRef = useRef(state);
  stateRef.current = state;

  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  // On-demand animation loop for smooth 3D rear cable & port transitions (0% idle CPU/GPU)
  const ensureAnimationLoop = useCallback(() => {
    if (animRafRef.current !== null) return;
    const built = builtRef.current;
    if (!built || !built.hasActiveAnimations()) return;

    animLastTsRef.current = performance.now();
    const tick = (now: number) => {
      animRafRef.current = null;
      const currentBuilt = builtRef.current;
      if (!currentBuilt) return;
      const dtSec = Math.min(
        0.05,
        Math.max(0.001, (now - animLastTsRef.current) / 1000),
      );
      animLastTsRef.current = now;
      const stillActive = currentBuilt.stepAnimations(dtSec);
      if (
        rendererRef.current &&
        sceneRef.current &&
        cameraRef.current &&
        webglReadyRef.current
      ) {
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
      if (stillActive) {
        animRafRef.current = window.requestAnimationFrame(tick);
      }
    };
    animRafRef.current = window.requestAnimationFrame(tick);
  }, []);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startYaw: number;
    moved: boolean;
    captured: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startYaw: 0,
    moved: false,
    captured: false,
  });

  const rearVisible = isMonitorRearVisible(yawDeg);
  const displayYaw = Math.abs(Math.round(normalizeMonitorYaw(yawDeg)));
  const { monitor } = state;

  // Synchronous camera zoom-in/out, overlay quad alignment & WebGL projection
  const syncProjectionNow = useCallback(
    (targetYaw: number, forceRender = false) => {
      const viewport = viewportRef.current;
      const camera = cameraRef.current;
      const built = builtRef.current;
      if (!viewport || !camera) return;

      const w = viewport.clientWidth;
      const h = viewport.clientHeight;
      if (w <= 0 || h <= 0) return;

      const aspect = w / h;
      const dist = computeMonitorCameraDistance(
        aspect,
        MONITOR_CAMERA_FOV,
        targetYaw,
      );
      const targetY = computeMonitorCameraTargetY(targetYaw);

      camera.fov = MONITOR_CAMERA_FOV;
      camera.aspect = aspect;
      camera.position.set(0, targetY, dist);
      camera.lookAt(0, targetY, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      if (built) {
        built.turntable.rotation.y = THREE.MathUtils.degToRad(targetYaw);
        built.turntable.updateMatrixWorld(true);
        // Flush deferred 3D screen mirror canvas right before front HTML overlay fades past 55°
        if (
          screenMirrorDirtyRef.current &&
          Math.abs(normalizeMonitorYaw(targetYaw)) >= 55
        ) {
          updateMonitorScreenTexture(built, stateRef.current);
          screenMirrorDirtyRef.current = false;
        }
      }

      // Position live interactive front overlay quad over the 3D screen + chin cavity
      const frontEl = frontFaceRef.current;
      if (frontEl) {
        const rect = computeMonitorOverlayRect({
          viewportWidth: w,
          viewportHeight: h,
          cameraDistance: dist,
          cameraTargetY: targetY,
          fovDeg: MONITOR_CAMERA_FOV,
          yawDeg: targetYaw,
        });
        frontEl.style.left = `${rect.left.toFixed(2)}px`;
        frontEl.style.top = `${rect.top.toFixed(2)}px`;
        frontEl.style.width = `${rect.width.toFixed(2)}px`;
        frontEl.style.height = `${rect.height.toFixed(2)}px`;
        frontEl.style.transformOrigin = rect.transformOrigin;
        frontEl.style.transform = rect.transform;
        frontEl.style.opacity = `${rect.opacity}`;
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
    },
    [],
  );

  // 1. Initialize PerspectiveCamera, pre-probe WebGL cleanly, Studio Lighting & ResizeObserver
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;

    const initW = Math.max(280, viewport.clientWidth);
    const initH = Math.max(240, viewport.clientHeight);
    const initDist = computeMonitorCameraDistance(
      initW / initH,
      MONITOR_CAMERA_FOV,
      yawRef.current,
    );
    const initTargetY = computeMonitorCameraTargetY(yawRef.current);

    const camera = new THREE.PerspectiveCamera(
      MONITOR_CAMERA_FOV,
      initW / initH,
      0.1,
      50,
    );
    camera.position.set(0, initTargetY, initDist);
    camera.lookAt(0, initTargetY, 0);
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
        renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 2), 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.14;
        const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
        if (maxAniso > 1) {
          built.root.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            const mats = Array.isArray(obj.material)
              ? obj.material
              : [obj.material];
            for (const mat of mats) {
              const textured = mat as THREE.MeshStandardMaterial;
              for (const tex of [
                textured.map,
                textured.emissiveMap,
                textured.roughnessMap,
                textured.bumpMap,
              ]) {
                if (tex && tex.anisotropy !== maxAniso) {
                  tex.anisotropy = maxAniso;
                  tex.needsUpdate = true;
                }
              }
            }
          });
        }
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

        // Bright, balanced studio workshop lighting so close-up metal ports & silkscreen read crisply
        const hemi = new THREE.HemisphereLight(0xfffef9, 0x8f887d, 1.55);
        scene.add(hemi);

        const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.65);
        keyLight.position.set(3.2, 4.2, 7.0);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xf0f6ff, 1.05);
        fillLight.position.set(-3.8, 1.6, 5.5);
        scene.add(fillLight);

        const portDetailLight = new THREE.DirectionalLight(0xffffff, 0.85);
        portDetailLight.position.set(0.2, -1.2, 6.2);
        scene.add(portDetailLight);

        const rimLight = new THREE.DirectionalLight(0xfffbf2, 0.9);
        rimLight.position.set(-2.0, 3.0, -5.8);
        scene.add(rimLight);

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
    canvas.addEventListener(
      'webglcontextrestored',
      handleContextRestored,
      false,
    );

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
      if (animRafRef.current !== null) {
        window.cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
      pendingHoverPosRef.current = null;
      hasInitializedDynamicRef.current = false;
      screenMirrorDirtyRef.current = false;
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

  // 2. Update screen mirror (deferred while front overlay is opaque), LEDs, AC cord & video cable
  useEffect(() => {
    const built = builtRef.current;
    if (!built) return;
    if (Math.abs(normalizeMonitorYaw(yawRef.current)) < 55) {
      screenMirrorDirtyRef.current = true;
    } else {
      updateMonitorScreenTexture(built, state);
      screenMirrorDirtyRef.current = false;
    }

    const shouldAnimate = hasInitializedDynamicRef.current;
    hasInitializedDynamicRef.current = true;
    built.updateDynamicState(state, shouldAnimate);

    if (
      rendererRef.current &&
      sceneRef.current &&
      cameraRef.current &&
      webglReadyRef.current
    ) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
    if (shouldAnimate && built.hasActiveAnimations()) {
      ensureAnimationLoop();
    }
  }, [
    state.powerState,
    state.screenPhase,
    state.monitor.powerOn,
    state.monitor.inputSource,
    state.cables.monitorCable,
    state.postResult,
    state.installedOsConfig,
    state.mode,
    state.activeFaultId,
    ensureAnimationLoop,
  ]);

  // 3. Synchronize hover emissive highlight on 3D rear ports & AC power cord
  useEffect(() => {
    const built = builtRef.current;
    if (!built) return;
    built.setHoveredHitId(rearVisible ? hoveredHitId : null, stateRef.current);
    if (
      rendererRef.current &&
      sceneRef.current &&
      cameraRef.current &&
      webglReadyRef.current
    ) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [hoveredHitId, rearVisible, state.monitor.powerOn, state.monitor.inputSource]);

  // 4. Synchronously project camera zoom & front overlay whenever yaw or rear visibility changes
  useLayoutEffect(() => {
    syncProjectionNow(yawDeg, true);
  }, [yawDeg, rearVisible, syncProjectionNow]);

  const pickInteractiveAt = (
    clientX: number,
    clientY: number,
  ): { hitId: string; action: RigAction } | null => {
    if (!webglReadyRef.current) return null;
    if (!isMonitorRearVisible(yawRef.current)) return null;
    const canvas = canvasRef.current;
    const camera = cameraRef.current;
    const built = builtRef.current;
    if (!canvas || !camera || !built || built.interactiveMeshes.length === 0) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    ndcRef.current.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycasterRef.current.setFromCamera(ndcRef.current, camera);
    const hits = raycasterRef.current.intersectObjects(
      built.interactiveMeshes,
      true,
    );

    for (const hit of hits) {
      if (!isObjectVisible(hit.object)) continue;
      const { hitId, action } = hit.object.userData as {
        hitId?: string;
        action?: RigAction;
      };
      if (!hitId || !action) continue;
      return { hitId, action };
    }
    return null;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest(NON_DRAG_INTERACTIVE_SELECTOR)) {
      return;
    }

    event.preventDefault();

    if (hoverRafRef.current !== null) {
      window.cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    pendingHoverPosRef.current = null;

    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startYaw: yawRef.current,
      moved: false,
      captured: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.active && drag.pointerId === event.pointerId) {
      const deltaX = event.clientX - drag.startX;
      if (!drag.moved && Math.abs(deltaX) > 6) {
        drag.moved = true;
        setIsDragging(true);
        window.getSelection?.()?.removeAllRanges();
        if (!drag.captured) {
          try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
            drag.captured = true;
          } catch {
            // Ignore synthetic pointer capture failures in headless tests
          }
        }
      }
      if (drag.moved) {
        const nextYaw = normalizeMonitorYaw(drag.startYaw + deltaX * 0.85);
        yawRef.current = nextYaw;
        setYawDeg(nextYaw);
      }
      return;
    }

    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest(NON_DRAG_INTERACTIVE_SELECTOR)) {
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
      pendingHoverPosRef.current = null;
      if (hoveredHitIdRef.current !== null) {
        hoveredHitIdRef.current = null;
        setHoveredHitId(null);
      }
      return;
    }

    if (!isMonitorRearVisible(yawRef.current)) {
      if (hoveredHitIdRef.current !== null) {
        hoveredHitIdRef.current = null;
        setHoveredHitId(null);
      }
      return;
    }

    pendingHoverPosRef.current = { x: event.clientX, y: event.clientY };
    if (hoverRafRef.current === null) {
      hoverRafRef.current = window.requestAnimationFrame(() => {
        hoverRafRef.current = null;
        const pos = pendingHoverPosRef.current;
        pendingHoverPosRef.current = null;
        if (!pos || dragRef.current.active) return;
        const picked = pickInteractiveAt(pos.x, pos.y);
        const nextHit = picked ? picked.hitId : null;
        if (hoveredHitIdRef.current !== nextHit) {
          hoveredHitIdRef.current = nextHit;
          setHoveredHitId(nextHit);
        }
      });
    }
  };

  const handlePointerLeave = () => {
    if (hoverRafRef.current !== null) {
      window.cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    pendingHoverPosRef.current = null;
    if (!dragRef.current.active && hoveredHitIdRef.current !== null) {
      hoveredHitIdRef.current = null;
      setHoveredHitId(null);
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) {
      return;
    }
    const wasClick = !drag.moved;
    const wasCaptured = drag.captured;
    drag.active = false;
    drag.pointerId = null;
    drag.moved = false;
    drag.captured = false;
    setIsDragging(false);

    if (wasCaptured) {
      try {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      } catch {
        // Ignore synthetic pointer capture release failures
      }
    }

    if (wasClick) {
      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl?.closest('.monitor-3d-viewport') &&
        !targetEl.closest('.monitor-screen')
      ) {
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

  const hoverLabel =
    rearVisible && hoveredHitId
      ? getMonitorHoverLabel(hoveredHitId, monitor.powerOn)
      : null;

  return (
    <section
      className="panel monitor-panel monitor-3d-stage"
      data-testid="monitor-3d-stage"
      aria-label="Интерактивный 3D-монитор"
    >
      <div className="monitor-3d-toolbar">
        <h2 className="panel-title">Монитор 24&quot;</h2>
        <span className="monitor-3d-rotate-cue" aria-hidden="true">
          Вращайте курсором ↔
        </span>
      </div>

      <div
        className="monitor-3d-drag-surface"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={handlePointerLeave}
      >
        <div
          ref={viewportRef}
          className={`monitor-3d-viewport ${rearVisible ? 'is-rear' : 'is-front'} ${isDragging ? 'is-dragging' : ''} ${hoveredHitId ? 'cursor-pointer' : ''}`}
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
              <ellipse
                cx="320"
                cy="410"
                rx="140"
                ry="12"
                fill="rgba(24,27,32,0.16)"
              />
              {/* Weighted stand base & brushed aluminum neck */}
              <rect
                x="230"
                y="392"
                width="180"
                height="14"
                rx="4"
                fill="#9ca3af"
                stroke="#6b7280"
                strokeWidth="1.5"
              />
              <rect
                x="304"
                y="294"
                width="32"
                height="100"
                fill="#b4bcc6"
                stroke="#6b7280"
                strokeWidth="1.5"
              />
              <rect
                x="292"
                y="256"
                width="56"
                height="44"
                rx="4"
                fill="#232830"
                stroke="#3f4752"
                strokeWidth="1.5"
              />
              {/* Sculpted monitor outer shell */}
              <rect
                x="92"
                y="26"
                width="456"
                height="270"
                rx="8"
                fill="#2a3039"
                stroke="#4b5563"
                strokeWidth="3"
              />
              {rearVisible && (
                <g>
                  <rect
                    x="130"
                    y="48"
                    width="380"
                    height="228"
                    rx="5"
                    fill="#323a46"
                    stroke="#64748b"
                    strokeWidth="2"
                  />
                  <rect
                    x="284"
                    y="120"
                    width="72"
                    height="72"
                    rx="4"
                    fill="#3b434f"
                    stroke="#94a3b8"
                    strokeWidth="1.5"
                  />
                  <rect
                    x="184"
                    y="98"
                    width="64"
                    height="146"
                    rx="3"
                    fill="#bcc4ce"
                    stroke="#475569"
                    strokeWidth="1.5"
                  />
                  <text
                    x="136"
                    y="156"
                    fill="#ffffff"
                    fontSize="14"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    HDMI
                  </text>
                  <text
                    x="136"
                    y="200"
                    fill="#ffffff"
                    fontSize="14"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    DP
                  </text>
                  <rect
                    x="392"
                    y="124"
                    width="64"
                    height="94"
                    rx="4"
                    fill="#1e242d"
                    stroke="#94a3b8"
                    strokeWidth="1.5"
                  />
                  <rect
                    x="408"
                    y="152"
                    width="32"
                    height="24"
                    rx="3"
                    fill="#0f1318"
                    stroke="#64748b"
                    strokeWidth="1.5"
                  />
                  {!monitor.powerOn && (
                    <>
                      <rect x="414" y="159" width="4" height="10" fill="#eab308" />
                      <rect x="422" y="156" width="4" height="10" fill="#eab308" />
                      <rect x="430" y="159" width="4" height="10" fill="#eab308" />
                    </>
                  )}
                  <text
                    x="464"
                    y="164"
                    fill="#fef3c7"
                    fontSize="12"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    220V
                  </text>
                  <text
                    x="464"
                    y="182"
                    fill="#cbd5e1"
                    fontSize="11"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    IEC C14
                  </text>
                </g>
              )}
            </svg>
          )}

          {/* Non-WebGL fallback button for 220V IEC C14 monitor power cord */}
          {!webglReady && rearVisible && (
            <button
              type="button"
              data-testid="monitor-3d-ac-cord"
              className={`monitor-fallback-ac-btn ${monitor.powerOn ? 'is-plugged' : 'is-unplugged'}`}
              onClick={() => dispatch({ type: 'TOGGLE_MONITOR_POWER' })}
            >
              {monitor.powerOn
                ? '220V IEC C14 · кабель вставлен'
                : '220V IEC C14 · вставить кабель'}
            </button>
          )}

          {/* Logical orientation & drag state host + Projected Interactive Front Overlay */}
          <div
            className="monitor-3d-body"
            data-testid="monitor-3d-body"
            data-yaw={displayYaw}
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

          {/* Non-occluding hover status HUD in upper-left corner when pointing at a 3D rear port */}
          {hoverLabel && (
            <div
              className="monitor-3d-hover-hud"
              data-testid="monitor-3d-hover-hud"
              aria-live="polite"
            >
              {hoverLabel}
            </div>
          )}

          {!webglReady && (
            <div className="scene3d-fallback-note">
              Упрощённый режим отображения 3D (WebGL недоступен)
            </div>
          )}
        </div>

        {/* Minimal monitor video input selector below 3D rear view */}
        <div
          className={`monitor-3d-face-rear ${rearVisible ? 'is-active' : 'is-inactive'}`}
          data-testid="monitor-rear-panel"
          aria-hidden={!rearVisible ? 'true' : undefined}
        >
          <span className="monitor-rear-label">Видеовход монитора</span>
          <div
            className="monitor-rear-inputs-row"
            role="group"
            aria-label="Выбор видеовхода монитора"
          >
            {MONITOR_VIDEO_INPUTS.map((port) => {
              const isActiveInput = monitor.inputSource === port;

              return (
                <button
                  key={port}
                  type="button"
                  data-testid={`monitor-rear-input-${port}`}
                  aria-pressed={isActiveInput}
                  className={`monitor-rear-port-btn ${isActiveInput ? 'is-selected' : ''}`}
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
                  {isActiveInput && (
                    <span className="monitor-port-tag monitor-port-tag-active">
                      {PORT_META[port].shortLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <p className="monitor-3d-drag-hint">
          {rearVisible
            ? 'Потяните монитор курсором в сторону · Нажимайте прямо на 3D-разъёмы'
            : 'Зажмите и потяните монитор курсором влево или вправо, чтобы развернуть к портам'}
        </p>
      </div>
    </section>
  );
}
