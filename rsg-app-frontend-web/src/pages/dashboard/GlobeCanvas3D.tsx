import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildLandGeometryData, latLngToCartesian } from './globeLandData';
import {
  formatBranchStatusWords,
  parseBranchCoordinates,
  spreadOverlappingCoords,
} from './globeDataUtils';
import type { DashboardAlertItem, DashboardBranchOption } from './dashboardTypes';

export type GlobePinState = 'critical' | 'open' | 'acknowledged' | 'duty' | 'idle';

export interface GlobePinItem {
  branch: DashboardBranchOption;
  guardsOnDutyCount: number;
  guardsOnDutyList: Array<{ id: string; name: string; photo_url?: string | null }>;
  openAlerts: DashboardAlertItem[];
  acknowledgedAlerts: DashboardAlertItem[];
  pinState: GlobePinState;
  dimmed: boolean;
}

export interface GlobeClusterItem {
  key: string;
  pins: GlobePinItem[];
  primaryPin: GlobePinItem;
  pinState: GlobePinState;
  totalGuardsOnDuty: number;
  totalOpenAlerts: number;
  dimmed: boolean;
  lat: number;
  lng: number;
  worldPos: THREE.Vector3;
}

export interface GlobeCameraCommand {
  mode: 'overview' | 'branch' | 'fit' | 'cluster';
  lat: number;
  lng: number;
  spanRad?: number;
  targetDist?: number;
  seq: number;
}

export interface GlobeScreenPos {
  x: number;
  y: number;
}

export interface GlobeCanvas3DProps {
  pins: GlobePinItem[];
  allActiveBranchesForArcs: DashboardBranchOption[];
  initialCenter?: { lat: number; lng: number };
  ecoMode: boolean;
  selectedBranchId: string | null;
  cameraCommand: GlobeCameraCommand | null;
  autoRotateEnabled: boolean;
  isStageVisible: boolean;
  onHoverCluster: (cluster: GlobeClusterItem | null, pos?: GlobeScreenPos) => void;
  onClickCluster: (cluster: GlobeClusterItem, pos?: GlobeScreenPos) => void;
  onClustersChange?: (clusters: GlobeClusterItem[]) => void;
  onUserInteract: () => void;
  onWebGLUnavailable: () => void;
}

const GLOBE_RADIUS = 1.0;
const FOV_DEG = 38;
const CLUSTER_RADIUS_PX = 12;
const MIN_CAMERA_DIST = 1.18;

function slerpUnitVectors(from: THREE.Vector3, to: THREE.Vector3, t: number): THREE.Vector3 {
  const dot = Math.max(-1, Math.min(1, from.dot(to)));
  if (dot > 0.9995) {
    return from.clone().lerp(to, t).normalize();
  }
  if (dot < -0.9995) {
    // Nearly antipodal: pick a stable orthogonal axis so flight smoothly arcs around the sphere
    const ortho = Math.abs(from.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const axis = new THREE.Vector3().crossVectors(from, ortho).normalize();
    return from.clone().applyAxisAngle(axis, Math.PI * t).normalize();
  }
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const w1 = Math.sin((1 - t) * theta) / sinTheta;
  const w2 = Math.sin(t * theta) / sinTheta;
  return from.clone().multiplyScalar(w1).add(to.clone().multiplyScalar(w2)).normalize();
}

const STATE_PRIORITY: Record<GlobePinState, number> = {
  critical: 5,
  open: 4,
  acknowledged: 3,
  duty: 2,
  idle: 1,
};

function parseCssColor(
  raw: string,
  fallbackHex: string,
  fallbackOpacity = 1
): { color: THREE.Color; opacity: number } {
  const s = (raw || '').trim();
  if (!s) return { color: new THREE.Color(fallbackHex), opacity: fallbackOpacity };
  const rgbaMatch = s.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]) / 255;
    const g = Number(rgbaMatch[2]) / 255;
    const b = Number(rgbaMatch[3]) / 255;
    const a = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    return {
      color: new THREE.Color(r, g, b),
      opacity: Number.isNaN(a) ? fallbackOpacity : a,
    };
  }
  try {
    return { color: new THREE.Color(s), opacity: fallbackOpacity };
  } catch {
    return { color: new THREE.Color(fallbackHex), opacity: fallbackOpacity };
  }
}

