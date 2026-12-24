"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { folderColor, safeHexColor, type GraphEdge, type GraphNode } from "./types";
import {
  hashStr,
  notePoint,
  regionAnchors,
  regionSpread,
  sampleShell,
  type Vec3,
} from "@/lib/brain/shape";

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
const CAMERA_GLIDE_MS = 820;
const MAX_SPARKS = 48;

/* ----------------------------------------------------------------- shaders */

const NOTE_VS = /* glsl */ `
attribute vec3 aColor; attribute float aSize; attribute float aFlare;
attribute float aDim; attribute float aPhase;
uniform float uTime; uniform float uScale;
varying vec3 vColor; varying float vAlpha; varying float vFlare;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float tw = 0.86 + 0.14 * sin(uTime * 1.6 + aPhase);
  float s = aSize * (1.0 + aFlare * 2.6) * mix(1.0, 0.5, aDim) * tw;
  gl_PointSize = clamp(s * uScale / -mv.z, 0.0, 128.0);
  gl_Position = projectionMatrix * mv;
  vColor = mix(aColor, vec3(1.0), clamp(aFlare * 0.6, 0.0, 0.8));
  vAlpha = mix(1.0, 0.08, aDim);
  vFlare = aFlare;
}`;

const NOTE_FS = /* glsl */ `
varying vec3 vColor; varying float vAlpha; varying float vFlare;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.38, 0.0, d);
  float halo = pow(1.0 - d, 2.4) * (0.42 + vFlare * 0.9);
  gl_FragColor = vec4(vColor * (core * 1.3 + halo), (core + halo) * vAlpha);
}`;

const SHELL_VS = /* glsl */ `
attribute float aShade;
uniform float uTime; uniform float uScale; uniform float uSize; uniform float uFade;
uniform vec3 uColA; uniform vec3 uColB;
varying float vA; varying vec3 vC;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vec3 v = normalize(-mv.xyz);
  float rim = 1.0 - abs(dot(n, v));
  float wave = 0.5 + 0.5 * sin(position.z * 5.0 - uTime * 0.9 + position.y * 2.0);
  vA = (0.16 + pow(rim, 2.6) * 0.62) * aShade * aShade * aShade * (0.78 + 0.44 * wave) * uFade;
  vC = mix(uColA, uColB, clamp(position.y * 0.8 + 0.5 + position.z * 0.2, 0.0, 1.0));
  gl_PointSize = clamp(uSize * uScale / -mv.z, 1.0, 7.0);
  gl_Position = projectionMatrix * mv;
}`;

const SHELL_FS = /* glsl */ `
varying float vA; varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(vC, vA * smoothstep(1.0, 0.1, d));
}`;

const LINE_VS = /* glsl */ `
attribute vec3 aColor; attribute float aAlpha;
varying vec3 vColor; varying float vAlpha;
void main() {
  vColor = aColor; vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const LINE_FS = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor; varying float vAlpha;
void main() { gl_FragColor = vec4(vColor, vAlpha * uOpacity); }`;

const SPARK_VS = /* glsl */ `
attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
uniform float uScale;
varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / -mv.z, 0.0, 128.0);
  gl_Position = projectionMatrix * mv;
  vColor = aColor; vAlpha = aAlpha;
}`;

const SPARK_FS = /* glsl */ `
varying vec3 vColor; varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.3, 0.0, d);
  float halo = pow(1.0 - d, 2.0) * 0.6;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), core * 0.7) * (core + halo), (core + halo) * vAlpha);
}`;

/* --------------------------------------------------------------- utilities */

function easeOutCubic(t: number): number {
  const k = 1 - Math.max(0, Math.min(1, t));
  return 1 - k * k * k;
}

