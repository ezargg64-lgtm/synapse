"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { folderColor, safeHexColor, type GraphEdge, type GraphNode } from "./types";

export type GlowTrigger = {
  id: number;
  slug: string;
  color: string;
};

export type SynapsePerfStats = {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  framesSampled: number;
  nodeCount: number;
  edgeCount: number;
  tier: "high" | "low";
  dpr: number;
  renderer: string;
};

declare global {
  interface Window {
    __synapsePerf?: SynapsePerfStats;
    __synapse3DReady?: boolean;
  }
}

const MAX_NODES = 300;
const GLOW_DURATION_MS = 2000;
const PULSE_DURATION_MS = 1150;
const CAMERA_GLIDE_MS = 760;

type NodeLayout = GraphNode & {
  index: number;
  radius: number;
  x: number;
  y: number;
  z: number;
};

type EdgeLayout = {
  fromIdx: number;
  toIdx: number;
  fromSlug: string;
  toSlug: string;
  curve: THREE.QuadraticBezierCurve3;
  samples: THREE.Vector3[];
};

type ActiveGlow = {
  colorHex: string;
  color: THREE.Color;
  startedAt: number;
  sprite: THREE.Sprite;
  ring: THREE.Mesh;
};

type TravelingPulse = {
  edge: EdgeLayout;
  reverse: boolean;
  color: THREE.Color;
  startedAt: number;
  duration: number;
  sprite: THREE.Sprite;
  tail: THREE.Sprite;
};

type CameraGlide = {
  startTime: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
};

function easeOutCubic(t: number): number {
  const k = 1 - Math.max(0, Math.min(1, t));
  return 1 - k * k * k;
}

function nodeRadius(linksIn: number): number {
  return Math.min(1.45, 0.56 + Math.sqrt(Math.max(0, linksIn)) * 0.29);
}

/** Deterministic PRNG so graph layouts stay calm and reproducible across refreshes. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slugHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic 3D force-directed layout inside a calm, slightly wide
 * ellipsoidal brain silhouette. Reuses prior positions when notes update.
 */
function computeLayout3D(
  nodes: GraphNode[],
  edges: GraphEdge[],
  prevPositions: Map<string, THREE.Vector3>,
): { laidOut: NodeLayout[]; edgeLayouts: EdgeLayout[]; boundRadius: number } {
  const count = nodes.length;
  const spreadBase = count <= 24 ? 10.5 : Math.min(28, 9.5 + Math.sqrt(count) * 1.35);

  const posX = new Float64Array(count);
  const posY = new Float64Array(count);
  const posZ = new Float64Array(count);
  const velX = new Float64Array(count);
  const velY = new Float64Array(count);
  const velZ = new Float64Array(count);
  const radii = new Float64Array(count);
  const indexBySlug = new Map<string, number>();

  for (let i = 0; i < count; i += 1) {
    const n = nodes[i];
    indexBySlug.set(n.slug, i);
    radii[i] = nodeRadius(n.linksIn);
    const prev = prevPositions.get(n.slug);
    if (prev) {
      posX[i] = prev.x;
      posY[i] = prev.y;
      posZ[i] = prev.z;
    } else {
      // Fibonacci sphere base with subtle ellipsoidal & folder clustering bias
      const rng = mulberry32(slugHash(n.slug));
      const t = (i + 0.5) / Math.max(1, count);
      const phi = Math.acos(1 - 2 * t);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i + (rng() - 0.5) * 0.45;
      const radialFactor = n.linksIn >= 3 ? 0.42 + rng() * 0.25 : 0.68 + rng() * 0.34;
      const r = spreadBase * radialFactor;

      posX[i] = Math.sin(phi) * Math.cos(theta) * r * 1.32;
      posY[i] = Math.cos(phi) * r * 0.86;
      posZ[i] = Math.sin(phi) * Math.sin(theta) * r * 0.88;
    }
  }

  const edgePairs: Array<[number, number]> = [];
  for (const e of edges) {
    const a = indexBySlug.get(e.from);
    const b = indexBySlug.get(e.to);
    if (a !== undefined && b !== undefined && a !== b) {
      edgePairs.push([a, b]);
    }
  }

  const iterations = count <= 40 ? 180 : count <= 120 ? 120 : 85;
  const targetLen = count <= 24 ? 6.4 : 4.6;
  const charge = count <= 24 ? 26 : 16;

  for (let step = 0; step < iterations; step += 1) {
    const alpha = Math.pow(1 - step / iterations, 1.3) * 0.42 + 0.02;

    // Repulsion (pairwise O(n^2) capped at 300 nodes => fast <8ms one-shot)
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        let dx = posX[i] - posX[j];
        let dy = posY[i] - posY[j];
        let dz = posZ[i] - posZ[j];
        const distSq = dx * dx + dy * dy + dz * dz + 0.08;
        const dist = Math.sqrt(distSq);

        // Charge push + collision separation
        const minSep = radii[i] + radii[j] + (count <= 24 ? 2.6 : 1.15);
        let force = (charge * alpha) / distSq;
        if (dist < minSep) {
          force += (minSep - dist) * 0.35;
        }
        dx /= dist;
        dy /= dist;
        dz /= dist;
        velX[i] += dx * force;
        velY[i] += dy * force;
        velZ[i] += dz * force;
        velX[j] -= dx * force;
        velY[j] -= dy * force;
        velZ[j] -= dz * force;
      }
    }

    // Spring links
    for (let k = 0; k < edgePairs.length; k += 1) {
      const [a, b] = edgePairs[k];
      const dx = posX[b] - posX[a];
      const dy = posY[b] - posY[a];
      const dz = posZ[b] - posZ[a];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.001;
      const pull = (dist - targetLen) * 0.065 * alpha;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      const fz = (dz / dist) * pull;
      velX[a] += fx;
      velY[a] += fy;
      velZ[a] += fz;
      velX[b] -= fx;
      velY[b] -= fy;
      velZ[b] -= fz;
    }

    // Gentle ellipsoidal pull keeping silhouette balanced (wider X, flatter Y/Z)
    for (let i = 0; i < count; i += 1) {
      velX[i] -= posX[i] * 0.018 * alpha;
      velY[i] -= posY[i] * 0.036 * alpha;
      velZ[i] -= posZ[i] * 0.032 * alpha;

      // Damping
      velX[i] *= 0.62;
      velY[i] *= 0.62;
      velZ[i] *= 0.62;

      posX[i] += velX[i];
      posY[i] += velY[i];
      posZ[i] += velZ[i];
    }
  }

  // Re-center centroid cleanly at origin
  if (count > 0) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < count; i += 1) {
      cx += posX[i];
      cy += posY[i];
      cz += posZ[i];
    }
    cx /= count;
    cy /= count;
    cz /= count;
    for (let i = 0; i < count; i += 1) {
      posX[i] -= cx;
      posY[i] -= cy;
      posZ[i] -= cz;
    }
  }

  let maxR = 10;
  const laidOut: NodeLayout[] = nodes.map((n, i) => {
    const r = Math.hypot(posX[i], posY[i], posZ[i]) + radii[i];
    if (r > maxR) maxR = r;
    return {
      ...n,
      index: i,
      radius: radii[i],
      x: posX[i],
      y: posY[i],
      z: posZ[i],
    };
  });

  // Curved fiber links bowed slightly outward for organic neural look
  const sampleCount = count <= 45 ? 10 : 6;
  const edgeLayouts: EdgeLayout[] = [];
  for (let k = 0; k < edgePairs.length; k += 1) {
    const [a, b] = edgePairs[k];
    const start = new THREE.Vector3(laidOut[a].x, laidOut[a].y, laidOut[a].z);
    const end = new THREE.Vector3(laidOut[b].x, laidOut[b].y, laidOut[b].z);
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(end, start);
    const dist = dir.length() || 1;
    // Outward normal bow (deterministic per edge index)
    const up = Math.abs(dir.y / dist) > 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const perp = new THREE.Vector3().crossVectors(dir, up).normalize();
    const bow = Math.min(2.2, dist * 0.16) * (k % 2 === 0 ? 1 : -1);
    const ctrl = mid.clone().addScaledVector(perp, bow);
    const radialOut = mid.lengthSq() > 0.1 ? mid.clone().normalize() : new THREE.Vector3(0, 1, 0);
    ctrl.addScaledVector(radialOut, Math.min(1.4, dist * 0.08));

    const curve = new THREE.QuadraticBezierCurve3(start, ctrl, end);
    const samples = curve.getPoints(sampleCount);
    edgeLayouts.push({
      fromIdx: a,
      toIdx: b,
      fromSlug: laidOut[a].slug,
      toSlug: laidOut[b].slug,
      curve,
      samples,
    });
  }

  return { laidOut, edgeLayouts, boundRadius: maxR };
}

