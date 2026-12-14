import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import * as THREE from 'three';
import type { RigAction } from '../../engine';
import type { ZoomZoneId } from '../../types/hardware';
import type { RigState } from '../../types/rig';
import {
  getCaseOverviewSummary,
  type InspectableCaseZoneId,
} from '../../utils/case3d';
import {
  CASE_CAMERA_PRESETS,
  DEFAULT_DEOVERLAP_MAX_ITERATIONS,
  clampCameraPan,
  clampOrbitAngles,
  computeCameraDistanceForZoom,
  computeZoomPanOnWheel,
  computeZoomStep,
  deoverlapHotspots,
} from '../../utils/scene3dLayout';
import {
  buildPcCaseScene,
  type BuiltPcScene,
  type SceneHotspotAnchor,
} from './pcCaseBuilder';

interface CaseScene3DProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
  hoveredZone: InspectableCaseZoneId | null;
  onHoverZone: (zone: InspectableCaseZoneId | null) => void;
}

function getHardwareTopologyKey(state: RigState): string {
  const ramKey = state.ramSticks
    .map((r) => `${r.slotIndex}:${r.ramId}`)
    .sort()
    .join(',');
  const driveKey = state.drives
    .map((d) => `${d.instanceId}:${d.storageId}:${d.slotLabel}`)
    .join(',');
  return [
    state.motherboardId ?? '',
    state.cpuId ?? '',
    state.coolerId ?? '',
    state.gpuId ?? '',
    state.psuId ?? '',
    ramKey,
    driveKey,
  ].join('|');
}

function collectInstalledComponentKeys(state: RigState): Set<string> {
  const keys = new Set<string>();
  if (state.cpuId) keys.add('cpu');
  if (state.coolerId) keys.add('cooler');
  if (state.gpuId) keys.add('gpu');
  if (state.psuId) keys.add('psu');
  for (const stick of state.ramSticks) {
    keys.add(`ram:${stick.slotIndex}`);
  }
  for (const drive of state.drives) {
    keys.add(`drive:${drive.instanceId}`);
  }
  return keys;
}