function pairRand(lo: number, hi: number, k: number): number {
  let h =
    (Math.imul(lo + 1, 0x9e3779b1) ^ Math.imul(hi + 7, 0x85ebca77) ^ Math.imul(k + 3, 0xc2b2ae3d)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * S-shaped cubic sagging toward the brain core, so a link reads as a fibre
 * rather than a straight wire. `(b, a, 1 - t)` is the same point.
 */
function nervePoint(
  pos: Float32Array,
  aIn: number,
  bIn: number,
  tIn: number,
  out: Float32Array,
  o: number,
): void {
  let a = aIn;
  let b = bIn;
  let t = tIn;
  if (a > b) {
    const tmp = a;
    a = b;
    b = tmp;
    t = 1 - t;
  }
  const ax = pos[a * 3];
  const ay = pos[a * 3 + 1];
  const az = pos[a * 3 + 2];
  const dx = pos[b * 3] - ax;
  const dy = pos[b * 3 + 1] - ay;
  const dz = pos[b * 3 + 2] - az;
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  let ux = -dz;
  let uy = 0;
  let uz = dx;
  if (Math.abs(dy) > 0.9 * len) {
    ux = 0;
    uy = dz;
    uz = -dy;
  }
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  let wx = (dy * uz - dz * uy) / len;
  let wy = (dz * ux - dx * uz) / len;
  let wz = (dx * uy - dy * ux) / len;
  const th = pairRand(a, b, 0) * Math.PI * 2;
  const bend = len * (0.12 + 0.16 * pairRand(a, b, 1));
  const ex = ux * Math.cos(th) + wx * Math.sin(th);
  const ey = uy * Math.cos(th) + wy * Math.sin(th);
  const ez = uz * Math.cos(th) + wz * Math.sin(th);
  const s2 = pairRand(a, b, 2) < 0.65 ? -0.8 : 0.9;
  const sag = 0.86;
  const c1x = (ax + dx / 3) * sag + ex * bend;
  const c1y = (ay + dy / 3) * sag + ey * bend;
  const c1z = (az + dz / 3) * sag + ez * bend;
  const c2x = (ax + (dx * 2) / 3) * sag + ex * bend * s2;
  const c2y = (ay + (dy * 2) / 3) * sag + ey * bend * s2;
  const c2z = (az + (dz * 2) / 3) * sag + ez * bend * s2;
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  const wob =
    Math.sin(t * Math.PI * (3 + 2 * pairRand(a, b, 3)) + th) * Math.sin(Math.PI * t) * len * 0.035;
  wx *= wob;
  wy *= wob;
  wz *= wob;
  out[o] = b0 * ax + b1 * c1x + b2 * c2x + b3 * (ax + dx) + wx;
  out[o + 1] = b0 * ay + b1 * c1y + b2 * c2y + b3 * (ay + dy) + wy;
  out[o + 2] = b0 * az + b1 * c1z + b2 * c2z + b3 * (az + dz) + wz;
}

function noteSize(linksIn: number): number {
  return 0.017 + Math.min(1.1, Math.sqrt(Math.max(0, linksIn)) * 0.0072);
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.14, 0.7, 0.65];
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/* ------------------------------------------------------------------ layout */

type Layout = {
  nodes: GraphNode[];
  pos: Float32Array;
  links: Array<[number, number]>;
  indexBySlug: Map<string, number>;
};

function buildLayout(allNodes: GraphNode[], allEdges: GraphEdge[]): Layout {
  const sorted = [...allNodes].sort((a, b) => {
    if (b.linksIn !== a.linksIn) return b.linksIn - a.linksIn;
    return a.slug.localeCompare(b.slug);
  });
  const nodes = sorted.slice(0, MAX_NODES);
  const indexBySlug = new Map<string, number>();
  nodes.forEach((n, i) => indexBySlug.set(n.slug, i));

  // One anatomical anchor per folder so notes cluster like functional regions.
  const folders = [...new Set(nodes.map((n) => n.folder))].sort();
  const anchors = regionAnchors(folders.length);
  const anchorByFolder = new Map<string, Vec3>();
  folders.forEach((f, i) => anchorByFolder.set(f, anchors[i] ?? [0, 0, 0]));

  const perFolder = new Map<string, number>();
  for (const n of nodes) perFolder.set(n.folder, (perFolder.get(n.folder) ?? 0) + 1);

  const pos = new Float32Array(nodes.length * 3);
  nodes.forEach((n, i) => {
    const anchor = anchorByFolder.get(n.folder) ?? ([0, 0, 0] as Vec3);
    const spread = regionSpread(perFolder.get(n.folder) ?? 1, folders.length);
    pos.set(notePoint(n.slug, anchor, spread), i * 3);
  });

  const links: Array<[number, number]> = [];
  for (const e of allEdges) {
    const a = indexBySlug.get(e.from);
    const b = indexBySlug.get(e.to);
    if (a !== undefined && b !== undefined && a !== b) links.push([a, b]);
  }

  return { nodes, pos, links, indexBySlug };
}

type Spark = {
  a: number;
  b: number;
  t: number;
  dur: number;
  delay: number;
  rgb: [number, number, number];
};

/* --------------------------------------------------------------- component */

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
  const glowQueueRef = useRef<GlowTrigger[]>([]);
  const seenGlowIdsRef = useRef<Set<number>>(new Set());
  const resetRef = useRef(resetSignal);
  const apiRef = useRef<{ resetView: () => void; focusSlug: (slug: string) => void } | null>(null);

  const [hovered, setHovered] = useState<{ node: GraphNode; x: number; y: number; w: number } | null>(
    null,
  );
  const [ready, setReady] = useState(false);

  const layout = useMemo(() => buildLayout(nodes, edges), [nodes, edges]);

  useEffect(() => {
    onSelectRef.current = onSelectNode;
  }, [onSelectNode]);

  useEffect(() => {
    onWebGLErrorRef.current = onWebGLError;
  }, [onWebGLError]);

  useEffect(() => {
    selectedSlugRef.current = selectedSlug;
    if (selectedSlug) apiRef.current?.focusSlug(selectedSlug);
  }, [selectedSlug]);

  useEffect(() => {
    for (const t of glowTriggers) {
      if (seenGlowIdsRef.current.has(t.id)) continue;
      seenGlowIdsRef.current.add(t.id);
      glowQueueRef.current.push(t);
    }
  }, [glowTriggers]);

  useEffect(() => {
    if (resetSignal !== resetRef.current) {
      resetRef.current = resetSignal;
      apiRef.current?.resetView();
    }
  }, [resetSignal]);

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

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = Math.max(240, container.clientWidth || 640);
    let height = Math.max(280, container.clientHeight || 480);

    renderer.setPixelRatio(maxDpr);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.className = "block h-full w-full touch-none outline-none";
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute("aria-label", "Synapse 3D holographic brain graph");
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 100);

    const homePos = () => new THREE.Vector3(1.55, 0.72, 3.05);
    const homeTarget = () => new THREE.Vector3(0, -0.02, 0);
    camera.position.copy(homePos());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.enablePan = false;
    controls.minDistance = 1.5;
    controls.maxDistance = 7.5;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.7;
    controls.target.copy(homeTarget());
    controls.autoRotate = !reducedMotion;
    controls.autoRotateSpeed = 0.52;

    const world = new THREE.Group();
    scene.add(world);

    const attr = (arr: Float32Array, size: number, dynamic = true): THREE.BufferAttribute => {
      const a = new THREE.BufferAttribute(arr, size);
      if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };

    /* ------------------------------------------------------------ the shell */

    const small = width < 700;
    const shell = sampleShell(small ? 16000 : 30000);
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute("position", attr(shell.pos.subarray(0, shell.count * 3), 3, false));
    shellGeo.setAttribute("normal", attr(shell.nrm.subarray(0, shell.count * 3), 3, false));
    shellGeo.setAttribute("aShade", attr(shell.shade.subarray(0, shell.count), 1, false));

    const shellMat = new THREE.ShaderMaterial({
      vertexShader: SHELL_VS,
      fragmentShader: SHELL_FS,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 400 },
        uSize: { value: 0.0085 },
        uFade: { value: 1 },
        uColA: { value: new THREE.Vector3(0.14, 0.7, 0.65) },
        uColB: { value: new THREE.Vector3(0.5, 0.92, 0.9) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shellPts = new THREE.Points(shellGeo, shellMat);
    shellPts.frustumCulled = false;
    shellPts.renderOrder = 0;
    world.add(shellPts);

    /* ------------------------------------------------------------ the notes */

    const n = layout.nodes.length;
    const posArr = layout.pos;
    const colArr = new Float32Array(n * 3);
    const sizeArr = new Float32Array(n);
    const flareArr = new Float32Array(n);
    const dimArr = new Float32Array(n);
    const phaseArr = new Float32Array(n);
    const baseRgb: Array<[number, number, number]> = [];

    layout.nodes.forEach((node, i) => {
      const rgb = hexToRgb(folderColor(node.folder));
      baseRgb.push(rgb);
      colArr.set(rgb, i * 3);
      sizeArr[i] = noteSize(node.linksIn);
      phaseArr[i] = (hashStr(node.slug) % 6283) / 1000;
    });

    const noteGeo = new THREE.BufferGeometry();
    noteGeo.setAttribute("position", attr(posArr, 3, false));
    noteGeo.setAttribute("aColor", attr(colArr, 3));
    noteGeo.setAttribute("aSize", attr(sizeArr, 1, false));
    noteGeo.setAttribute("aFlare", attr(flareArr, 1));
    noteGeo.setAttribute("aDim", attr(dimArr, 1));
    noteGeo.setAttribute("aPhase", attr(phaseArr, 1, false));

    const noteMat = new THREE.ShaderMaterial({
      vertexShader: NOTE_VS,
      fragmentShader: NOTE_FS,
      uniforms: { uTime: { value: 0 }, uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const notePts = new THREE.Points(noteGeo, noteMat);
    notePts.frustumCulled = false;
    notePts.renderOrder = 3;
    world.add(notePts);

    /* ----------------------------------------------------------- the nerves */

    const segs = Math.max(6, Math.min(18, Math.floor(60000 / Math.max(1, layout.links.length))));
    const verts = Math.max(1, layout.links.length * segs * 2);
    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute("position", attr(new Float32Array(verts * 3), 3));
    linkGeo.setAttribute("aColor", attr(new Float32Array(verts * 3), 3));
    linkGeo.setAttribute("aAlpha", attr(new Float32Array(verts), 1));
    const linkMat = new THREE.ShaderMaterial({
      vertexShader: LINE_VS,
      fragmentShader: LINE_FS,
      uniforms: { uOpacity: { value: 0.42 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const linkObj = new THREE.LineSegments(linkGeo, linkMat);
    linkObj.frustumCulled = false;
    linkObj.renderOrder = 1;
    world.add(linkObj);

    const fillNerves = () => {
      const P = linkGeo.getAttribute("position") as THREE.BufferAttribute;
      const A = linkGeo.getAttribute("aAlpha") as THREE.BufferAttribute;
      const C = linkGeo.getAttribute("aColor") as THREE.BufferAttribute;
      const pa = P.array as Float32Array;
      const aa = A.array as Float32Array;
      const ca = C.array as Float32Array;
      const pt = new Float32Array(3 * (segs + 1));
      for (let i = 0; i < layout.links.length; i++) {
        const [a, b] = layout.links[i];
        for (let k = 0; k <= segs; k++) nervePoint(posArr, a, b, k / segs, pt, k * 3);
        for (let k = 0; k < segs; k++) {
          const v = (i * segs + k) * 2;
          pa.set(pt.subarray(k * 3, k * 3 + 6), v * 3);
          const t0 = k / segs;
          const t1 = (k + 1) / segs;
          aa[v] = 0.35 + 0.65 * Math.sin(Math.PI * t0);
          aa[v + 1] = 0.35 + 0.65 * Math.sin(Math.PI * t1);
          for (let e = 0; e < 2; e++) {
            const t = e === 0 ? t0 : t1;
            for (let q = 0; q < 3; q++) {
              ca[(v + e) * 3 + q] = colArr[a * 3 + q] * (1 - t) + colArr[b * 3 + q] * t;
            }
          }
        }
      }
      P.needsUpdate = true;
      A.needsUpdate = true;
      C.needsUpdate = true;
    };
    fillNerves();

    /* ----------------------------------------------------------- the sparks */

    const sparkGeo = new THREE.BufferGeometry();
    const sparkPos = new Float32Array(MAX_SPARKS * 3);
    const sparkCol = new Float32Array(MAX_SPARKS * 3);
    const sparkSize = new Float32Array(MAX_SPARKS);
    const sparkAlpha = new Float32Array(MAX_SPARKS);
    sparkGeo.setAttribute("position", attr(sparkPos, 3));
    sparkGeo.setAttribute("aColor", attr(sparkCol, 3));
    sparkGeo.setAttribute("aSize", attr(sparkSize, 1));
    sparkGeo.setAttribute("aAlpha", attr(sparkAlpha, 1));
    sparkGeo.setDrawRange(0, 0);
    const sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VS,
      fragmentShader: SPARK_FS,
      uniforms: { uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const sparkPts = new THREE.Points(sparkGeo, sparkMat);
    sparkPts.frustumCulled = false;
    sparkPts.renderOrder = 5;
    world.add(sparkPts);

    const sparks: Spark[] = [];
    const adjacency = new Map<number, number[]>();
    for (const [a, b] of layout.links) {
      if (!adjacency.has(a)) adjacency.set(a, []);
      if (!adjacency.has(b)) adjacency.set(b, []);
      adjacency.get(a)!.push(b);
      adjacency.get(b)!.push(a);
    }

    const spawnSpark = (idx: number, rgb: [number, number, number], now: number) => {
      if (reducedMotion) return;
      const nb = adjacency.get(idx);
      if (!nb || nb.length === 0) return;
      if (sparks.length >= MAX_SPARKS) sparks.shift();
      sparks.push({
        a: idx,
        b: nb[Math.floor(Math.random() * nb.length)],
        t: 0,
        dur: 0.75 + Math.random() * 0.6,
        delay: now + Math.random() * 220,
        rgb,
      });
    };

    const activeGlows = new Map<number, { color: THREE.Color; startedAt: number }>();

    /* ------------------------------------------------------- framing + API */

    const applyScale = () => {
      const dpr = renderer.getPixelRatio();
      const scale = (height * dpr) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      noteMat.uniforms.uScale.value = scale;
      shellMat.uniforms.uScale.value = scale;
      sparkMat.uniforms.uScale.value = scale;
    };
    applyScale();

    let glide: {
      from: THREE.Vector3;
      to: THREE.Vector3;
      fromT: THREE.Vector3;
      toT: THREE.Vector3;
      start: number;
    } | null = null;

    const glideTo = (pos: THREE.Vector3, target: THREE.Vector3) => {
      if (reducedMotion) {
        camera.position.copy(pos);
        controls.target.copy(target);
        return;
      }
      glide = {
        from: camera.position.clone(),
        to: pos,
        fromT: controls.target.clone(),
        toT: target,
        start: performance.now(),
      };
    };

    apiRef.current = {
      resetView: () => glideTo(homePos(), homeTarget()),
      focusSlug: (slug: string) => {
        const idx = layout.indexBySlug.get(slug);
        if (idx === undefined) return;
        const target = new THREE.Vector3(posArr[idx * 3], posArr[idx * 3 + 1], posArr[idx * 3 + 2]);
        const dir = camera.position.clone().sub(controls.target).normalize();
        const pos = target.clone().addScaledVector(dir, 1.75);
        glideTo(pos, target);
        spawnSpark(idx, baseRgb[idx], performance.now());
        spawnSpark(idx, baseRgb[idx], performance.now());
      },
    };

    /* -------------------------------------------------------- picking + input */

    const raycaster = new THREE.Raycaster();
    raycaster.params.Points = { threshold: 0.05 };
    const ndc = new THREE.Vector2();
    let hoveredIdx = -1;
    let downPos: { x: number; y: number } | null = null;

    const pick = (clientX: number, clientY: number): number => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return -1;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(notePts, false);
      if (hits.length > 0 && typeof hits[0].index === "number") return hits[0].index;
      return -1;
    };

    const onMove = (e: PointerEvent) => {
      const idx = pick(e.clientX, e.clientY);
      hoveredIdx = idx;
      renderer.domElement.style.cursor = idx >= 0 ? "pointer" : "grab";
      const rect = renderer.domElement.getBoundingClientRect();
      if (idx >= 0) {
        setHovered({
          node: layout.nodes[idx],
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          w: rect.width,
        });
      } else {
        setHovered((cur) => (cur ? null : cur));
      }
    };

    const onDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onUp = (e: PointerEvent) => {
      if (!downPos) return;
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 6) return;
      const idx = pick(e.clientX, e.clientY);
      if (idx >= 0) {
        onSelectRef.current(layout.nodes[idx]);
        apiRef.current?.focusSlug(layout.nodes[idx].slug);
      }
    };

    const onLeave = () => {
      hoveredIdx = -1;
      downPos = null;
      setHovered(null);
      renderer.domElement.style.cursor = "grab";
    };

    const onControlStart = () => {
      glide = null;
    };
    controls.addEventListener("start", onControlStart);

    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "r" || e.key === "R") apiRef.current?.resetView();
      if (e.key === "Escape") {
        onSelectRef.current(null);
        apiRef.current?.resetView();
      }
    };

    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("keydown", onKey);

    const ro = new ResizeObserver(() => {
      const rect = container.getBoundingClientRect();
      width = Math.max(240, rect.width);
      height = Math.max(280, rect.height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.setSize(width, height, false);
      applyScale();
    });
    ro.observe(container);

    /* ------------------------------------------------------ label elements */

    const labelEls: HTMLDivElement[] = layout.nodes.map((node) => {
      const el = document.createElement("div");
      el.className = "brain-label";
      el.style.setProperty("--c", folderColor(node.folder));
      el.textContent = node.title;
      labelLayer.appendChild(el);
      return el;
    });

    /* ------------------------------------------------------------- the loop */

    let raf = 0;
    let last = performance.now();
    let time = 0;
    let idleYaw = 0;
    const frameTimes: number[] = [];
    const tmpVec = new THREE.Vector3();
    const labelRects: Array<{ l: number; t: number; r: number; b: number }> = [];
    const scratch = new Float32Array(3 * (segs + 1));

    const update = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;

      frameTimes.push(dt * 1000);
      if (frameTimes.length > 90) frameTimes.shift();
      if (frameTimes.length >= 20 && frameTimes.length % 10 === 0) {
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        const sorted = [...frameTimes].sort((a, b) => a - b);
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
        const gl = renderer.getContext();
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        window.__synapsePerf = {
          fps: Math.round((1000 / Math.max(avg, 0.1)) * 10) / 10,
          avgFrameMs: Math.round(avg * 100) / 100,
          p95FrameMs: Math.round(p95 * 100) / 100,
          framesSampled: frameTimes.length,
          nodeCount: n,
          edgeCount: layout.links.length,
          dpr: renderer.getPixelRatio(),
          renderer: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "WebGL2",
        };
      }

      noteMat.uniforms.uTime.value = time;
      shellMat.uniforms.uTime.value = time;

      if (!reducedMotion) {
        if (!controls.autoRotate) idleYaw += dt * 0.045;
        world.rotation.y = idleYaw;
      }

      if (glide) {
        const t = Math.min(1, (now - glide.start) / CAMERA_GLIDE_MS);
        const e = easeOutCubic(t);
        camera.position.lerpVectors(glide.from, glide.to, e);
        controls.target.lerpVectors(glide.fromT, glide.toT, e);
        if (t >= 1) glide = null;
      }
      controls.update();

      // New activity: flare the touched note and fire sparks down its nerves.
      const queue = glowQueueRef.current;
      if (queue.length > 0) {
        for (const trig of queue) {
          const idx = layout.indexBySlug.get(trig.slug);
          if (idx === undefined) continue;
          const hex = safeHexColor(trig.color, "#24B3A7");
          activeGlows.set(idx, { color: new THREE.Color(hex), startedAt: now });
          spawnSpark(idx, hexToRgb(hex), now);
          spawnSpark(idx, hexToRgb(hex), now);
        }
        glowQueueRef.current = [];
      }

      // Flares fade over GLOW_DURATION_MS, colours drift back to the folder hue.
      const glowColor = new Float32Array(3);
      for (const [idx, glow] of [...activeGlows]) {
        const p = (now - glow.startedAt) / GLOW_DURATION_MS;
        if (p >= 1) {
          activeGlows.delete(idx);
          flareArr[idx] = 0;
          colArr.set(baseRgb[idx], idx * 3);
          continue;
        }
        const fade = 1 - easeOutCubic(p);
        flareArr[idx] = fade;
        glow.color.toArray(glowColor);
        for (let q = 0; q < 3; q++) {
          colArr[idx * 3 + q] = baseRgb[idx][q] * (1 - fade * 0.45) + glowColor[q] * fade * 0.55;
        }
      }
      for (let i = 0; i < n; i++) {
        if (activeGlows.has(i)) continue;
        if (flareArr[i] !== 0) flareArr[i] = 0;
        colArr.set(baseRgb[i], i * 3);
      }

      // Selection / hover dims everything except the active note and neighbours.
      const selIdx = selectedSlugRef.current
        ? layout.indexBySlug.get(selectedSlugRef.current)
        : undefined;
      const activeIdx = hoveredIdx >= 0 ? hoveredIdx : selIdx !== undefined ? selIdx : -1;
      const neighbours = new Set<number>();
      if (activeIdx >= 0) {
        neighbours.add(activeIdx);
        for (const j of adjacency.get(activeIdx) ?? []) neighbours.add(j);
      }
      for (let i = 0; i < n; i++) {
        const target = activeIdx >= 0 && !neighbours.has(i) && !activeGlows.has(i) ? 1 : 0;
        dimArr[i] += (target - dimArr[i]) * Math.min(1, dt * 9);
      }

      (noteGeo.getAttribute("aFlare") as THREE.BufferAttribute).needsUpdate = true;
      (noteGeo.getAttribute("aDim") as THREE.BufferAttribute).needsUpdate = true;
      (noteGeo.getAttribute("aColor") as THREE.BufferAttribute).needsUpdate = true;

      // Nerves touching the active note burn brighter.
      const A = linkGeo.getAttribute("aAlpha") as THREE.BufferAttribute;
      const aa = A.array as Float32Array;
      for (let i = 0; i < layout.links.length; i++) {
        const [a, b] = layout.links[i];
        const touching = activeIdx >= 0 && (a === activeIdx || b === activeIdx);
        const dimA = 1 - dimArr[a] * 0.94;
        const dimB = 1 - dimArr[b] * 0.94;
        const base = touching ? 1.35 : 0.72;
        for (let k = 0; k < segs; k++) {
          const v = (i * segs + k) * 2;
          const shape = 0.35 + 0.65 * Math.sin((Math.PI * (k + 0.5)) / segs);
          aa[v] = shape * dimA * base;
          aa[v + 1] = shape * dimB * base;
        }
      }
      A.needsUpdate = true;
      linkMat.uniforms.uOpacity.value = activeIdx >= 0 ? 0.62 : 0.4;

      // Sparks travel along the nerve curve.
      let drawn = 0;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        if (now < s.delay) continue;
        s.t += dt / s.dur;
        if (s.t >= 1) {
          sparks.splice(i, 1);
          continue;
        }
        for (let k = 0; k <= segs; k++) nervePoint(posArr, s.a, s.b, k / segs, scratch, k * 3);
        const f = s.t * segs;
        const k0 = Math.min(segs - 1, Math.floor(f));
        const k1 = Math.min(segs, k0 + 1);
        const lt = f - k0;
        const o = drawn * 3;
        sparkPos[o] = scratch[k0 * 3] * (1 - lt) + scratch[k1 * 3] * lt;
        sparkPos[o + 1] = scratch[k0 * 3 + 1] * (1 - lt) + scratch[k1 * 3 + 1] * lt;
        sparkPos[o + 2] = scratch[k0 * 3 + 2] * (1 - lt) + scratch[k1 * 3 + 2] * lt;
        sparkCol[o] = s.rgb[0];
        sparkCol[o + 1] = s.rgb[1];
        sparkCol[o + 2] = s.rgb[2];
        sparkSize[drawn] = 0.045;
        sparkAlpha[drawn] = Math.sin(Math.PI * s.t);
        drawn += 1;
      }
      sparkGeo.setDrawRange(0, drawn);
      (sparkGeo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
      (sparkGeo.getAttribute("aColor") as THREE.BufferAttribute).needsUpdate = true;
      (sparkGeo.getAttribute("aSize") as THREE.BufferAttribute).needsUpdate = true;
      (sparkGeo.getAttribute("aAlpha") as THREE.BufferAttribute).needsUpdate = true;

      renderer.render(scene, camera);

      /* ------------------------------------------------ screen-space labels */

      labelRects.length = 0;
      const mobile = width < 480;
      const maxAuto = mobile ? 3 : 7;
      const worldMatrix = world.matrixWorld;

      const order = layout.nodes
        .map((node, i) => ({
          i,
          node,
          prio:
            (selIdx === i ? 1000 : 0) +
            (hoveredIdx === i ? 900 : 0) +
            (activeGlows.has(i) ? 800 : 0) +
            node.linksIn,
        }))
        .sort((a, b) => b.prio - a.prio);

      let autoCount = 0;
      for (const item of order) {
        const el = labelEls[item.i];
        const forced = selIdx === item.i || hoveredIdx === item.i || activeGlows.has(item.i);
        if (!forced && (autoCount >= maxAuto || (mobile && item.node.linksIn < 1))) {
          el.style.opacity = "0";
          continue;
        }
        tmpVec
          .set(posArr[item.i * 3], posArr[item.i * 3 + 1] + 0.055, posArr[item.i * 3 + 2])
          .applyMatrix4(worldMatrix);
        tmpVec.project(camera);
        if (tmpVec.z > 1 || tmpVec.z < -1) {
          el.style.opacity = "0";
          continue;
        }
        const sx = (tmpVec.x * 0.5 + 0.5) * width;
        const sy = (-tmpVec.y * 0.5 + 0.5) * height;
        const estW = Math.min(mobile ? 128 : 168, item.node.title.length * 6.4 + 20);
        const estH = 22;
        const rect = { l: sx - estW / 2 - 4, t: sy - estH - 6, r: sx + estW / 2 + 4, b: sy + 2 };
        const out =
          rect.l < 8 ||
          rect.r > width - (width >= 1024 ? 340 : 8) ||
          rect.t < 70 ||
          rect.b > height - 44;
        const overlap = labelRects.some(
          (r) => !(rect.r < r.l || rect.l > r.r || rect.b < r.t || rect.t > r.b),
        );
        if (!forced && (out || overlap)) {
          el.style.opacity = "0";
          continue;
        }
        labelRects.push(rect);
        if (!forced) autoCount += 1;
        const cx = Math.round(Math.max(estW / 2 + 8, Math.min(width - estW / 2 - 8, sx)));
        const cy = Math.round(Math.max(72 + estH, Math.min(height - 10, sy)));
        el.style.transform = `translate3d(${cx}px, ${cy}px, 0) translate(-50%, -100%)`;
        el.style.opacity = forced ? "1" : "0.82";
        el.classList.toggle("is-active", forced);
      }
    };

    const loop = (now: number) => {
      raf = window.requestAnimationFrame(loop);
      if (document.hidden) return;
      update(now);
    };

    const onVisibility = () => {
      if (!document.hidden) last = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);

    window.__synapse3DReady = true;
    setReady(true);
    update(performance.now());
    raf = window.requestAnimationFrame(loop);

    return () => {
      window.__synapse3DReady = false;
      window.cancelAnimationFrame(raf);
      apiRef.current = null;
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      controls.removeEventListener("start", onControlStart);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
      controls.dispose();
      shellGeo.dispose();
      shellMat.dispose();
      noteGeo.dispose();
      noteMat.dispose();
      linkGeo.dispose();
      linkMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement);
      labelLayer.innerHTML = "";
    };
  }, [layout]);

  const tooltipStyle = useMemo(() => {
    if (!hovered) return undefined;
    const maxW = 220;
    const left = Math.max(12, Math.min(hovered.w - maxW - 12, hovered.x + 16));
    const top = Math.max(70, hovered.y - 66);
    return { left, top };
  }, [hovered]);

  const hiddenCount = Math.max(0, nodes.length - layout.nodes.length);

  return (
    <div className="relative h-full w-full select-none overflow-hidden bg-transparent">
      <div ref={containerRef} className="absolute inset-0" />
      <div ref={labelLayerRef} className="brain-labels pointer-events-none absolute inset-0 overflow-hidden" />

      {!ready && layout.nodes.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-2.5 rounded-full border border-teal/25 bg-[#04100f]/70 px-4 py-2 text-xs text-white/90 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
            Projecting hologram…
          </div>
        </div>
      )}

      {layout.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center">
          <div className="max-w-xs rounded-2xl border border-teal/25 bg-[#04100f]/80 px-5 py-4 text-white backdrop-blur-md">
            <p className="text-sm font-semibold">The cortex is empty</p>
            <p className="mt-1 text-xs text-white/70">
              Connect an agent over MCP and write a note to light up the brain.
            </p>
          </div>
        </div>
      )}

      {hovered && tooltipStyle && (
        <div
          style={tooltipStyle}
          className="brain-tip pointer-events-none absolute z-20 max-w-[220px] rounded-xl border border-teal/35 bg-[#04100f]/92 px-3 py-2 text-white backdrop-blur-md synapse-fade-in"
        >
          <p className="truncate text-xs font-semibold leading-snug">{hovered.node.title}</p>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-white/60">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: folderColor(hovered.node.folder) }}
            />
            <span className="capitalize">{hovered.node.folder}</span>
            <span aria-hidden="true">·</span>
            <span>
              {hovered.node.linksIn} {hovered.node.linksIn === 1 ? "link" : "links"}
            </span>
          </div>
        </div>
      )}

      {hiddenCount > 0 && (
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2">
          <span className="rounded-lg border border-teal/20 bg-[#04100f]/80 px-2.5 py-1 font-mono text-[10.5px] text-white/70 backdrop-blur-md">
            +{hiddenCount} dormant
          </span>
        </div>
      )}
    </div>
  );
}