/** Procedural soft radial glow texture (selective bloom without full-screen FBO cost). */
function createGlowTexture(innerStop = "rgba(255,255,255,1)", midStop = "rgba(255,255,255,0.34)"): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, innerStop);
    grad.addColorStop(0.22, midStop);
    grad.addColorStop(0.56, "rgba(255,255,255,0.08)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function detectQualityTier(): "high" | "low" {
  if (typeof window === "undefined") return "high";
  const narrow = window.innerWidth < 640;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowMem = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4;
  const lowCpu = typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 4;
  return narrow || lowMem || lowCpu ? "low" : "high";
}

function defaultOverviewPose(boundRadius: number, width: number, height: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const aspect = Math.max(0.45, width / Math.max(1, height));
  const distFactor = aspect < 0.85 ? 3.85 : aspect < 1.2 ? 3.25 : 2.32;
  const dist = Math.max(24, Math.min(78, boundRadius * distFactor));
  // Slight right offset target on wide desktop leaves clean breathing room for the right glass drawer
  const targetX = width >= 1024 ? boundRadius * 0.16 : 0;
  return {
    pos: new THREE.Vector3(targetX * 0.6, boundRadius * 0.22, dist),
    target: new THREE.Vector3(targetX, 0, 0),
  };
}

export default function BrainGraph3D({
  nodes,
  edges,
  glowTriggers,
  selectedSlug,
  onSelectNode,
  resetSignal = 0,
  onWebGLError,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  glowTriggers: GlowTrigger[];
  selectedSlug: string | null;
  onSelectNode: (node: GraphNode | null) => void;
  resetSignal?: number;
  onWebGLError?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectNode);
  const onWebGLErrorRef = useRef(onWebGLError);
  const selectedSlugRef = useRef<string | null>(selectedSlug);

  useEffect(() => {
    onSelectRef.current = onSelectNode;
  }, [onSelectNode]);

  useEffect(() => {
    onWebGLErrorRef.current = onWebGLError;
  }, [onWebGLError]);

  useEffect(() => {
    selectedSlugRef.current = selectedSlug;
  }, [selectedSlug]);

  const [hoveredInfo, setHoveredInfo] = useState<{
    node: GraphNode;
    x: number;
    y: number;
    width: number;
  } | null>(null);
  const [webglReady, setWebglReady] = useState(false);

  const { visibleNodes, visibleEdges, hiddenByFolder } = useMemo(() => {
    const sorted = [...nodes].sort((a, b) => {
      if (b.linksIn !== a.linksIn) return b.linksIn - a.linksIn;
      return a.slug.localeCompare(b.slug);
    });
    const shown = sorted.slice(0, MAX_NODES);
    const hidden = sorted.slice(MAX_NODES);
    const shownSet = new Set(shown.map((n) => n.slug));
    const filteredEdges = edges.filter((e) => shownSet.has(e.from) && shownSet.has(e.to));

    const summary = new Map<string, number>();
    for (const n of hidden) {
      summary.set(n.folder, (summary.get(n.folder) ?? 0) + 1);
    }

    return {
      visibleNodes: shown,
      visibleEdges: filteredEdges,
      hiddenByFolder: [...summary.entries()].sort((a, b) => b[1] - a[1]),
    };
  }, [nodes, edges]);

  // Persistent refs shared across trigger / layout effects
  const prevPositionsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const seenTriggerIdsRef = useRef<Set<number>>(new Set());
  const triggerQueueRef = useRef<GlowTrigger[]>([]);
  const resetTriggerRef = useRef<number>(resetSignal);
  const apiRef = useRef<{
    focusSlug: (slug: string) => void;
    resetView: () => void;
    flushGlows: () => void;
  } | null>(null);

  // Queue incoming activity glows
  useEffect(() => {
    if (glowTriggers.length === 0) return;
    let added = false;
    for (const trig of glowTriggers) {
      if (seenTriggerIdsRef.current.has(trig.id)) continue;
      seenTriggerIdsRef.current.add(trig.id);
      triggerQueueRef.current.push(trig);
      added = true;
    }
    if (added) {
      apiRef.current?.flushGlows();
    }
  }, [glowTriggers]);

  // Camera glides smoothly when selection changes externally (e.g., mobile list tap or drawer close)
  useEffect(() => {
    if (selectedSlug) {
      apiRef.current?.focusSlug(selectedSlug);
    }
  }, [selectedSlug]);

  useEffect(() => {
    if (resetSignal !== resetTriggerRef.current) {
      resetTriggerRef.current = resetSignal;
      apiRef.current?.resetView();
    }
  }, [resetSignal]);

  // Core Three.js scene lifecycle
  useEffect(() => {
    const container = containerRef.current;
    const labelLayer = labelLayerRef.current;
    if (!container || !labelLayer) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      onWebGLErrorRef.current?.();
      return;
    }

    const tier = detectQualityTier();
    const maxDpr = tier === "high" ? 2 : 1.5;
    let width = Math.max(240, container.clientWidth || 640);
    let height = Math.max(280, container.clientHeight || 480);
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = "block h-full w-full touch-none outline-none";
    renderer.domElement.setAttribute("aria-label", "Synapse 3D brain graph");
    renderer.domElement.setAttribute("role", "img");

    container.appendChild(renderer.domElement);
    const readyTimer = window.setTimeout(() => setWebglReady(true), 0);

    // Reduced motion preference tracking
    const mqReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = mqReduced.matches;
    const onReducedChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        controls.autoRotate = false;
        glide = null;
      }
    };
    mqReduced.addEventListener("change", onReducedChange);

    // Scene & fog
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x061010, 0.011);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 220);

    // Layout computation
    const { laidOut, edgeLayouts, boundRadius } = computeLayout3D(
      visibleNodes,
      visibleEdges,
      prevPositionsRef.current,
    );
    prevPositionsRef.current = new Map(laidOut.map((n) => [n.slug, new THREE.Vector3(n.x, n.y, n.z)]));
    const nodeBySlug = new Map(laidOut.map((n) => [n.slug, n]));

    // Initial camera pose
    const overview = defaultOverviewPose(boundRadius, width, height);
    camera.position.copy(overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = Math.max(9, boundRadius * 0.65);
    controls.maxDistance = Math.max(58, boundRadius * 4.4);
    controls.minPolarAngle = 0.32;
    controls.maxPolarAngle = Math.PI - 0.32;
    controls.target.copy(overview.target);
    controls.autoRotate = false;
    controls.update();

    // Lighting — calm observatory studio rig
    const hemi = new THREE.HemisphereLight(0xa3e4dd, 0x071413, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xe0f8f5, 1.45);
    keyLight.position.set(18, 22, 26);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x24b3a7, 1.0);
    rimLight.position.set(-24, -12, -18);
    scene.add(rimLight);

    const warmAccentLight = new THREE.PointLight(0xf2aa31, 0.9, 80, 1.6);
    warmAccentLight.position.set(12, 8, 16);
    scene.add(warmAccentLight);

    // Subtle atmospheric world group (for calm idle rotation + breathing)
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    // Soft dust motes for quiet spatial depth
    const moteCount = tier === "high" ? 96 : 42;
    const motePositions = new Float32Array(moteCount * 3);
    const moteRng = mulberry32(9901);
    for (let i = 0; i < moteCount; i += 1) {
      const r = boundRadius * (1.15 + moteRng() * 1.4);
      const t = moteRng() * Math.PI * 2;
      const p = Math.acos(2 * moteRng() - 1);
      motePositions[i * 3] = Math.sin(p) * Math.cos(t) * r;
      motePositions[i * 3 + 1] = Math.cos(p) * r * 0.72;
      motePositions[i * 3 + 2] = Math.sin(p) * Math.sin(t) * r;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
    const glowTex = createGlowTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.38)");
    const softHaloTex = createGlowTexture("rgba(255,255,255,0.92)", "rgba(255,255,255,0.28)");
    const moteMat = new THREE.PointsMaterial({
      color: 0x7cb3ae,
      size: 0.42,
      map: softHaloTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    worldGroup.add(motes);

    // Instanced mineral-glass nodes
    const nodeCount = laidOut.length;
    const coreSegs = tier === "high" ? 20 : 12;
    const coreGeo = new THREE.SphereGeometry(1, coreSegs, Math.round(coreSegs * 0.75));
    const coreMat =
      tier === "high"
        ? new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            roughness: 0.24,
            metalness: 0.08,
            clearcoat: 0.75,
            clearcoatRoughness: 0.18,
            emissive: new THREE.Color(0x0b3633),
            emissiveIntensity: 0.45,
          })
        : new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.3,
            metalness: 0.1,
            emissive: new THREE.Color(0x0d3d39),
            emissiveIntensity: 0.5,
          });

    const coreInst = new THREE.InstancedMesh(coreGeo, coreMat, Math.max(1, nodeCount));
    coreInst.count = nodeCount;

    const shellGeo = new THREE.SphereGeometry(1.32, tier === "high" ? 16 : 10, tier === "high" ? 12 : 8);
    const shellMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shellInst = new THREE.InstancedMesh(shellGeo, shellMat, Math.max(1, nodeCount));
    shellInst.count = nodeCount;

    const baseColors: THREE.Color[] = laidOut.map((n) => new THREE.Color(folderColor(n.folder)));
    const dummy = new THREE.Object3D();
    for (let i = 0; i < nodeCount; i += 1) {
      const n = laidOut[i];
      dummy.position.set(n.x, n.y, n.z);
      dummy.scale.setScalar(n.radius);
      dummy.updateMatrix();
      coreInst.setMatrixAt(i, dummy.matrix);
      coreInst.setColorAt(i, baseColors[i]);
      shellInst.setMatrixAt(i, dummy.matrix);
      shellInst.setColorAt(i, baseColors[i]);
    }
    coreInst.instanceMatrix.needsUpdate = true;
    shellInst.instanceMatrix.needsUpdate = true;
    if (coreInst.instanceColor) coreInst.instanceColor.needsUpdate = true;
    if (shellInst.instanceColor) shellInst.instanceColor.needsUpdate = true;
    worldGroup.add(coreInst);
    worldGroup.add(shellInst);

    // Batched curved fiber wikilinks (single draw call!)
    const segCount = edgeLayouts.reduce((sum, e) => sum + (e.samples.length - 1), 0);
    const edgePosArr = new Float32Array(Math.max(1, segCount * 2 * 3));
    const edgeColArr = new Float32Array(Math.max(1, segCount * 2 * 3));
    const baseFiber = new THREE.Color(0x5d9691);
    const dimFiber = new THREE.Color(0x162d2b);
    const hiFiber = new THREE.Color(0x24b3a7);
    const amberFiber = new THREE.Color(0xf2aa31);

    let cursor = 0;
    const edgeRanges: Array<{ startVert: number; vertCount: number }> = [];
    for (const e of edgeLayouts) {
      const startVert = cursor / 3;
      for (let s = 0; s < e.samples.length - 1; s += 1) {
        const p0 = e.samples[s];
        const p1 = e.samples[s + 1];
        edgePosArr[cursor] = p0.x;
        edgePosArr[cursor + 1] = p0.y;
        edgePosArr[cursor + 2] = p0.z;
        edgeColArr[cursor] = baseFiber.r * 0.58;
        edgeColArr[cursor + 1] = baseFiber.g * 0.58;
        edgeColArr[cursor + 2] = baseFiber.b * 0.58;
        cursor += 3;

        edgePosArr[cursor] = p1.x;
        edgePosArr[cursor + 1] = p1.y;
        edgePosArr[cursor + 2] = p1.z;
        edgeColArr[cursor] = baseFiber.r * 0.58;
        edgeColArr[cursor + 1] = baseFiber.g * 0.58;
        edgeColArr[cursor + 2] = baseFiber.b * 0.58;
        cursor += 3;
      }
      edgeRanges.push({ startVert, vertCount: cursor / 3 - startVert });
    }

    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute("position", new THREE.BufferAttribute(edgePosArr, 3));
    const edgeColorAttr = new THREE.BufferAttribute(edgeColArr, 3);
    edgeGeo.setAttribute("color", edgeColorAttr);
    const edgeMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
    worldGroup.add(edgeLines);

    // Subtle selection / hover bloom sprite (reused)
    const focusHaloMat = new THREE.SpriteMaterial({
      map: softHaloTex,
      color: 0xf2aa31,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const focusHalo = new THREE.Sprite(focusHaloMat);
    worldGroup.add(focusHalo);

    // Active glow & pulse pools
    const effectsGroup = new THREE.Group();
    worldGroup.add(effectsGroup);
    const ringGeo = new THREE.RingGeometry(1.12, 1.26, 36);
    const activeGlows = new Map<string, ActiveGlow>();
    const travelingPulses: TravelingPulse[] = [];

    // Adjacency lookup for fast hover highlighting & traveling pulse spawning
    const edgesBySlug = new Map<string, EdgeLayout[]>();
    const neighborsBySlug = new Map<string, Set<string>>();
    for (const e of edgeLayouts) {
      if (!edgesBySlug.has(e.fromSlug)) edgesBySlug.set(e.fromSlug, []);
      if (!edgesBySlug.has(e.toSlug)) edgesBySlug.set(e.toSlug, []);
      edgesBySlug.get(e.fromSlug)!.push(e);
      edgesBySlug.get(e.toSlug)!.push(e);

      if (!neighborsBySlug.has(e.fromSlug)) neighborsBySlug.set(e.fromSlug, new Set());
      if (!neighborsBySlug.has(e.toSlug)) neighborsBySlug.set(e.toSlug, new Set());
      neighborsBySlug.get(e.fromSlug)!.add(e.toSlug);
      neighborsBySlug.get(e.toSlug)!.add(e.fromSlug);
    }

    // Create pooled DOM label elements for top hubs + active/selected/hovered nodes
    labelLayer.innerHTML = "";
    const labelEls = laidOut.map((n) => {
      const el = document.createElement("div");
      el.className =
        "pointer-events-none absolute left-0 top-0 max-w-[170px] truncate rounded-full px-2 py-0.5 text-[11px] font-medium tracking-tight text-white will-change-transform transition-opacity duration-200";
      el.style.opacity = "0";
      el.style.background = "rgba(5, 16, 15, 0.72)";
      el.style.border = "1px solid rgba(124, 179, 174, 0.28)";
      el.style.textShadow = "0 1px 6px rgba(0, 0, 0, 0.7)";
      el.textContent = n.title;
      labelLayer.appendChild(el);
      return el;
    });

    // Interaction state
    let hoveredIdx: number | null = null;
    let userHasInteracted = false;
    let idleYaw = 0;
    let glide: CameraGlide | null = null;
    let pointerDownPos: { x: number; y: number } | null = null;
    let lastFrameTime = performance.now();
    const frameTimes: number[] = [];
    let rafId: number | null = null;
    let disposed = false;

    const spawnGlow = (slug: string, hexColor: string, now: number) => {
      const node = nodeBySlug.get(slug);
      if (!node) return;
      const safe = safeHexColor(hexColor, "#F2AA31");
      const col = new THREE.Color(safe);

      const existing = activeGlows.get(slug);
      if (existing) {
        existing.colorHex = safe;
        existing.color.copy(col);
        existing.startedAt = now;
        (existing.sprite.material as THREE.SpriteMaterial).color.copy(col);
        (existing.ring.material as THREE.MeshBasicMaterial).color.copy(col);
      } else {
        const spMat = new THREE.SpriteMaterial({
          map: glowTex,
          color: col,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(spMat);
        sprite.position.set(node.x, node.y, node.z);
        sprite.scale.setScalar(node.radius * 5.2);
        effectsGroup.add(sprite);

        const rMat = new THREE.MeshBasicMaterial({
          color: col,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, rMat);
        ring.position.set(node.x, node.y, node.z);
        ring.scale.setScalar(node.radius);
        effectsGroup.add(ring);

        activeGlows.set(slug, { colorHex: safe, color: col, startedAt: now, sprite, ring });
      }

      // Spawn traveling light pulses along connected wikilinks (skip under reduced motion)
      if (!reducedMotion) {
        const incident = edgesBySlug.get(slug) ?? [];
        const maxPulses = Math.min(incident.length, 10);
        for (let i = 0; i < maxPulses; i += 1) {
          if (travelingPulses.length > 48) break;
          const e = incident[i];
          const pMat = new THREE.SpriteMaterial({
            map: glowTex,
            color: col.clone().lerp(new THREE.Color(0xffffff), 0.35),
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const sp = new THREE.Sprite(pMat);
          sp.scale.setScalar(1.35);
          effectsGroup.add(sp);

          const tMat = new THREE.SpriteMaterial({
            map: softHaloTex,
            color: col,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const tail = new THREE.Sprite(tMat);
          tail.scale.setScalar(2.4);
          effectsGroup.add(tail);

          travelingPulses.push({
            edge: e,
            reverse: e.toSlug === slug,
            color: col.clone(),
            startedAt: now + i * 40,
            duration: PULSE_DURATION_MS + (i % 3) * 80,
            sprite: sp,
            tail,
          });
        }
      }
    };

    const flushGlows = () => {
      if (triggerQueueRef.current.length === 0) return;
      const now = performance.now();
      while (triggerQueueRef.current.length > 0) {
        const item = triggerQueueRef.current.shift()!;
        spawnGlow(item.slug, item.color, now);
      }
    };

    const startGlide = (toPos: THREE.Vector3, toTarget: THREE.Vector3, duration = CAMERA_GLIDE_MS) => {
      if (reducedMotion) {
        glide = null;
        camera.position.copy(toPos);
        controls.target.copy(toTarget);
        controls.update();
        return;
      }
      glide = {
        startTime: performance.now(),
        duration,
        fromPos: camera.position.clone(),
        toPos: toPos.clone(),
        fromTarget: controls.target.clone(),
        toTarget: toTarget.clone(),
      };
    };

    const focusSlug = (slug: string) => {
      const node = nodeBySlug.get(slug);
      if (!node) return;
      userHasInteracted = true;
      const nodeWorld = new THREE.Vector3(node.x, node.y, node.z);
      if (Math.abs(idleYaw) > 0.0001) {
        nodeWorld.applyAxisAngle(new THREE.Vector3(0, 1, 0), idleYaw);
      }
      const dir = camera.position.clone().sub(controls.target).normalize();
      if (dir.lengthSq() < 0.01) dir.set(0, 0.15, 1).normalize();
      const focusDist = Math.max(10.5, node.radius * 9.5);
      // Slight lateral offset on wide screens so the note drawer doesn't cover the focused node
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
      const targetOffset = width >= 1024 ? right.multiplyScalar(-1.6) : new THREE.Vector3();
      const toTarget = nodeWorld.clone().add(targetOffset);
      const toPos = toTarget.clone().addScaledVector(dir, focusDist);
      startGlide(toPos, toTarget, CAMERA_GLIDE_MS);
    };

    const resetView = () => {
      const pose = defaultOverviewPose(boundRadius, width, height);
      startGlide(pose.pos, pose.target, CAMERA_GLIDE_MS);
    };

    apiRef.current = { focusSlug, resetView, flushGlows };

    // Apply any glows queued before mount completed
    flushGlows();

    // If a node is already selected on initial render, frame it
    if (selectedSlugRef.current) {
      focusSlug(selectedSlugRef.current);
    }

    // Stop auto-orbit & cancel glides immediately when user grabs controls
    const onControlStart = () => {
      userHasInteracted = true;
      glide = null;
    };
    controls.addEventListener("start", onControlStart);

    // Raycaster for crisp hover & click
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const hitTestNode = (clientX: number, clientY: number): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(coreInst, false);
      if (hits.length > 0 && typeof hits[0].instanceId === "number") {
        return hits[0].instanceId;
      }
      // Generous fallback pick for mobile touch accuracy
      const shellHits = raycaster.intersectObject(shellInst, false);
      if (shellHits.length > 0 && typeof shellHits[0].instanceId === "number") {
        return shellHits[0].instanceId;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (pointerDownPos) {
        if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
          userHasInteracted = true;
        }
      }
      const hit = hitTestNode(e.clientX, e.clientY);
      hoveredIdx = hit;
      renderer.domElement.style.cursor = hit !== null ? "pointer" : "grab";
      const rect = renderer.domElement.getBoundingClientRect();
      if (hit !== null && laidOut[hit]) {
        setHoveredInfo({
          node: laidOut[hit],
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          width: rect.width,
        });
      } else {
        setHoveredInfo((cur) => (cur ? null : cur));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDownPos) return;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (moved > 6) return;

      const hit = hitTestNode(e.clientX, e.clientY);
      if (hit !== null && laidOut[hit]) {
        const picked = laidOut[hit];
        spawnGlow(picked.slug, "#F2AA31", performance.now());
        onSelectRef.current(picked);
        focusSlug(picked.slug);
      }
    };

    const onPointerLeave = () => {
      hoveredIdx = null;
      pointerDownPos = null;
      setHoveredInfo(null);
      renderer.domElement.style.cursor = "grab";
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (e.key === "r" || e.key === "R") {
        resetView();
      } else if (e.key === "Escape") {
        onSelectRef.current(null);
        resetView();
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("keydown", onKeyDown);

    // ResizeObserver
    const ro = new ResizeObserver(() => {
      const rect = container.getBoundingClientRect();
      width = Math.max(240, rect.width);
      height = Math.max(280, rect.height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.setSize(width, height, false);
    });
    ro.observe(container);

    // Reusable scratch vectors for zero-GC animation loop
    const tmpColor = new THREE.Color();
    const whiteColor = new THREE.Color(0xffffff);
    const tmpVec = new THREE.Vector3();
    const labelRects: Array<{ l: number; t: number; r: number; b: number }> = [];

    const updateFrame = (now: number) => {
      const dtMs = Math.min(100, Math.max(1, now - lastFrameTime));
      lastFrameTime = now;

      frameTimes.push(dtMs);
      if (frameTimes.length > 90) frameTimes.shift();
      if (frameTimes.length >= 5 && frameTimes.length % 5 === 0) {
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        const sorted = [...frameTimes].sort((a, b) => a - b);
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
        const gl = renderer.getContext();
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "WebGL2";
        window.__synapsePerf = {
          fps: Math.round((1000 / Math.max(avg, 0.1)) * 10) / 10,
          avgFrameMs: Math.round(avg * 100) / 100,
          p95FrameMs: Math.round(p95 * 100) / 100,
          framesSampled: frameTimes.length,
          nodeCount,
          edgeCount: edgeLayouts.length,
          tier,
          dpr: renderer.getPixelRatio(),
          renderer: gpuName,
        };
      }

      // Calm idle breathing & slow yaw (halts permanently on user interaction or reduced motion)
      if (!reducedMotion) {
        if (!userHasInteracted) {
          idleYaw += dtMs * 0.000048; // ~0.048 rad/s ultra calm
          worldGroup.rotation.y = idleYaw;
        }
        const breath = 1 + Math.sin(now * 0.0011) * 0.009;
        worldGroup.scale.setScalar(breath);
      } else {
        worldGroup.scale.setScalar(1);
      }

      // Smooth camera glide (ease-out)
      if (glide) {
        const t = (now - glide.startTime) / glide.duration;
        if (t >= 1) {
          camera.position.copy(glide.toPos);
          controls.target.copy(glide.toTarget);
          glide = null;
        } else {
          const e = easeOutCubic(t);
          camera.position.lerpVectors(glide.fromPos, glide.toPos, e);
          controls.target.lerpVectors(glide.fromTarget, glide.toTarget, e);
        }
      }
      controls.update();

      // Update active glow halos & expanding rings (2s ease-out fade)
      const glowingEdges = new Map<string, THREE.Color>();
      for (const [slug, glow] of activeGlows.entries()) {
        const elapsed = now - glow.startedAt;
        if (elapsed >= GLOW_DURATION_MS) {
          effectsGroup.remove(glow.sprite);
          effectsGroup.remove(glow.ring);
          (glow.sprite.material as THREE.SpriteMaterial).dispose();
          (glow.ring.material as THREE.MeshBasicMaterial).dispose();
          activeGlows.delete(slug);
          continue;
        }
        const n = nodeBySlug.get(slug);
        if (!n) continue;
        const p = elapsed / GLOW_DURATION_MS;
        const eased = easeOutCubic(p);
        const fade = 1 - eased;

        glow.sprite.scale.setScalar(n.radius * (3.6 + eased * 3.8));
        (glow.sprite.material as THREE.SpriteMaterial).opacity = 0.88 * fade;

        glow.ring.lookAt(camera.position);
        glow.ring.scale.setScalar(n.radius * (1.15 + eased * 2.15));
        (glow.ring.material as THREE.MeshBasicMaterial).opacity = reducedMotion ? 0.45 * fade : 0.78 * fade;
        glowingEdges.set(slug, glow.color);
      }

      // Update traveling pulse packets along curved fibers (900-1400ms)
      for (let i = travelingPulses.length - 1; i >= 0; i -= 1) {
        const pulse = travelingPulses[i];
        const elapsed = now - pulse.startedAt;
        if (elapsed < 0) {
          pulse.sprite.visible = false;
          pulse.tail.visible = false;
          continue;
        }
        if (elapsed >= pulse.duration) {
          effectsGroup.remove(pulse.sprite);
          effectsGroup.remove(pulse.tail);
          (pulse.sprite.material as THREE.SpriteMaterial).dispose();
          (pulse.tail.material as THREE.SpriteMaterial).dispose();
          travelingPulses.splice(i, 1);
          continue;
        }
        pulse.sprite.visible = true;
        pulse.tail.visible = true;
        const rawT = elapsed / pulse.duration;
        const eased = easeOutCubic(rawT);
        const u = pulse.reverse ? 1 - eased : eased;
        const uTail = pulse.reverse ? Math.min(1, u + 0.12) : Math.max(0, u - 0.12);
        const alpha = Math.sin(rawT * Math.PI);

        pulse.edge.curve.getPoint(u, pulse.sprite.position);
        pulse.edge.curve.getPoint(uTail, pulse.tail.position);
        (pulse.sprite.material as THREE.SpriteMaterial).opacity = 0.95 * alpha;
        (pulse.tail.material as THREE.SpriteMaterial).opacity = 0.55 * alpha;
      }

      // Highlight selected / hovered node halo
      const selSlug = selectedSlugRef.current;
      const activeSlug = hoveredIdx !== null ? laidOut[hoveredIdx]?.slug ?? null : selSlug;
      const neighbors = activeSlug ? neighborsBySlug.get(activeSlug) ?? new Set<string>() : null;

      if (activeSlug && nodeBySlug.has(activeSlug)) {
        const an = nodeBySlug.get(activeSlug)!;
        focusHalo.position.set(an.x, an.y, an.z);
        focusHalo.scale.setScalar(an.radius * 4.4);
        focusHaloMat.color.set(selSlug === activeSlug ? 0xf2aa31 : 0x24b3a7);
        focusHaloMat.opacity = 0.62;
      } else {
        focusHaloMat.opacity = 0;
      }

      // Update instanced node colors & subtle active scale
      for (let i = 0; i < nodeCount; i += 1) {
        const n = laidOut[i];
        const glow = activeGlows.get(n.slug);
        const isFocus = activeSlug === n.slug;
        const isNeighbor = neighbors ? neighbors.has(n.slug) : false;
        const isDimmed = activeSlug !== null && !isFocus && !isNeighbor && !glow;

        tmpColor.copy(baseColors[i]);
        let scaleBoost = 1;

        if (glow) {
          const fade = 1 - easeOutCubic((now - glow.startedAt) / GLOW_DURATION_MS);
          tmpColor.lerp(glow.color, 0.72 * fade + 0.2).lerp(whiteColor, 0.24 * fade);
          scaleBoost = 1 + (reducedMotion ? 0.1 : 0.26 * fade);
        } else if (isFocus) {
          tmpColor.lerp(selSlug === n.slug ? amberFiber : whiteColor, 0.32);
          scaleBoost = 1.18;
        } else if (isDimmed) {
          tmpColor.multiplyScalar(0.32);
        }

        coreInst.setColorAt(i, tmpColor);
        shellInst.setColorAt(i, tmpColor);

        dummy.position.set(n.x, n.y, n.z);
        dummy.scale.setScalar(n.radius * scaleBoost);
        dummy.updateMatrix();
        coreInst.setMatrixAt(i, dummy.matrix);
        shellInst.setMatrixAt(i, dummy.matrix);
      }
      if (coreInst.instanceColor) coreInst.instanceColor.needsUpdate = true;
      if (shellInst.instanceColor) shellInst.instanceColor.needsUpdate = true;
      coreInst.instanceMatrix.needsUpdate = true;
      shellInst.instanceMatrix.needsUpdate = true;

      // Update edge vertex colors (highlight active, hover, or reduced-motion pulse)
      const colArray = edgeColorAttr.array as Float32Array;
      for (let k = 0; k < edgeLayouts.length; k += 1) {
        const e = edgeLayouts[k];
        const range = edgeRanges[k];
        const gFrom = glowingEdges.get(e.fromSlug);
        const gTo = glowingEdges.get(e.toSlug);
        const isIncidentFocus = activeSlug !== null && (e.fromSlug === activeSlug || e.toSlug === activeSlug);

        if (gFrom || gTo) {
          tmpColor.copy(gFrom ?? gTo!).multiplyScalar(reducedMotion ? 1.1 : 0.92);
        } else if (isIncidentFocus) {
          tmpColor.copy(selSlug === e.fromSlug || selSlug === e.toSlug ? amberFiber : hiFiber).multiplyScalar(0.95);
        } else if (activeSlug !== null) {
          tmpColor.copy(dimFiber);
        } else {
          tmpColor.copy(baseFiber).multiplyScalar(0.58);
        }

        for (let v = range.startVert; v < range.startVert + range.vertCount; v += 1) {
          const idx = v * 3;
          colArray[idx] = tmpColor.r;
          colArray[idx + 1] = tmpColor.g;
          colArray[idx + 2] = tmpColor.b;
        }
      }
      edgeColorAttr.needsUpdate = true;

      // Render frame
      renderer.render(scene, camera);

      // Smart non-overlapping screen-space labels (major hubs + active/selected/hovered)
      labelRects.length = 0;
      const isMobile = width < 480;
      const maxAutoHubs = isMobile ? 3 : 6;
      const worldMatrix = worldGroup.matrixWorld;

      const labelOrder = laidOut
        .map((n, i) => ({ n, i, prio: (selSlug === n.slug ? 1000 : 0) + (hoveredIdx === i ? 900 : 0) + (activeGlows.has(n.slug) ? 800 : 0) + n.linksIn }))
        .sort((a, b) => b.prio - a.prio);

      let autoCount = 0;
      for (const item of labelOrder) {
        const el = labelEls[item.i];
        const forced = selSlug === item.n.slug || hoveredIdx === item.i || activeGlows.has(item.n.slug);
        if (!forced && (autoCount >= maxAutoHubs || (isMobile && item.n.linksIn < 1))) {
          el.style.opacity = "0";
          continue;
        }

        tmpVec.set(item.n.x, item.n.y + item.n.radius + 0.55, item.n.z).applyMatrix4(worldMatrix);
        tmpVec.project(camera);
        if (tmpVec.z > 1 || tmpVec.z < -1) {
          el.style.opacity = "0";
          continue;
        }

        const sx = (tmpVec.x * 0.5 + 0.5) * width;
        const sy = (-tmpVec.y * 0.5 + 0.5) * height;
        const estW = Math.min(isMobile ? 132 : 170, item.n.title.length * 6.8 + 18);
        const estH = 24;
        const left = sx - estW / 2;
        const top = sy - estH;
        const rect = { l: left - 6, t: top - 4, r: left + estW + 6, b: top + estH + 4 };

        // Keep labels inside safe stage bounds & prevent overlaps
        const outOfBounds = rect.l < 8 || rect.r > width - (width >= 1024 ? 336 : 8) || rect.t < 64 || rect.b > height - 48;
        const overlaps = labelRects.some((r) => !(rect.r < r.l || rect.l > r.r || rect.b < r.t || rect.t > r.b));

        if (!forced && (outOfBounds || overlaps)) {
          el.style.opacity = "0";
          continue;
        }
        if (forced && overlaps) {
          // Always allow selected/hovered label unless directly stacked identically
        }

        labelRects.push(rect);
        if (!forced) autoCount += 1;

        const cx = Math.round(Math.max(estW / 2 + 8, Math.min(width - estW / 2 - 8, sx)));
        const cy = Math.round(Math.max(64 + estH, Math.min(height - 12, sy)));
        el.style.maxWidth = isMobile ? "136px" : "176px";
        el.style.transform = `translate3d(${cx}px, ${cy}px, 0) translate(-50%, -100%)`;
        el.style.opacity = forced ? "1" : "0.9";
        el.style.borderColor =
          selSlug === item.n.slug || activeGlows.has(item.n.slug)
            ? "rgba(242, 170, 49, 0.75)"
            : "rgba(124, 179, 174, 0.30)";
        el.style.color = selSlug === item.n.slug ? "#F2AA31" : "#FFFFFF";
      }
    };

    const loop = (now: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(loop);
      if (document.hidden) return;
      updateFrame(now);
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        lastFrameTime = performance.now();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    window.__synapse3DReady = true;
    lastFrameTime = performance.now();
    updateFrame(lastFrameTime);
    rafId = window.requestAnimationFrame(loop);

    return () => {
      disposed = true;
      window.clearTimeout(readyTimer);
      window.__synapse3DReady = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      apiRef.current = null;
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      mqReduced.removeEventListener("change", onReducedChange);
      controls.removeEventListener("start", onControlStart);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("keydown", onKeyDown);
      controls.dispose();

      // Dispose GPU resources
      moteGeo.dispose();
      moteMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      shellGeo.dispose();
      shellMat.dispose();
      edgeGeo.dispose();
      edgeMat.dispose();
      ringGeo.dispose();
      focusHaloMat.dispose();
      glowTex.dispose();
      softHaloTex.dispose();
      activeGlows.forEach((g) => {
        (g.sprite.material as THREE.SpriteMaterial).dispose();
        (g.ring.material as THREE.MeshBasicMaterial).dispose();
      });
      travelingPulses.forEach((p) => {
        (p.sprite.material as THREE.SpriteMaterial).dispose();
        (p.tail.material as THREE.SpriteMaterial).dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      labelLayer.innerHTML = "";
    };
  }, [visibleNodes, visibleEdges]);

  const tooltipStyle = useMemo(() => {
    if (!hoveredInfo) return undefined;
    const maxW = 210;
    const left = Math.max(12, Math.min(hoveredInfo.width - maxW - 12, hoveredInfo.x + 14));
    const top = Math.max(68, hoveredInfo.y - 62);
    return { left, top };
  }, [hoveredInfo]);

  return (
    <div className="relative h-full w-full overflow-hidden select-none bg-transparent">
      <div ref={containerRef} className="absolute inset-0" />
      <div ref={labelLayerRef} className="pointer-events-none absolute inset-0 overflow-hidden" />

      {!webglReady && visibleNodes.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-2.5 rounded-full border border-light/25 bg-black/50 px-4 py-2 text-xs text-white backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
            Initializing 3D brain…
          </div>
        </div>
      )}

      {visibleNodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center">
          <div className="max-w-xs rounded-2xl border border-light/25 bg-[#071918]/85 px-5 py-4 text-white backdrop-blur-md">
            <p className="text-sm font-semibold">No notes in the brain yet</p>
            <p className="mt-1 text-xs text-white/75">
              Connect an agent via MCP and write a note to light up the graph.
            </p>
          </div>
        </div>
      )}

      {hoveredInfo && tooltipStyle && (
        <div
          style={tooltipStyle}
          className="pointer-events-none absolute z-20 max-w-[210px] rounded-xl border border-light/35 bg-[#061514]/92 px-3 py-2 text-white shadow-xl backdrop-blur-md synapse-fade-in"
        >
          <p className="truncate text-xs font-semibold leading-snug">{hoveredInfo.node.title}</p>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-white/75">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: folderColor(hoveredInfo.node.folder) }}
            />
            <span className="capitalize">{hoveredInfo.node.folder}</span>
            <span aria-hidden="true">·</span>
            <span>
              {hoveredInfo.node.linksIn} {hoveredInfo.node.linksIn === 1 ? "link" : "links"} in
            </span>
          </div>
        </div>
      )}

      {hiddenByFolder.length > 0 && (
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap gap-1.5">
          <span className="rounded-lg bg-[#061514]/85 px-2.5 py-1 text-[11px] text-white backdrop-blur-md">
            Showing top {MAX_NODES} of {nodes.length} notes
          </span>
          {hiddenByFolder.map(([folder, count]) => (
            <span
              key={folder}
              className="rounded-lg bg-light px-2.5 py-1 text-[11px] font-medium text-ink"
            >
              +{count} {folder}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