export function CaseScene3D({
  state,
  dispatch,
  hoveredZone,
  onHoverZone,
}: CaseScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pinElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const leaderLineRefs = useRef<Map<string, SVGLineElement>>(new Map());
  const leaderDotRefs = useRef<Map<string, SVGCircleElement>>(new Map());
  const ledElementRef = useRef<HTMLElement | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const builtRef = useRef<BuiltPcScene | null>(null);
  const webglReadyRef = useRef(true);
  const lastProjKeyRef = useRef('');
  const hotspotsVersionRef = useRef(0);

  // Reusable zero-allocation Three.js math/raycasting scratch objects & dirty-frame flags
  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcRef = useRef(new THREE.Vector2());
  const projTmpVecRef = useRef(new THREE.Vector3());
  const dirtyRef = useRef(true);
  const pinDirtyRef = useRef(true);
  const camSettlingRef = useRef(true);
  const lastCamZoneRef = useRef<ZoomZoneId>(state.activeZoomZone);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<{ x: number; y: number } | null>(null);
  const builtTopologyKeyRef = useRef<string | null>(null);
  const lastAppliedZoneRef = useRef<ZoomZoneId>(state.activeZoomZone);
  const prevInstallSnapshotRef = useRef<{
    mode: string;
    faultId: string | null;
    motherboardId: string | null;
    keys: Set<string>;
  } | null>(null);

  const [webglReady, setWebglReady] = useState(true);
  webglReadyRef.current = webglReady;
  const [hoveredHitId, setHoveredHitId] = useState<string | null>(null);
  const hoveredHitIdRef = useRef<string | null>(null);
  hoveredHitIdRef.current = hoveredHitId;
  const [hoveredTooltip, setHoveredTooltip] = useState<string | null>(null);
  const hoveredTooltipRef = useRef<string | null>(null);
  hoveredTooltipRef.current = hoveredTooltip;
  const hoveredZoneRef = useRef<InspectableCaseZoneId | null>(hoveredZone);
  hoveredZoneRef.current = hoveredZone;
  const [zoomDisplay, setZoomDisplay] = useState(1);
  const [hotspotsState, setHotspotsState] = useState<{
    zone: ZoomZoneId;
    items: SceneHotspotAnchor[];
  }>({ zone: state.activeZoomZone, items: [] });
  const hotspots =
    hotspotsState.zone === state.activeZoomZone ? hotspotsState.items : [];
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;

  const topologyKey = getHardwareTopologyKey(state);

  const summary = useMemo(() => getCaseOverviewSummary(state), [state]);
  const summaryRef = useRef(summary);
  summaryRef.current = summary;

  const zoneRef = useRef(state.activeZoomZone);
  zoneRef.current = state.activeZoomZone;

  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  const onHoverZoneRef = useRef(onHoverZone);
  onHoverZoneRef.current = onHoverZone;

  const camStateRef = useRef({
    pos: new THREE.Vector3(...CASE_CAMERA_PRESETS.overview.position),
    target: new THREE.Vector3(...CASE_CAMERA_PRESETS.overview.target),
    fov: CASE_CAMERA_PRESETS.overview.fov,
    orbitYaw: 0,
    orbitPitch: 0,
    zoom: 1,
    panH: 0,
    panV: 0,
    snapNext: true,
  });

  const dragRef = useRef({
    active: false,
    mode: 'orbit' as 'orbit' | 'pan',
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    startYaw: 0,
    startPitch: 0,
    startPanH: 0,
    startPanV: 0,
    moved: false,
  });

  const computeDesiredCameraPose = (
    zone: ZoomZoneId,
    cs: {
      orbitYaw: number;
      orbitPitch: number;
      zoom: number;
      panH: number;
      panV: number;
    },
  ) => {
    const preset = CASE_CAMERA_PRESETS[zone];
    const baseTarget = new THREE.Vector3(...preset.target);
    const baseOffset = new THREE.Vector3(...preset.position).sub(baseTarget);
    const spherical = new THREE.Spherical().setFromVector3(baseOffset);
    spherical.theta += cs.orbitYaw;
    spherical.phi = Math.max(
      0.35,
      Math.min(Math.PI - 0.35, spherical.phi - cs.orbitPitch),
    );
    spherical.radius = computeCameraDistanceForZoom(
      baseOffset.length(),
      cs.zoom,
      zone,
    );

    const offsetVec = new THREE.Vector3().setFromSpherical(spherical);
    const viewForward = offsetVec.clone().negate().normalize();
    const camRight = new THREE.Vector3()
      .crossVectors(viewForward, new THREE.Vector3(0, 1, 0))
      .normalize();
    const camUp = new THREE.Vector3()
      .crossVectors(camRight, viewForward)
      .normalize();

    const desiredTarget = baseTarget
      .clone()
      .addScaledVector(camRight, cs.panH)
      .addScaledVector(camUp, cs.panV);
    const desiredPos = desiredTarget.clone().add(offsetVec);
    return {
      desiredPos,
      desiredTarget,
      fov: preset.fov,
      baseDistance: baseOffset.length(),
    };
  };

  // Helper: project all current hotspot anchors + 5VSB LED to 2D canvas pixel coordinates
  // Batches all DOM reads before DOM writes to avoid layout thrashing.
  const projectPinsNow = (
    camera: THREE.PerspectiveCamera,
    built: BuiltPcScene | null,
    width: number,
    height: number,
    force = false,
  ) => {
    if (!built || width <= 0 || height <= 0) return;

    camera.updateMatrixWorld();

    const projKey = [
      hotspotsVersionRef.current,
      width,
      height,
      Math.round(camera.position.x * 1000),
      Math.round(camera.position.y * 1000),
      Math.round(camera.position.z * 1000),
      Math.round(camera.quaternion.x * 1000),
      Math.round(camera.quaternion.y * 1000),
      Math.round(camera.quaternion.z * 1000),
      Math.round(camera.quaternion.w * 1000),
      Math.round(camera.fov * 100),
    ].join(':');

    if (!force && projKey === lastProjKeyRef.current) {
      return;
    }
    lastProjKeyRef.current = projKey;

    const tmp = projTmpVecRef.current;

    // Phase 1: batch all DOM dimension reads before any style writes (pins + passive port tags together)
    const hideOffscreenPinsForMacroZoom =
      zoneRef.current === 'psu_io' && camStateRef.current.zoom > 1.25;
    const hiddenPinIds = new Set<string>();

    const pinInputs: Array<{
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];

    for (const spot of built.hotspots) {
      if (hideOffscreenPinsForMacroZoom && spot.anchorWorldPos) {
        tmp.copy(spot.anchorWorldPos).project(camera);
        const ax = (tmp.x * 0.5 + 0.5) * width;
        const ay = (-tmp.y * 0.5 + 0.5) * height;
        if (tmp.z > 1 || ax < 0 || ax > width || ay < 0 || ay > height) {
          hiddenPinIds.add(spot.id);
          continue;
        }
      }
      tmp.copy(spot.worldPos).project(camera);
      const px = (tmp.x * 0.5 + 0.5) * width;
      const py = (-tmp.y * 0.5 + 0.5) * height;
      const el = pinElementsRef.current.get(spot.id);
      const measuredW = el ? el.offsetWidth : spot.kind === 'overview-node' ? 148 : 116;
      const measuredH = el ? el.offsetHeight : spot.kind === 'overview-node' ? 42 : 34;
      pinInputs.push({
        id: spot.id,
        x: px,
        y: py,
        width: Math.max(84, measuredW),
        height: Math.max(34, measuredH),
      });
    }

    const pad =
      zoneRef.current === 'overview'
        ? { top: 44, right: 10, bottom: 10, left: 10 }
        : { top: 58, right: 10, bottom: 12, left: 10 };

    const resolved = deoverlapHotspots(
      pinInputs,
      width,
      height,
      pad,
      8,
      DEFAULT_DEOVERLAP_MAX_ITERATIONS,
    );

    const resolvedById = new Map(resolved.map((p) => [p.id, p]));

    // Phase 2: batch all DOM style & SVG leader writes
    for (const hiddenId of hiddenPinIds) {
      const hiddenEl = pinElementsRef.current.get(hiddenId);
      if (hiddenEl) {
        hiddenEl.style.opacity = '0';
        hiddenEl.style.pointerEvents = 'none';
      }
    }
    for (const pos of resolved) {
      const el = pinElementsRef.current.get(pos.id);
      if (el) {
        el.style.left = `${pos.x}px`;
        el.style.top = `${pos.y}px`;
        el.style.opacity = '1';
        el.style.pointerEvents = '';
      }
    }

    // Update thin crisp SVG leader lines from margin labels straight to physical 3D ports
    const updateLeader = (
      leaderKey: string,
      resolvedPos: { x: number; y: number } | undefined,
      anchorWorldPos?: THREE.Vector3,
    ) => {
      const line = leaderLineRefs.current.get(leaderKey);
      const dot = leaderDotRefs.current.get(leaderKey);
      if (!line || !dot) return;
      if (!resolvedPos || !anchorWorldPos) {
        line.setAttribute('opacity', '0');
        dot.setAttribute('opacity', '0');
        return;
      }
      tmp.copy(anchorWorldPos).project(camera);
      const ax = (tmp.x * 0.5 + 0.5) * width;
      const ay = (-tmp.y * 0.5 + 0.5) * height;
      const anchorOffscreen =
        tmp.z > 1 || ax < 2 || ax > width - 2 || ay < 2 || ay > height - 2;
      if (anchorOffscreen && camStateRef.current.zoom > 1.12) {
        line.setAttribute('opacity', '0');
        dot.setAttribute('opacity', '0');
        return;
      }
      const clampedAx = Math.max(4, Math.min(width - 4, ax));
      const clampedAy = Math.max(4, Math.min(height - 4, ay));
      line.setAttribute('x1', `${resolvedPos.x.toFixed(1)}`);
      line.setAttribute('y1', `${resolvedPos.y.toFixed(1)}`);
      line.setAttribute('x2', `${clampedAx.toFixed(1)}`);
      line.setAttribute('y2', `${clampedAy.toFixed(1)}`);
      line.setAttribute('opacity', '1');
      dot.setAttribute('cx', `${clampedAx.toFixed(1)}`);
      dot.setAttribute('cy', `${clampedAy.toFixed(1)}`);
      dot.setAttribute('opacity', '1');
    };

    for (const spot of built.hotspots) {
      if (spot.anchorWorldPos) {
        updateLeader(
          spot.id,
          hiddenPinIds.has(spot.id) ? undefined : resolvedById.get(spot.id),
          spot.anchorWorldPos,
        );
      }
    }

    if (ledElementRef.current) {
      tmp.copy(built.standbyLedWorldPos).project(camera);
      const lx = Math.max(28, Math.min(width - 28, (tmp.x * 0.5 + 0.5) * width));
      const ly = Math.max(18, Math.min(height - 18, (-tmp.y * 0.5 + 0.5) * height));
      ledElementRef.current.style.left = `${Math.round(lx)}px`;
      ledElementRef.current.style.top = `${Math.round(ly)}px`;
      ledElementRef.current.style.opacity = '1';
    }
  };

  // 1. Initialize PerspectiveCamera (always, even without WebGL!), optional WebGLRenderer, Context-Loss Handlers, ResizeObserver & RAF Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const initialW = Math.max(300, container.clientWidth);
    const initialH = Math.max(260, container.clientHeight);

    // Always instantiate the PerspectiveCamera first (pure CPU math) so non-WebGL fallback pins project & de-overlap cleanly!
    const camera = new THREE.PerspectiveCamera(
      CASE_CAMERA_PRESETS.overview.fov,
      initialW / initialH,
      0.1,
      50,
    );
    camera.position.copy(camStateRef.current.pos);
    camera.lookAt(camStateRef.current.target);
    cameraRef.current = camera;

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
        renderer.toneMappingExposure = 1.08;
        renderer.setSize(initialW, initialH, false);
        rendererRef.current = renderer;

        scene = new THREE.Scene();
        sceneRef.current = scene;

        // Balanced, bright workshop lighting (front + side + upward gold-finger fill + dedicated rear fill)
        const hemi = new THREE.HemisphereLight(0xfffef9, 0x8a847a, 1.5);
        scene.add(hemi);

        const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.62);
        keyLight.position.set(4.2, 5.2, 7.2);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xeef4ff, 0.92);
        fillLight.position.set(-4.0, 2.2, 4.8);
        scene.add(fillLight);

        // Warm lower-front fill illuminates unseated RAM/GPU gold contacts and recessed SATA drive bays
        const underFill = new THREE.DirectionalLight(0xfff6e5, 0.72);
        underFill.position.set(1.6, -2.8, 4.2);
        scene.add(underFill);

        // Dedicated crisp lighting for the -X Rear Panel (Rear I/O, GPU bracket, PSU IEC & switch)
        const rearLight = new THREE.DirectionalLight(0xfffbf2, 1.75);
        rearLight.position.set(-7.6, 2.6, 2.4);
        scene.add(rearLight);

        const rearFill = new THREE.DirectionalLight(0xe6eefc, 0.9);
        rearFill.position.set(-5.8, -1.6, -3.2);
        scene.add(rearFill);

        // Attach any scene built before renderer init
        if (builtRef.current) {
          scene.add(builtRef.current.root);
        }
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
        lastProjKeyRef.current = '';
        dirtyRef.current = true;
        pinDirtyRef.current = true;
      }
    };

    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(280, Math.round(entry.contentRect.width));
        const h = Math.max(240, Math.round(entry.contentRect.height));
        if (renderer) {
          renderer.setSize(w, h, false);
        }
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        dirtyRef.current = true;
        pinDirtyRef.current = true;
        projectPinsNow(camera, builtRef.current, w, h, true);
      }
    });
    resizeObserver.observe(container);

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const zone = zoneRef.current;
      const cs = camStateRef.current;
      const prevZoom = cs.zoom;
      const nextZoom = computeZoomStep(prevZoom, event.deltaY, zone);
      if (Math.abs(nextZoom - prevZoom) < 0.001) return;

      const rect = container.getBoundingClientRect();
      const ndcX =
        rect.width > 0
          ? ((event.clientX - rect.left) / rect.width) * 2 - 1
          : 0;
      const ndcY =
        rect.height > 0
          ? -(((event.clientY - rect.top) / rect.height) * 2 - 1)
          : 0;

      const preset = CASE_CAMERA_PRESETS[zone];
      const baseDistance = new THREE.Vector3(...preset.position)
        .sub(new THREE.Vector3(...preset.target))
        .length();
      const aspect =
        rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1.3;

      const nextPan = computeZoomPanOnWheel({
        panH: cs.panH,
        panV: cs.panV,
        prevZoom,
        nextZoom,
        ndcX,
        ndcY,
        baseDistance,
        fovDeg: preset.fov,
        aspect,
        zone,
      });

      cs.zoom = nextZoom;
      cs.panH = nextPan.panH;
      cs.panV = nextPan.panV;
      camSettlingRef.current = true;
      dirtyRef.current = true;
      pinDirtyRef.current = true;
      setZoomDisplay(Math.round(nextZoom * 100) / 100);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });

    let rafId = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      const dt = Math.min(0.05, rawDt);
      const camDt = Math.min(0.14, rawDt);
      lastTime = now;

      const cs = camStateRef.current;
      const curZone = zoneRef.current;
      if (curZone !== lastCamZoneRef.current) {
        lastCamZoneRef.current = curZone;
        camSettlingRef.current = true;
        dirtyRef.current = true;
        pinDirtyRef.current = true;
      }

      let camMoving = false;
      if (camSettlingRef.current || cs.snapNext) {
        const { desiredPos, desiredTarget, fov } = computeDesiredCameraPose(
          curZone,
          cs,
        );

        const posDiffSq = cs.pos.distanceToSquared(desiredPos);
        const targetDiffSq = cs.target.distanceToSquared(desiredTarget);
        const fovDiff = Math.abs(cs.fov - fov);
        camMoving =
          cs.snapNext ||
          posDiffSq > 0.00008 ||
          targetDiffSq > 0.00008 ||
          fovDiff > 0.02;

        if (camMoving) {
          const damp = cs.snapNext ? 1 : 1 - Math.exp(-20 * camDt);
          cs.snapNext = false;

          cs.pos.lerp(desiredPos, damp);
          cs.target.lerp(desiredTarget, damp);
          cs.fov += (fov - cs.fov) * damp;

          if (cs.pos.distanceToSquared(desiredPos) < 0.00008) {
            cs.pos.copy(desiredPos);
          }
          if (cs.target.distanceToSquared(desiredTarget) < 0.00008) {
            cs.target.copy(desiredTarget);
          }
          if (Math.abs(cs.fov - fov) <= 0.02) {
            cs.fov = fov;
          }

          camera.position.copy(cs.pos);
          if (Math.abs(camera.fov - cs.fov) > 0.005) {
            camera.fov = cs.fov;
            camera.updateProjectionMatrix();
          }
          camera.lookAt(cs.target);

          const stillMoving =
            cs.pos.distanceToSquared(desiredPos) > 0.00008 ||
            cs.target.distanceToSquared(desiredTarget) > 0.00008 ||
            Math.abs(cs.fov - fov) > 0.02;
          camSettlingRef.current = stillMoving;
        } else {
          camSettlingRef.current = false;
        }
      }

      const built = builtRef.current;
      const hadActiveAnimations = built ? built.getActiveAnimationCount() > 0 : false;
      const animStillActive =
        built && hadActiveAnimations ? built.stepAnimations(dt) : false;
      const animRendered = hadActiveAnimations || animStillActive;

      const fansActive =
        Boolean(built) &&
        (summaryRef.current.cpuFanSpinning || summaryRef.current.gpuFansSpinning);

      if (built && fansActive) {
        if (summaryRef.current.cpuFanSpinning) {
          if (built.cpuFanRotors.length > 0) {
            for (const entry of built.cpuFanRotors) {
              if (entry.axis === 'x') {
                entry.rotor.rotation.x -= dt * 11.5;
              } else if (entry.axis === 'y') {
                entry.rotor.rotation.y -= dt * 11.5;
              } else {
                entry.rotor.rotation.z -= dt * 11.5;
              }
            }
          } else if (built.cpuFanRotor) {
            built.cpuFanRotor.rotation.z -= dt * 11.5;
          }
        }
        if (summaryRef.current.gpuFansSpinning) {
          for (const rotor of built.gpuFanRotors) {
            rotor.rotation.y -= dt * 13.0;
          }
        }
      }

      const needsRender =
        camMoving || animRendered || fansActive || dirtyRef.current;
      if (needsRender && renderer && scene && webglReadyRef.current) {
        renderer.render(scene, camera);
        dirtyRef.current = false;
      }

      if (camMoving || animRendered || pinDirtyRef.current) {
        pinDirtyRef.current = false;
        const cw = container.clientWidth;
        const ch = container.clientHeight;
        projectPinsNow(camera, built, cw, ch);
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
      resizeObserver.disconnect();
      container.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
        false,
      );
      if (builtRef.current) {
        if (scene) {
          scene.remove(builtRef.current.root);
        }
        builtRef.current.dispose();
        builtRef.current = null;
      }
      builtTopologyKeyRef.current = null;
      renderer?.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  // 2. Reset orbit, zoom, and pan synchronously before paint when zooming zones, switching faults, modes, or motherboards
  useLayoutEffect(() => {
    camStateRef.current.orbitYaw = 0;
    camStateRef.current.orbitPitch = 0;
    camStateRef.current.zoom = 1;
    camStateRef.current.panH = 0;
    camStateRef.current.panV = 0;
    setZoomDisplay(1);
    setHoveredHitId(null);
    setHoveredTooltip(null);
    lastProjKeyRef.current = '';
    camSettlingRef.current = true;
    dirtyRef.current = true;
    pinDirtyRef.current = true;
  }, [
    state.activeZoomZone,
    state.activeFaultId,
    state.mode,
    state.motherboardId,
  ]);

  // Helper: schedule one-shot pin projection + hover tooltip sync right after topology build or in-place state update
  const schedulePostUpdateProjection = (
    activeZone: ZoomZoneId,
    built: BuiltPcScene,
  ): (() => void) => {
    const camera = cameraRef.current;
    const container = containerRef.current;
    if (!camera || !container) return () => {};

    const { desiredPos, desiredTarget, fov } = computeDesiredCameraPose(
      activeZone,
      camStateRef.current,
    );
    const tempCam = camera.clone();
    tempCam.fov = fov;
    tempCam.position.copy(desiredPos);
    tempCam.lookAt(desiredTarget);
    tempCam.updateProjectionMatrix();

    const projRafId = window.requestAnimationFrame(() => {
      projectPinsNow(
        tempCam,
        built,
        container.clientWidth,
        container.clientHeight,
        true,
      );
      if (zoneRef.current === 'overview') {
        setHoveredTooltip(null);
        return;
      }
      if (lastPointerRef.current) {
        const refreshed = pickInteractiveAt(
          lastPointerRef.current.x,
          lastPointerRef.current.y,
        );
        if (refreshed) {
          setHoveredHitId(refreshed.hitId);
          setHoveredTooltip(refreshed.tooltipRu ?? null);
          return;
        }
      }
      if (hoveredHitIdRef.current) {
        const matchedPin = built.hotspots.find(
          (h) => h.testId === hoveredHitIdRef.current,
        );
        if (matchedPin?.tooltipRu) {
          setHoveredTooltip(matchedPin.tooltipRu);
        }
      }
    });

    return () => {
      window.cancelAnimationFrame(projRafId);
    };
  };

  // 3A. Rebuild 3D hardware geometry ONLY when installed hardware topology actually changes!
  useEffect(() => {
    const currentState = stateRef.current;
    const scene = sceneRef.current;

    const currentKeys = collectInstalledComponentKeys(currentState);
    const prevSnap = prevInstallSnapshotRef.current;
    const justAddedKeys = new Set<string>();
    if (
      prevSnap &&
      prevSnap.mode === currentState.mode &&
      prevSnap.faultId === currentState.activeFaultId &&
      prevSnap.motherboardId === currentState.motherboardId
    ) {
      for (const k of currentKeys) {
        if (!prevSnap.keys.has(k)) {
          justAddedKeys.add(k);
        }
      }
    }
    prevInstallSnapshotRef.current = {
      mode: currentState.mode,
      faultId: currentState.activeFaultId,
      motherboardId: currentState.motherboardId,
      keys: currentKeys,
    };

    const nextBuilt = buildPcCaseScene(
      currentState,
      justAddedKeys.size > 0 ? { justAddedKeys } : undefined,
    );

    const maxAnisotropy = Math.min(
      16,
      rendererRef.current?.capabilities.getMaxAnisotropy() ?? 16,
    );
    nextBuilt.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && 'map' in m && m.map instanceof THREE.Texture) {
            m.map.anisotropy = maxAnisotropy;
          }
        }
      }
    });

    if (scene) {
      if (builtRef.current) {
        scene.remove(builtRef.current.root);
        builtRef.current.dispose();
      }
      scene.add(nextBuilt.root);
    } else if (builtRef.current) {
      builtRef.current.dispose();
    }

    builtRef.current = nextBuilt;
    builtTopologyKeyRef.current = topologyKey;
    lastAppliedZoneRef.current = currentState.activeZoomZone;
    hotspotsVersionRef.current += 1;
    lastProjKeyRef.current = '';
    dirtyRef.current = true;
    pinDirtyRef.current = true;
    setHotspotsState({
      zone: currentState.activeZoomZone,
      items: nextBuilt.hotspots,
    });

    return schedulePostUpdateProjection(currentState.activeZoomZone, nextBuilt);
  }, [topologyKey]);

  // 3B. Zero-rebuild synchronous in-place state sync for zone transitions, cables, latches, paste, cooler, CMOS & LEDs!
  useLayoutEffect(() => {
    const built = builtRef.current;
    if (!built || builtTopologyKeyRef.current !== topologyKey) {
      return;
    }

    const prevZone = lastAppliedZoneRef.current;
    const nextZone = state.activeZoomZone;
    lastAppliedZoneRef.current = nextZone;

    // Smoothly animate mechanical insertion/removal while actively inspecting a close-up; snap cleanly on zone entry/overview!
    const shouldAnimate = prevZone === nextZone && nextZone !== 'overview';
    const result = built.applyRigState(state, shouldAnimate);

    hotspotsVersionRef.current += 1;
    lastProjKeyRef.current = '';
    dirtyRef.current = true;
    pinDirtyRef.current = true;
    setHotspotsState({ zone: nextZone, items: result.hotspots });

    return schedulePostUpdateProjection(nextZone, built);
  }, [
    topologyKey,
    state.activeZoomZone,
    state.cpuSeated,
    state.thermalPasteApplied,
    state.coolerMounted,
    state.cmosBatteryInstalled,
    state.gpuSeated,
    state.ramSticks,
    state.drives,
    state.cables,
    state.monitor.inputSource,
    state.powerState,
    state.postResult.hasStandbyPower,
    state.postResult.fansSpinning,
  ]);

  // 4. Immediately project pin positions after DOM renders new hotspot refs (zero first-frame overlap)
  useLayoutEffect(() => {
    const camera = cameraRef.current;
    const container = containerRef.current;
    const built = builtRef.current;
    if (!camera || !container || !built) return;
    const { desiredPos, desiredTarget, fov } = computeDesiredCameraPose(
      state.activeZoomZone,
      camStateRef.current,
    );
    const tempCam = camera.clone();
    tempCam.fov = fov;
    tempCam.position.copy(desiredPos);
    tempCam.lookAt(desiredTarget);
    tempCam.updateProjectionMatrix();
    projectPinsNow(
      tempCam,
      built,
      container.clientWidth,
      container.clientHeight,
      true,
    );
  }, [hotspots, state.activeZoomZone]);

  // Raycast helper for direct 3D mesh clicks and hover
  const pickInteractiveAt = (
    clientX: number,
    clientY: number,
  ): {
    hitId: string;
    action: RigAction;
    zoneHover?: InspectableCaseZoneId;
    tooltipRu?: string;
  } | null => {
    if (!webglReadyRef.current) return null;
    const canvas = canvasRef.current;
    const camera = cameraRef.current;
    const built = builtRef.current;
    if (!canvas || !camera || !built || built.interactiveMeshes.length === 0) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const ndc = ndcRef.current;
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = raycasterRef.current;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(built.interactiveMeshes, true);
    for (const hit of hits) {
      const { hitId, action, zoneHover, tooltipRu } = hit.object.userData as {
        hitId?: string;
        action?: RigAction;
        zoneHover?: InspectableCaseZoneId;
        tooltipRu?: string;
      };
      if (hitId && action) {
        return { hitId, action, zoneHover, tooltipRu };
      }
    }
    return null;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;

    const shouldPan = camStateRef.current.zoom > 1.05 && !event.shiftKey;
    dragRef.current = {
      active: true,
      mode: shouldPan ? 'pan' : 'orbit',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startYaw: camStateRef.current.orbitYaw,
      startPitch: camStateRef.current.orbitPitch,
      startPanH: camStateRef.current.panH,
      startPanV: camStateRef.current.panV,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic capture failures in headless tests
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    lastPointerRef.current = { x: event.clientX, y: event.clientY };

    const drag = dragRef.current;
    if (drag.active && drag.pointerId === event.pointerId) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        if (drag.mode === 'pan') {
          const zone = zoneRef.current;
          const preset = CASE_CAMERA_PRESETS[zone];
          const baseDist = new THREE.Vector3(...preset.position)
            .sub(new THREE.Vector3(...preset.target))
            .length();
          const curDist = computeCameraDistanceForZoom(
            baseDist,
            camStateRef.current.zoom,
            zone,
          );
          const rect = containerRef.current?.getBoundingClientRect();
          const viewH = Math.max(200, rect?.height ?? 500);
          const worldHeight =
            2 * curDist * Math.tan(((preset.fov * Math.PI) / 180) / 2);
          const unitsPerPx = worldHeight / viewH;
          const clampedPan = clampCameraPan(
            drag.startPanH - dx * unitsPerPx,
            drag.startPanV + dy * unitsPerPx,
            camStateRef.current.zoom,
            zone,
          );
          camStateRef.current.panH = clampedPan.panH;
          camStateRef.current.panV = clampedPan.panV;
          camSettlingRef.current = true;
          dirtyRef.current = true;
          pinDirtyRef.current = true;
        } else {
          const clamped = clampOrbitAngles(
            drag.startYaw - dx * 0.0055,
            drag.startPitch + dy * 0.0045,
            zoneRef.current,
          );
          camStateRef.current.orbitYaw = clamped.yaw;
          camStateRef.current.orbitPitch = clamped.pitch;
          camSettlingRef.current = true;
          dirtyRef.current = true;
          pinDirtyRef.current = true;
        }
      }
      return;
    }

    // rAF-throttled idle hover raycasting over 3D hardware (zero per-mousemove allocation)
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;

    pendingHoverRef.current = { x: event.clientX, y: event.clientY };
    if (hoverRafRef.current === null) {
      hoverRafRef.current = window.requestAnimationFrame(() => {
        hoverRafRef.current = null;
        const coords = pendingHoverRef.current;
        if (!coords) return;
        const picked = pickInteractiveAt(coords.x, coords.y);
        if (picked) {
          if (hoveredHitIdRef.current !== picked.hitId) {
            setHoveredHitId(picked.hitId);
          }
          const nextTip =
            zoneRef.current === 'overview' ? null : (picked.tooltipRu ?? null);
          if (hoveredTooltipRef.current !== nextTip) {
            setHoveredTooltip(nextTip);
          }
          if (picked.zoneHover && hoveredZoneRef.current !== picked.zoneHover) {
            onHoverZoneRef.current(picked.zoneHover);
          }
        } else {
          if (hoveredHitIdRef.current !== null) setHoveredHitId(null);
          if (hoveredTooltipRef.current !== null) setHoveredTooltip(null);
          if (hoveredZoneRef.current !== null) onHoverZoneRef.current(null);
        }
      });
    }
  };

  const handlePointerLeave = () => {
    lastPointerRef.current = null;
    pendingHoverRef.current = null;
    if (hoverRafRef.current !== null) {
      window.cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    if (hoveredHitIdRef.current !== null) setHoveredHitId(null);
    if (hoveredTooltipRef.current !== null) setHoveredTooltip(null);
    if (hoveredZoneRef.current !== null) onHoverZoneRef.current(null);
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;

    const wasClick = !drag.moved;
    drag.active = false;
    drag.pointerId = null;
    drag.moved = false;

    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }

    if (wasClick) {
      const picked = pickInteractiveAt(event.clientX, event.clientY);
      if (picked) {
        dispatchRef.current(picked.action);
      }
    }
  };

  const isOverview = state.activeZoomZone === 'overview';

  return (
    <div
      ref={containerRef}
      className={`scene3d-viewport ${isOverview ? 'scene3d-overview' : 'scene3d-closeup'} ${hoveredHitId ? 'cursor-pointer' : ''}`}
      data-testid={isOverview ? 'case-3d-stage' : `closeup-zone-${state.activeZoomZone}`}
      data-webgl={webglReady ? 'true' : 'false'}
      data-camera-zone={state.activeZoomZone}
      data-camera-zoom={zoomDisplay.toFixed(2)}
      role="region"
      aria-label={
        isOverview
          ? 'Интерактивный 3D-макет системного блока'
          : 'Крупный 3D-план узла системного блока'
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onPointerLeave={handlePointerLeave}
    >
      <canvas
        ref={canvasRef}
        className="scene3d-canvas"
        data-testid="pc-case-3d-canvas"
      />

      {!webglReady && (
        <svg
          className="scene3d-fallback-backdrop"
          viewBox="0 0 640 440"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
        >
          <rect
            x="92"
            y="24"
            width="456"
            height="392"
            rx="10"
            fill="#232830"
            stroke="#3f4752"
            strokeWidth="3"
          />
          {state.activeZoomZone === 'psu_io' ? (
            <>
              <rect x="210" y="48" width="108" height="122" rx="4" fill="#323842" stroke="#64748b" strokeWidth="1.5" />
              <rect x="210" y="196" width="220" height="58" rx="4" fill="#2c323b" stroke="#64748b" strokeWidth="1.5" />
              <rect x="210" y="294" width="220" height="96" rx="4" fill="#171a20" stroke="#64748b" strokeWidth="1.5" />
            </>
          ) : (
            <>
              <rect x="116" y="48" width="266" height="252" rx="5" fill="#1e4332" stroke="#2f5f48" strokeWidth="2" />
              <rect x="404" y="48" width="120" height="252" rx="4" fill="#1a1e24" stroke="#3b424c" strokeWidth="1.5" />
              <rect x="116" y="316" width="408" height="80" rx="4" fill="#181c22" stroke="#3b424c" strokeWidth="1.5" />
            </>
          )}
        </svg>
      )}

      {/* Minimal architectural HUD metadata in upper corner (top-right in close-up so top-left stays free for ← Обзор 3D!) */}
      <div className={`scene3d-hud-top ${isOverview ? '' : 'is-closeup'}`}>
        {isOverview ? (
          <>
            <span className="scene3d-hud-chip" aria-hidden="true">
              3D-корпус · нажмите на компонент или вращайте мышью
            </span>
            {zoomDisplay > 1.04 && (
              <span
                className="scene3d-zoom-chip is-zoomed"
                data-testid="scene3d-zoom-readout"
                aria-hidden="true"
              >
                {zoomDisplay.toFixed(1)}× · колёсико: зум
              </span>
            )}
          </>
        ) : (
          <span
            className={`scene3d-zoom-chip ${zoomDisplay > 1.04 ? 'is-zoomed' : ''}`}
            data-testid="scene3d-zoom-readout"
            aria-hidden="true"
          >
            {zoomDisplay.toFixed(1)}× · колёсико: зум
          </span>
        )}
      </div>

      {/* Crisp thin SVG leader lines connecting interactive margin pins straight to physical 3D ports */}
      {!isOverview && (
        <svg className="scene3d-leaders-layer" aria-hidden="true">
          {hotspots
            .filter((spot) => Boolean(spot.anchorWorldPos))
            .map((spot) => {
              const isHighlighted = hoveredHitId === spot.testId;
              return (
                <g
                  key={spot.id}
                  className={`scene3d-leader ${isHighlighted ? 'is-hovered' : ''}`}
                >
                  <line
                    ref={(el) => {
                      if (el) leaderLineRefs.current.set(spot.id, el);
                      else leaderLineRefs.current.delete(spot.id);
                    }}
                    opacity="0"
                  />
                  <circle
                    ref={(el) => {
                      if (el) leaderDotRefs.current.set(spot.id, el);
                      else leaderDotRefs.current.delete(spot.id);
                    }}
                    r={isHighlighted ? '4.5' : '3.6'}
                    opacity="0"
                  />
                </g>
              );
            })}
        </svg>
      )}

      {/* Physical 5VSB Standby LED readout synchronized with motherboard PCB */}
      {(isOverview || state.activeZoomZone === 'power_panel') && (
        <div
          ref={(el) => {
            ledElementRef.current = el;
          }}
          className="scene3d-led-tag"
          style={{ left: '58%', top: '52%' }}
        >
          <span
            data-testid="mobo-5vsb-led"
            className={`case-5vsb-led ${summary.hasStandbyPower ? 'is-lit' : 'is-off'}`}
          />
          <span className="scene3d-led-label">5VSB</span>
        </div>
      )}

      {/* Projected non-overlapping 3D interactive hotspots (synced with Three.js camera) */}
      <div className="scene3d-pins-layer">
        {hotspots.map((spot) => {
          const isHighlighted =
            hoveredHitId === spot.testId ||
            (spot.zoneHover && hoveredZone === spot.zoneHover);
          const extraAttrs = spot.stateAttr
            ? { [spot.stateAttr.name]: spot.stateAttr.value }
            : {};

          return (
            <button
              key={spot.id}
              ref={(el) => {
                if (el) {
                  pinElementsRef.current.set(spot.id, el);
                } else {
                  pinElementsRef.current.delete(spot.id);
                }
              }}
              type="button"
              data-testid={spot.testId}
              aria-label={spot.ariaLabel}
              className={`scene3d-pin scene3d-pin-${spot.kind} ${isHighlighted ? 'is-hovered' : ''}`}
              style={{ left: '50%', top: '50%' }}
              {...extraAttrs}
              onClick={(e) => {
                e.stopPropagation();
                dispatch(spot.action);
              }}
              onMouseEnter={() => {
                setHoveredHitId(spot.testId);
                setHoveredTooltip(isOverview ? null : (spot.tooltipRu ?? null));
                if (spot.zoneHover) onHoverZone(spot.zoneHover);
              }}
              onMouseLeave={() => {
                setHoveredHitId(null);
                setHoveredTooltip(null);
                if (spot.zoneHover) onHoverZone(null);
              }}
              onFocus={() => {
                setHoveredHitId(spot.testId);
                setHoveredTooltip(isOverview ? null : (spot.tooltipRu ?? null));
                if (spot.zoneHover) onHoverZone(spot.zoneHover);
              }}
              onBlur={() => {
                setHoveredHitId(null);
                setHoveredTooltip(null);
                if (spot.zoneHover) onHoverZone(null);
              }}
            >
              <span className="scene3d-pin-dot" aria-hidden="true" />
              <span className="scene3d-pin-text">
                <strong>{spot.label}</strong>
                {spot.sublabel && <small>{spot.sublabel}</small>}
              </span>
            </button>
          );
        })}
      </div>

      {!isOverview && hoveredTooltip && (
        <div
          className="scene3d-hover-tooltip"
          data-testid="scene3d-hover-tooltip"
          role="status"
          aria-live="polite"
        >
          {hoveredTooltip}
        </div>
      )}

      {!webglReady && (
        <div className="scene3d-fallback-note">
          Упрощённый режим отображения 3D (WebGL недоступен)
        </div>
      )}
    </div>
  );
}