function readGlobeTheme() {
  const styles = getComputedStyle(document.documentElement);
  const oceanCenter = parseCssColor(
    styles.getPropertyValue('--dash-globe-ocean-center'),
    '#1a1d22',
    1
  );
  const oceanEdge = parseCssColor(
    styles.getPropertyValue('--dash-globe-ocean-edge'),
    '#0d1013',
    1
  );
  const dots = parseCssColor(
    styles.getPropertyValue('--dash-globe-3d-dots'),
    '#ffffff',
    0.7
  );
  const dotsOp = parseFloat(styles.getPropertyValue('--dash-globe-3d-dots-opacity'));
  const net = parseCssColor(
    styles.getPropertyValue('--dash-globe-net-lines'),
    'rgba(255,255,255,0.16)',
    0.16
  );
  const atmo = parseCssColor(
    styles.getPropertyValue('--dash-globe-3d-atmo'),
    '#eb0505',
    0.24
  );
  const atmoOp = parseFloat(styles.getPropertyValue('--dash-globe-3d-atmo-opacity'));
  const grid = parseCssColor(
    styles.getPropertyValue('--dash-globe-3d-grid'),
    'rgba(255,255,255,0.08)',
    0.08
  );
  const arc = parseCssColor(
    styles.getPropertyValue('--dash-globe-3d-arc'),
    'rgba(255,255,255,0.34)',
    0.34
  );

  return {
    oceanCenter: oceanCenter.color,
    oceanEdge: oceanEdge.color,
    dotsColor: dots.color,
    dotsOpacity: Number.isNaN(dotsOp) ? dots.opacity : dotsOp,
    netColor: net.color,
    netOpacity: net.opacity,
    atmoColor: atmo.color,
    atmoOpacity: Number.isNaN(atmoOp) ? atmo.opacity : atmoOp,
    gridColor: grid.color,
    gridOpacity: grid.opacity,
    arcColor: arc.color,
    arcOpacity: arc.opacity,
  };
}

function createCircleDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.92)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function computeOverviewDistance(width: number, height: number): number {
  const halfFov = ((FOV_DEG / 2) * Math.PI) / 180;
  const tanHalfV = Math.tan(halfFov);
  const aspect = Math.max(width, 1) / Math.max(height, 1);
  // Fill ~84% of the shorter dimension so the whole sphere + rim has ~8% margin
  const fill = 0.84;
  const distV = GLOBE_RADIUS / (fill * tanHalfV);
  const distH = GLOBE_RADIUS / (fill * tanHalfV * aspect);
  return Number(Math.max(distV, distH, 3.25).toFixed(3));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const anyObj = obj as any;
    if (anyObj.geometry) anyObj.geometry.dispose();
    const mat = anyObj.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

const GlobeCanvas3D: React.FC<GlobeCanvas3DProps> = React.memo(
  ({
    pins,
    allActiveBranchesForArcs,
    initialCenter,
    ecoMode,
    selectedBranchId,
    cameraCommand,
    autoRotateEnabled,
    isStageVisible,
    onHoverCluster,
    onClickCluster,
    onClustersChange,
    onUserInteract,
    onWebGLUnavailable,
  }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const pinDomMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
    const [clusters, setClusters] = useState<GlobeClusterItem[]>([]);
    const clusterSignatureRef = useRef<string>('');
    const clusterCoordsRef = useRef<Map<string, { x: number; y: number; visible: boolean }>>(
      new Map()
    );
    const initialCenterRef = useRef(initialCenter ?? { lat: 28, lng: -8 });

    const callbacksRef = useRef({
      onHoverCluster,
      onClickCluster,
      onClustersChange,
      onUserInteract,
      onWebGLUnavailable,
    });
    callbacksRef.current = {
      onHoverCluster,
      onClickCluster,
      onClustersChange,
      onUserInteract,
      onWebGLUnavailable,
    };

    const stateRef = useRef({
      pins,
      allActiveBranchesForArcs,
      ecoMode,
      selectedBranchId,
      autoRotateEnabled,
      isStageVisible,
    });
    stateRef.current = {
      pins,
      allActiveBranchesForArcs,
      ecoMode,
      selectedBranchId,
      autoRotateEnabled,
      isStageVisible,
    };

    const sceneRefs = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      oceanMat: THREE.ShaderMaterial;
      atmoMat: THREE.ShaderMaterial;
      gridMat: THREE.LineBasicMaterial;
      dotsGroup: THREE.Group;
      arcsGroup: THREE.Group;
      dotTexture: THREE.CanvasTexture;
      dotsMat: THREE.PointsMaterial;
      netMat: THREE.LineBasicMaterial;
      stageWidth: number;
      stageHeight: number;
      overviewDist: number;
      flyAnim: {
        active: boolean;
        startTime: number;
        duration: number;
        fromDir: THREE.Vector3;
        toDir: THREE.Vector3;
        fromDist: number;
        toDist: number;
      };
      isDragging: boolean;
      isHoveringPin: boolean;
      pinEntries: Array<{
        pin: GlobePinItem;
        lat: number;
        lng: number;
        worldPos: THREE.Vector3;
      }>;
      rebuildLandAndNet: () => void;
      rebuildArcs: () => void;
      rebuildPinEntries: () => void;
      projectAndClusterPins: () => void;
      applyTheme: () => void;
      syncSize: () => void;
      ensureLoop: () => void;
    } | null>(null);

    // ── Initialize Three.js WebGL Scene once ───────────────────────────────
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let renderer: THREE.WebGLRenderer;
      try {
        const probe = document.createElement('canvas');
        const gl =
          probe.getContext('webgl2', { alpha: true }) ||
          probe.getContext('webgl', { alpha: true });
        if (!gl) {
          callbacksRef.current.onWebGLUnavailable();
          return;
        }
        renderer = new THREE.WebGLRenderer({
          antialias: !stateRef.current.ecoMode,
          alpha: true,
          powerPreference: 'high-performance',
        });
      } catch {
        callbacksRef.current.onWebGLUnavailable();
        return;
      }

      const effectiveDpr = stateRef.current.ecoMode
        ? 1
        : Math.min(window.devicePixelRatio || 1, 1.75);
      renderer.setPixelRatio(effectiveDpr);
      renderer.setClearColor(0x000000, 0);

      const rect = container.getBoundingClientRect();
      const initW = Math.max(Math.round(rect.width), 280);
      const initH = Math.max(Math.round(rect.height), 460);
      renderer.setSize(initW, initH);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.outline = 'none';
      container.appendChild(renderer.domElement);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        callbacksRef.current.onWebGLUnavailable();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      const scene = new THREE.Scene();
      const overviewDist = computeOverviewDistance(initW, initH);
      const camera = new THREE.PerspectiveCamera(FOV_DEG, initW / initH, 0.1, 30);
      const [cx, cy, cz] = latLngToCartesian(
        initialCenterRef.current.lat,
        initialCenterRef.current.lng,
        overviewDist
      );
      camera.position.set(cx, cy, cz);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.rotateSpeed = 0.65;
      controls.zoomSpeed = 0.85;
      controls.minDistance = MIN_CAMERA_DIST;
      controls.maxDistance = Math.max(5.4, overviewDist * 1.4);

      const theme = readGlobeTheme();

      // 1. Opaque Ocean Sphere (ensures rock-solid Z-buffer occlusion for dots, lines & pins)
      const oceanGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 48, 48);
      const oceanMat = new THREE.ShaderMaterial({
        uniforms: {
          uCenterColor: { value: theme.oceanCenter.clone() },
          uEdgeColor: { value: theme.oceanEdge.clone() },
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 uCenterColor;
          uniform vec3 uEdgeColor;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            float ndotv = clamp(dot(vNormal, vViewDir), 0.0, 1.0);
            vec3 col = mix(uEdgeColor, uCenterColor, pow(ndotv, 0.65));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
        transparent: false,
        depthWrite: true,
      });
      const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
      oceanMesh.renderOrder = 0;
      scene.add(oceanMesh);

      // 2. Soft Atmosphere Rim Halo (BackSide, no center fill)
      const atmoGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.11, 48, 48);
      const atmoMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: theme.atmoColor.clone() },
          uOpacity: { value: theme.atmoOpacity },
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            float rim = clamp(0.68 + dot(vNormal, vViewDir), 0.0, 1.0);
            float halo = smoothstep(0.0, 0.42, rim) * smoothstep(0.72, 0.36, rim);
            gl_FragColor = vec4(uColor, halo * uOpacity);
          }
        `,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
      });
      const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
      atmoMesh.renderOrder = 3;
      scene.add(atmoMesh);

      // 3. Subtle Graticule Lines
      const gridGroup = new THREE.Group();
      const gridMat = new THREE.LineBasicMaterial({
        color: theme.gridColor,
        transparent: true,
        opacity: theme.gridOpacity,
        depthWrite: false,
      });
      for (const lat of [-60, -30, 0, 30, 60]) {
        const pts: THREE.Vector3[] = [];
        for (let lng = -180; lng < 180; lng += 6) {
          const [x, y, z] = latLngToCartesian(lat, lng, GLOBE_RADIUS * 1.003);
          pts.push(new THREE.Vector3(x, y, z));
        }
        gridGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
      }
      for (let lng = -180; lng < 180; lng += 30) {
        const pts: THREE.Vector3[] = [];
        for (let lat = -84; lat <= 84; lat += 6) {
          const [x, y, z] = latLngToCartesian(lat, lng, GLOBE_RADIUS * 1.003);
          pts.push(new THREE.Vector3(x, y, z));
        }
        gridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
      }
      scene.add(gridGroup);

      // 4. Dense Dotted Continents & Static Network Lines (from world-atlas 110m)
      const dotsGroup = new THREE.Group();
      const arcsGroup = new THREE.Group();
      scene.add(dotsGroup);
      scene.add(arcsGroup);

      const dotTexture = createCircleDotTexture();
      const dotsMat = new THREE.PointsMaterial({
        color: theme.dotsColor,
        opacity: theme.dotsOpacity,
        transparent: true,
        map: dotTexture,
        alphaTest: 0.04,
        size: 0.026,
        sizeAttenuation: true,
        depthWrite: false,
      });

      const netMat = new THREE.LineBasicMaterial({
        color: theme.netColor,
        opacity: theme.netOpacity,
        transparent: true,
        depthWrite: false,
      });

      const rebuildLandAndNet = () => {
        while (dotsGroup.children.length > 0) {
          const child = dotsGroup.children[0];
          dotsGroup.remove(child);
          const obj = child as any;
          if (obj.geometry) obj.geometry.dispose();
        }

        const isEco = stateRef.current.ecoMode;
        const sampleCount = isEco ? 6200 : 11500;
        const { dotPositions, networkSegments } = buildLandGeometryData(
          GLOBE_RADIUS * 1.007,
          sampleCount,
          !isEco
        );

        const dotsGeo = new THREE.BufferGeometry();
        dotsGeo.setAttribute('position', new THREE.BufferAttribute(dotPositions, 3));
        dotsMat.size = isEco ? 0.032 : 0.026;
        const pointsMesh = new THREE.Points(dotsGeo, dotsMat);
        pointsMesh.renderOrder = 2;
        dotsGroup.add(pointsMesh);

        if (!isEco && networkSegments.length > 0) {
          const netGeo = new THREE.BufferGeometry();
          netGeo.setAttribute('position', new THREE.BufferAttribute(networkSegments, 3));
          const netMesh = new THREE.LineSegments(netGeo, netMat);
          netMesh.renderOrder = 1;
          dotsGroup.add(netMesh);
        }
      };

      const rebuildArcs = () => {
        while (arcsGroup.children.length > 0) {
          const child = arcsGroup.children[0];
          arcsGroup.remove(child);
          disposeObjectTree(child);
        }

        if (stateRef.current.ecoMode) return;
        const t = readGlobeTheme();
        const branches = stateRef.current.allActiveBranchesForArcs;
        const byClient = new Map<string, DashboardBranchOption[]>();

        for (const b of branches) {
          const parsed = parseBranchCoordinates(b);
          if (!parsed.valid || parsed.lat === null || parsed.lng === null) continue;
          const cId = b.client_id ?? b.client?.id;
          if (!cId) continue;
          const list = byClient.get(cId);
          if (list) list.push({ ...b, lat: parsed.lat, lng: parsed.lng });
          else byClient.set(cId, [{ ...b, lat: parsed.lat, lng: parsed.lng }]);
        }

        for (const groupBranches of byClient.values()) {
          if (groupBranches.length < 2) continue;
          for (let i = 0; i < groupBranches.length - 1 && i < 14; i++) {
            const a = groupBranches[i];
            const b = groupBranches[i + 1];
            const [ax, ay, az] = latLngToCartesian(
              Number(a.lat),
              Number(a.lng),
              GLOBE_RADIUS * 1.012
            );
            const [bx, by, bz] = latLngToCartesian(
              Number(b.lat),
              Number(b.lng),
              GLOBE_RADIUS * 1.012
            );
            const vA = new THREE.Vector3(ax, ay, az);
            const vB = new THREE.Vector3(bx, by, bz);
            const dist = vA.distanceTo(vB);
            if (dist < 0.012) continue;

            const mid = vA.clone().add(vB).multiplyScalar(0.5);
            mid.normalize().multiplyScalar(GLOBE_RADIUS * (1.03 + Math.min(0.28, dist * 0.24)));

            const curve = new THREE.QuadraticBezierCurve3(vA, mid, vB);
            const arcGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(28));
            const arcMat = new THREE.LineDashedMaterial({
              color: t.arcColor.clone(),
              dashSize: 0.042,
              gapSize: 0.028,
              transparent: true,
              opacity: t.arcOpacity,
              depthWrite: false,
            });
            const arcLine = new THREE.Line(arcGeo, arcMat);
            arcLine.computeLineDistances();
            arcLine.renderOrder = 2;
            arcsGroup.add(arcLine);
          }
        }
      };

      const applyTheme = () => {
        const t = readGlobeTheme();
        oceanMat.uniforms.uCenterColor.value.copy(t.oceanCenter);
        oceanMat.uniforms.uEdgeColor.value.copy(t.oceanEdge);
        atmoMat.uniforms.uColor.value.copy(t.atmoColor);
        atmoMat.uniforms.uOpacity.value = t.atmoOpacity;
        dotsMat.color.copy(t.dotsColor);
        dotsMat.opacity = t.dotsOpacity;
        netMat.color.copy(t.netColor);
        netMat.opacity = t.netOpacity;
        gridMat.color.copy(t.gridColor);
        gridMat.opacity = t.gridOpacity;

        arcsGroup.traverse((obj) => {
          const line = obj as THREE.Line;
          if (line.material instanceof THREE.LineDashedMaterial) {
            line.material.color.copy(t.arcColor);
            line.material.opacity = t.arcOpacity;
          }
        });
      };

      const syncSize = () => {
        const refs = sceneRefs.current;
        if (!refs) return;
        const r = container.getBoundingClientRect();
        const w = Math.max(Math.round(r.width), 260);
        const h = Math.max(Math.round(r.height), 460);
        const dpr = stateRef.current.ecoMode
          ? 1
          : Math.min(window.devicePixelRatio || 1, 1.75);
        refs.renderer.setPixelRatio(dpr);
        refs.renderer.setSize(w, h);
        refs.camera.aspect = w / h;
        refs.camera.updateProjectionMatrix();
        const nextOverview = computeOverviewDistance(w, h);
        const prevOverview = refs.overviewDist;
        refs.stageWidth = w;
        refs.stageHeight = h;
        refs.overviewDist = nextOverview;
        refs.controls.maxDistance = Math.max(5.4, nextOverview * 1.4);

        // Keep overview framing proportional on resize if user hasn't zoomed closely
        if (Math.abs(refs.camera.position.length() - prevOverview) < 0.25) {
          refs.camera.position.setLength(nextOverview);
          refs.controls.update();
        }
        refs.renderer.render(refs.scene, refs.camera);
      };

      const rebuildPinEntries = () => {
        const refs = sceneRefs.current;
        if (!refs) return;
        const validInput: Array<{ item: GlobePinItem; id: string; lat: number; lng: number }> = [];
        for (const pin of stateRef.current.pins) {
          const parsed = parseBranchCoordinates(pin.branch);
          if (!parsed.valid || parsed.lat === null || parsed.lng === null) continue;
          validInput.push({
            item: pin,
            id: pin.branch.id,
            lat: parsed.lat,
            lng: parsed.lng,
          });
        }
        const spread = spreadOverlappingCoords(validInput);
        refs.pinEntries = spread.map((entry) => {
          const [px, py, pz] = latLngToCartesian(
            entry.displayLat,
            entry.displayLng,
            GLOBE_RADIUS * 1.015
          );
          return {
            pin: entry.item,
            lat: entry.lat,
            lng: entry.lng,
            worldPos: new THREE.Vector3(px, py, pz),
          };
        });
      };

      const projectAndClusterPins = () => {
        const refs = sceneRefs.current;
        if (!refs) return;
        const entries = refs.pinEntries;
        const w = refs.stageWidth;
        const h = refs.stageHeight;
        const camDir = refs.camera.position.clone().normalize();

        interface VisibleScreenEntry {
          pin: GlobePinItem;
          lat: number;
          lng: number;
          worldPos: THREE.Vector3;
          x: number;
          y: number;
        }

        const visibleEntries: VisibleScreenEntry[] = [];
        for (const e of entries) {
          const pinDir = e.worldPos.clone().normalize();
          // Front-hemisphere visibility check
          if (pinDir.dot(camDir) < 0.04) continue;
          const proj = e.worldPos.clone().project(refs.camera);
          const x = ((proj.x + 1) / 2) * w;
          const y = ((-proj.y + 1) / 2) * h;
          if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
          visibleEntries.push({
            pin: e.pin,
            lat: e.lat,
            lng: e.lng,
            worldPos: e.worldPos,
            x,
            y,
          });
        }

        // Greedy screen-space clustering ONLY when pins are closer than 12px on screen
        const sorted = visibleEntries
          .slice()
          .sort((a, b) => {
            const pDiff = STATE_PRIORITY[b.pin.pinState] - STATE_PRIORITY[a.pin.pinState];
            if (pDiff !== 0) return pDiff;
            return a.pin.branch.id.localeCompare(b.pin.branch.id);
          });

        const formed: Array<{
          key: string;
          pins: GlobePinItem[];
          primaryPin: GlobePinItem;
          pinState: GlobePinState;
          dimmed: boolean;
          x: number;
          y: number;
          sumX: number;
          sumY: number;
          sumLat: number;
          sumLng: number;
          lat: number;
          lng: number;
          worldPos: THREE.Vector3;
        }> = [];

        for (const item of sorted) {
          let targetGroup: (typeof formed)[number] | null = null;
          let bestDist = CLUSTER_RADIUS_PX;
          for (const grp of formed) {
            const distPx = Math.hypot(grp.x - item.x, grp.y - item.y);
            if (distPx < bestDist) {
              bestDist = distPx;
              targetGroup = grp;
            }
          }
          if (targetGroup) {
            targetGroup.pins.push(item.pin);
            targetGroup.sumX += item.x;
            targetGroup.sumY += item.y;
            targetGroup.sumLat += item.lat;
            targetGroup.sumLng += item.lng;
            const n = targetGroup.pins.length;
            targetGroup.x = targetGroup.sumX / n;
            targetGroup.y = targetGroup.sumY / n;
            targetGroup.lat = targetGroup.sumLat / n;
            targetGroup.lng = targetGroup.sumLng / n;
            if (!item.pin.dimmed) targetGroup.dimmed = false;
          } else {
            formed.push({
              key: item.pin.branch.id,
              pins: [item.pin],
              primaryPin: item.pin,
              pinState: item.pin.pinState,
              dimmed: item.pin.dimmed,
              x: item.x,
              y: item.y,
              sumX: item.x,
              sumY: item.y,
              sumLat: item.lat,
              sumLng: item.lng,
              lat: item.lat,
              lng: item.lng,
              worldPos: item.worldPos,
            });
          }
        }

        const nextClusters: GlobeClusterItem[] = formed.map((g) => {
          const totalGuardsOnDuty = g.pins.reduce((sum, p) => sum + p.guardsOnDutyCount, 0);
          const totalOpenAlerts = g.pins.reduce((sum, p) => sum + p.openAlerts.length, 0);
          const key = g.pins
            .map(
              (p) =>
                `${p.branch.id}:${p.pinState}:${p.dimmed ? 1 : 0}:${p.guardsOnDutyCount}:${p.openAlerts.length}`
            )
            .sort()
            .join('|');
          clusterCoordsRef.current.set(key, {
            x: Math.round(g.x),
            y: Math.round(g.y),
            visible: true,
          });
          return {
            key,
            pins: g.pins,
            primaryPin: g.primaryPin,
            pinState: g.pinState,
            totalGuardsOnDuty,
            totalOpenAlerts,
            dimmed: g.dimmed,
            lat: g.lat,
            lng: g.lng,
            worldPos: g.worldPos,
          };
        });

        const sig = nextClusters.map((c) => c.key).join('||');
        if (sig !== clusterSignatureRef.current) {
          clusterSignatureRef.current = sig;
          setClusters(nextClusters);
          callbacksRef.current.onClustersChange?.(nextClusters);
        }

        // Update DOM pin transforms directly for 60fps zero-re-render tracking
        for (const c of nextClusters) {
          const el = pinDomMapRef.current.get(c.key);
          const pos = clusterCoordsRef.current.get(c.key);
          if (el && pos) {
            el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) translate(-50%, -50%)`;
          }
        }
      };

      const onControlsStart = () => {
        if (sceneRefs.current) {
          sceneRefs.current.isDragging = true;
          sceneRefs.current.flyAnim.active = false;
        }
        callbacksRef.current.onUserInteract();
      };

      const onControlsEnd = () => {
        if (sceneRefs.current) {
          sceneRefs.current.isDragging = false;
        }
        callbacksRef.current.onUserInteract();
      };

      controls.addEventListener('start', onControlsStart);
      controls.addEventListener('end', onControlsEnd);

      const resizeObserver = new ResizeObserver(() => {
        syncSize();
        projectAndClusterPins();
      });
      resizeObserver.observe(container);

      const themeObserver = new MutationObserver(() => {
        applyTheme();
        syncSize();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });

      let rafId = 0;
      let lastFrameMs = 0;
      let prevTimeMs = performance.now();

      const animate = (nowMs: number) => {
        rafId = 0;
        if (!stateRef.current.isStageVisible) return;

        const refs = sceneRefs.current;
        if (!refs) return;

        const isFullSpeed = refs.isDragging || refs.flyAnim.active;
        const minInterval = isFullSpeed ? 0 : 33.3; // ~30fps idle throttle
        if (minInterval > 0 && nowMs - lastFrameMs < minInterval) {
          rafId = window.requestAnimationFrame(animate);
          return;
        }

        const dtSec = Math.min(0.1, (nowMs - prevTimeMs) / 1000);
        prevTimeMs = nowMs;
        lastFrameMs = nowMs;

        if (refs.flyAnim.active) {
          const rawT = Math.min(1, (nowMs - refs.flyAnim.startTime) / refs.flyAnim.duration);
          const eased = easeInOutCubic(rawT);
          const dir = slerpUnitVectors(refs.flyAnim.fromDir, refs.flyAnim.toDir, eased);
          const dist =
            refs.flyAnim.fromDist + (refs.flyAnim.toDist - refs.flyAnim.fromDist) * eased;
          camera.position.copy(dir.multiplyScalar(dist));
          if (rawT >= 1) refs.flyAnim.active = false;
        } else if (
          stateRef.current.autoRotateEnabled &&
          !stateRef.current.ecoMode &&
          !refs.isDragging &&
          !refs.isHoveringPin
        ) {
          const angle = 0.11 * dtSec;
          const x = camera.position.x;
          const z = camera.position.z;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          camera.position.x = x * cos - z * sin;
          camera.position.z = x * sin + z * cos;
        }

        controls.update();
        renderer.render(scene, camera);
        projectAndClusterPins();

        rafId = window.requestAnimationFrame(animate);
      };

      const ensureLoop = () => {
        if (rafId === 0 && stateRef.current.isStageVisible) {
          prevTimeMs = performance.now();
          lastFrameMs = 0;
          rafId = window.requestAnimationFrame(animate);
        }
      };

      sceneRefs.current = {
        renderer,
        scene,
        camera,
        controls,
        oceanMat,
        atmoMat,
        gridMat,
        dotsGroup,
        arcsGroup,
        dotTexture,
        dotsMat,
        netMat,
        stageWidth: initW,
        stageHeight: initH,
        overviewDist,
        flyAnim: {
          active: false,
          startTime: 0,
          duration: 1500,
          fromDir: new THREE.Vector3(),
          toDir: new THREE.Vector3(),
          fromDist: overviewDist,
          toDist: overviewDist,
        },
        isDragging: false,
        isHoveringPin: false,
        pinEntries: [],
        rebuildLandAndNet,
        rebuildArcs,
        rebuildPinEntries,
        projectAndClusterPins,
        applyTheme,
        syncSize,
        ensureLoop,
      };

      rebuildLandAndNet();
      rebuildArcs();
      rebuildPinEntries();
      // Re-measure after first layout frame to guarantee full sphere sizing
      window.requestAnimationFrame(() => {
        syncSize();
        projectAndClusterPins();
      });
      ensureLoop();

      return () => {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        themeObserver.disconnect();
        resizeObserver.disconnect();
        controls.removeEventListener('start', onControlsStart);
        controls.removeEventListener('end', onControlsEnd);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

        controls.dispose();
        dotTexture.dispose();
        dotsMat.dispose();
        netMat.dispose();
        gridMat.dispose();
        disposeObjectTree(scene);
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
        sceneRefs.current = null;
      };
    }, []);

    // Rebuild land dots & network lines when Eco mode toggles
    useEffect(() => {
      const refs = sceneRefs.current;
      if (!refs) return;
      refs.syncSize();
      refs.rebuildLandAndNet();
      refs.rebuildArcs();
      refs.renderer.render(refs.scene, refs.camera);
    }, [ecoMode]);

    // Rebuild client arcs & pin entries when branches/pins change
    useEffect(() => {
      const refs = sceneRefs.current;
      if (!refs) return;
      refs.rebuildArcs();
      refs.rebuildPinEntries();
      clusterSignatureRef.current = '';
      refs.renderer.render(refs.scene, refs.camera);
      refs.projectAndClusterPins();
    }, [pins, allActiveBranchesForArcs]);

    // Pause / resume rAF on visibility
    useEffect(() => {
      const refs = sceneRefs.current;
      if (!refs) return;
      if (isStageVisible) refs.ensureLoop();
    }, [isStageVisible]);

    // Camera fly-to command (overview, fit client pins, close branch, cluster zoom)
    useEffect(() => {
      if (!cameraCommand) return;
      const refs = sceneRefs.current;
      if (!refs) return;

      const [tx, ty, tz] = latLngToCartesian(cameraCommand.lat, cameraCommand.lng, 1);
      const toDir = new THREE.Vector3(tx, ty, tz).normalize();
      const curDist = refs.camera.position.length() || refs.overviewDist;

      let targetDist = refs.overviewDist;
      if (cameraCommand.mode === 'branch') {
        targetDist = Math.min(refs.overviewDist * 0.52, 1.72);
      } else if (cameraCommand.mode === 'fit') {
        const span = cameraCommand.spanRad ?? 0.2;
        const halfFov = ((FOV_DEG / 2) * Math.PI) / 180;
        const fitDist =
          (Math.sin(Math.min(Math.max(span / 2, 0.08), 1.35)) / Math.tan(halfFov)) * 1.45 + 1.05;
        targetDist = Math.min(Math.max(fitDist, 1.78), refs.overviewDist);
      } else if (cameraCommand.mode === 'cluster') {
        targetDist =
          cameraCommand.targetDist ?? Math.max(MIN_CAMERA_DIST, Math.min(curDist * 0.45, 1.24));
      }

      if (ecoMode) {
        refs.flyAnim.active = false;
        refs.camera.position.copy(toDir.multiplyScalar(targetDist));
        refs.controls.update();
        refs.renderer.render(refs.scene, refs.camera);
        refs.projectAndClusterPins();
        return;
      }

      refs.flyAnim.fromDir.copy(refs.camera.position).normalize();
      refs.flyAnim.toDir.copy(toDir);
      refs.flyAnim.fromDist = curDist;
      refs.flyAnim.toDist = targetDist;
      refs.flyAnim.startTime = performance.now();
      refs.flyAnim.duration = 1500;
      refs.flyAnim.active = true;
      refs.ensureLoop();
    }, [cameraCommand, ecoMode]);

    return (
      <div ref={containerRef} className="dash-globe-canvas-wrap">
        {/* Projected 3D Pin & Cluster Overlay Layer */}
        <div className="dash-globe-pins-layer" aria-label="Branch pins overlay">
          {clusters.map((cluster) => {
            const isMulti = cluster.pins.length > 1;
            const isAlertPin = cluster.pinState === 'critical' || cluster.pinState === 'open';
            const hasDutyOverlap = isAlertPin && cluster.totalGuardsOnDuty > 0;
            const showAlertCountBadge = !isMulti && cluster.totalOpenAlerts > 1;
            const isSelected = cluster.pins.some((p) => p.branch.id === selectedBranchId);
            const initPos = clusterCoordsRef.current.get(cluster.key);
            const transformStyle = initPos
              ? `translate3d(${initPos.x}px, ${initPos.y}px, 0) translate(-50%, -50%)`
              : 'translate3d(-9999px, -9999px, 0)';
            const statusWords = formatBranchStatusWords(
              cluster.totalGuardsOnDuty,
              cluster.totalOpenAlerts
            );
            const label = isMulti
              ? `${cluster.pins.length} branches (${statusWords}). Click to expand and zoom in.`
              : `${cluster.primaryPin.branch.name}${
                  cluster.primaryPin.branch.client?.name
                    ? ` (${cluster.primaryPin.branch.client.name})`
                    : ''
                }: ${statusWords}`;

            return (
              <button
                key={cluster.key}
                ref={(el) => {
                  if (el) pinDomMapRef.current.set(cluster.key, el);
                  else pinDomMapRef.current.delete(cluster.key);
                }}
                type="button"
                className={`dash-3d-pin is-${cluster.pinState}${isMulti ? ' is-cluster' : ''}${
                  hasDutyOverlap ? ' has-duty-overlap' : ''
                }${cluster.dimmed ? ' is-dimmed' : ''}${isSelected ? ' is-selected' : ''}`}
                style={{ transform: transformStyle }}
                aria-label={label}
                onMouseEnter={() => {
                  if (sceneRefs.current) sceneRefs.current.isHoveringPin = true;
                  callbacksRef.current.onHoverCluster(
                    cluster,
                    clusterCoordsRef.current.get(cluster.key)
                  );
                }}
                onMouseLeave={() => {
                  if (sceneRefs.current) sceneRefs.current.isHoveringPin = false;
                  callbacksRef.current.onHoverCluster(null);
                }}
                onFocus={() =>
                  callbacksRef.current.onHoverCluster(
                    cluster,
                    clusterCoordsRef.current.get(cluster.key)
                  )
                }
                onBlur={() => callbacksRef.current.onHoverCluster(null)}
                onClick={() =>
                  callbacksRef.current.onClickCluster(
                    cluster,
                    clusterCoordsRef.current.get(cluster.key)
                  )
                }
              >
                {/* Strictly ONE blink/pulse animation regardless of alert count */}
                {isAlertPin && <span className="dash-pin-pulse-ring" aria-hidden="true" />}
                {hasDutyOverlap && <span className="dash-pin-duty-ring" aria-hidden="true" />}
                {isSelected && <span className="dash-pin-focus-ring" aria-hidden="true" />}
                <span className="dash-pin-core">
                  {isMulti ? (
                    <span className="dash-pin-num dash-num">{cluster.pins.length}</span>
                  ) : null}
                </span>
                {showAlertCountBadge && (
                  <span
                    className="dash-pin-alert-badge dash-num"
                    aria-hidden="true"
                  >
                    {cluster.totalOpenAlerts}
                  </span>
                )}
                {hasDutyOverlap && (
                  <span
                    className="dash-pin-guard-badge dash-num"
                    aria-hidden="true"
                  >
                    {cluster.totalGuardsOnDuty}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
);

GlobeCanvas3D.displayName = 'GlobeCanvas3D';

export default GlobeCanvas3D;
