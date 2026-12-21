"use client";

import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { folderColor, safeHexColor, type GraphEdge, type GraphNode } from "./types";

const MAX_NODES = 300;
const GLOW_DURATION_MS = 2000;

export type GlowTrigger = {
  id: number;
  slug: string;
  color: string;
};

type SimNode = SimulationNodeDatum & GraphNode & { radius: number };
type SimLink = SimulationLinkDatum<SimNode> & { fromSlug: string; toSlug: string };

type ActiveGlow = {
  color: string;
  startedAt: number;
};

function nodeRadius(linksIn: number): number {
  return Math.min(20, 7 + Math.sqrt(Math.max(0, linksIn)) * 4.2);
}

function hexToRgba(hex: string, alpha: number): string {
  const safe = safeHexColor(hex, "#24B3A7");
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export default function BrainGraph({
  nodes,
  edges,
  glowTriggers,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  glowTriggers: GlowTrigger[];
}) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const simNodesRef = useRef<SimNode[]>([]);
  const simLinksRef = useRef<SimLink[]>([]);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 640, height: 420 });
  const hoveredRef = useRef<string | null>(null);
  const glowsRef = useRef<Map<string, ActiveGlow>>(new Map());
  const seenTriggerIdsRef = useRef<Set<number>>(new Set());
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<{
    node: SimNode;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const drawRef = useRef<(() => void) | null>(null);

  const [hoveredNode, setHoveredNode] = useState<{
    node: GraphNode;
    x: number;
    y: number;
    containerWidth: number;
  } | null>(null);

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

  // Keep a single render function + RAF loop driver for glows
  useEffect(() => {
    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { width, height } = sizeRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(width * dpr));
      const targetH = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle radial depth backdrop inside #0E4440 stage
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        24,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.65,
      );
      bgGrad.addColorStop(0, "rgba(36, 179, 167, 0.10)");
      bgGrad.addColorStop(1, "rgba(10, 10, 11, 0.18)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const currentNodes = simNodesRef.current;
      const currentLinks = simLinksRef.current;
      const hoveredSlug = hoveredRef.current;
      const now = performance.now();

      // Determine connected neighbors when hovering
      const neighborSlugs = new Set<string>();
      if (hoveredSlug) {
        neighborSlugs.add(hoveredSlug);
        for (const link of currentLinks) {
          if (link.fromSlug === hoveredSlug) neighborSlugs.add(link.toSlug);
          if (link.toSlug === hoveredSlug) neighborSlugs.add(link.fromSlug);
        }
      }

      // 1. Draw edges
      for (const link of currentLinks) {
        const s = link.source as SimNode;
        const t = link.target as SimNode;
        if (
          typeof s.x !== "number" ||
          typeof s.y !== "number" ||
          typeof t.x !== "number" ||
          typeof t.y !== "number"
        ) {
          continue;
        }
        const isHighlighted =
          hoveredSlug !== null &&
          (link.fromSlug === hoveredSlug || link.toSlug === hoveredSlug);

        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
        if (isHighlighted) {
          ctx.strokeStyle = "rgba(36, 179, 167, 0.85)";
          ctx.lineWidth = 2;
        } else if (hoveredSlug !== null) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
          ctx.lineWidth = 1;
        } else {
          ctx.strokeStyle = "rgba(124, 179, 174, 0.30)";
          ctx.lineWidth = 1.25;
        }
        ctx.stroke();
      }

      // 2. Draw active agent glows behind nodes (ease-out fade over ~2s)
      let hasActiveGlow = false;
      for (const [slug, glow] of glowsRef.current.entries()) {
        const elapsed = now - glow.startedAt;
        if (elapsed >= GLOW_DURATION_MS) {
          glowsRef.current.delete(slug);
          continue;
        }
        hasActiveGlow = true;
        const node = currentNodes.find((n) => n.slug === slug);
        if (!node || typeof node.x !== "number" || typeof node.y !== "number") continue;

        const progress = elapsed / GLOW_DURATION_MS;
        // Cubic ease-out progression; intensity fades smoothly to 0
        const eased = 1 - Math.pow(1 - progress, 3);
        const fade = 1 - eased;

        const haloRadius = node.radius + 14 + eased * 28;
        const grad = ctx.createRadialGradient(
          node.x,
          node.y,
          node.radius * 0.4,
          node.x,
          node.y,
          haloRadius,
        );
        grad.addColorStop(0, hexToRgba(glow.color, 0.85 * fade));
        grad.addColorStop(0.55, hexToRgba(glow.color, 0.32 * fade));
        grad.addColorStop(1, hexToRgba(glow.color, 0));

        ctx.beginPath();
        ctx.arc(node.x, node.y, haloRadius, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp expanding ring
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 4 + eased * 22, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(glow.color, 0.9 * fade);
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // 3. Draw nodes
      for (const node of currentNodes) {
        if (typeof node.x !== "number" || typeof node.y !== "number") continue;
        const isHovered = hoveredSlug === node.slug;
        const isDimmed = hoveredSlug !== null && !neighborSlugs.has(node.slug);
        const glow = glowsRef.current.get(node.slug);
        const baseColor = folderColor(node.folder);

        ctx.save();
        ctx.globalAlpha = isDimmed ? 0.32 : 1;

        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + (isHovered ? 2.5 : 0), 0, Math.PI * 2);
        ctx.fillStyle = baseColor;
        ctx.fill();

        if (glow) {
          const progress = Math.min(1, (now - glow.startedAt) / GLOW_DURATION_MS);
          const fade = 1 - (1 - Math.pow(1 - progress, 3));
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = hexToRgba(glow.color, 0.5 + 0.5 * fade);
          ctx.stroke();
        } else if (isHovered) {
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = "#FFFFFF";
          ctx.stroke();
        } else {
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = "rgba(10, 10, 11, 0.45)";
          ctx.stroke();
        }

        ctx.restore();
      }

      // 4. Draw labels (white text on #0E4440 dark canvas)
      const showAllLabels = currentNodes.length <= 45;
      ctx.font = '500 11px var(--font-geist-sans), system-ui, -apple-system, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "top";

      for (const node of currentNodes) {
        if (typeof node.x !== "number" || typeof node.y !== "number") continue;
        const isHovered = hoveredSlug === node.slug;
        const isNeighbor = hoveredSlug !== null && neighborSlugs.has(node.slug);
        const isGlowing = glowsRef.current.has(node.slug);
        const shouldShow =
          isHovered ||
          isGlowing ||
          isNeighbor ||
          (showAllLabels && (width >= 480 || node.linksIn >= 1)) ||
          (!showAllLabels && node.linksIn >= 2);

        if (!shouldShow) continue;

        const maxChars = width < 480 ? 18 : 26;
        const label =
          node.title.length > maxChars
            ? `${node.title.slice(0, maxChars - 1)}…`
            : node.title;
        const labelY = node.y + node.radius + 5;

        ctx.save();
        ctx.globalAlpha =
          hoveredSlug !== null && !isHovered && !isNeighbor ? 0.35 : 0.96;
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(14, 68, 64, 0.92)";
        ctx.strokeText(label, node.x, labelY);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(label, node.x, labelY);
        ctx.restore();
      }

      if (hasActiveGlow) {
        rafRef.current = window.requestAnimationFrame(render);
      } else {
        rafRef.current = null;
      }
    };

    drawRef.current = render;
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      drawRef.current = null;
    };
  }, []);

  // Setup ResizeObserver + d3-force simulation
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(240, rect.width);
      const height = Math.max(280, rect.height);
      sizeRef.current = { width, height };
      if (simRef.current) {
        simRef.current.force("center", forceCenter(width / 2, height / 2));
        simRef.current.force("x", forceX(width / 2).strength(0.055));
        simRef.current.force("y", forceY(height / 2).strength(0.055));
        simRef.current.alpha(0.3).restart();
      }
      drawRef.current?.();
    };

    const rect = container.getBoundingClientRect();
    const width = Math.max(240, rect.width || 640);
    const height = Math.max(280, rect.height || 420);
    sizeRef.current = { width, height };

    // Reuse previous positions for existing slugs so refreshes feel calm
    const prevPos = new Map(
      simNodesRef.current.map((n) => [n.slug, { x: n.x, y: n.y }]),
    );

    const simNodes: SimNode[] = visibleNodes.map((n, i) => {
      const existing = prevPos.get(n.slug);
      const angle = (i / Math.max(1, visibleNodes.length)) * Math.PI * 2;
      const spread = Math.min(width, height) * 0.28;
      return {
        ...n,
        radius: nodeRadius(n.linksIn),
        x: existing?.x ?? width / 2 + Math.cos(angle) * spread,
        y: existing?.y ?? height / 2 + Math.sin(angle) * spread,
      };
    });

    const nodeBySlug = new Map(simNodes.map((n) => [n.slug, n]));
    const simLinks: SimLink[] = [];
    for (const e of visibleEdges) {
      const source = nodeBySlug.get(e.from);
      const target = nodeBySlug.get(e.to);
      if (source && target) {
        simLinks.push({ source, target, fromSlug: e.from, toSlug: e.to });
      }
    }

    simNodesRef.current = simNodes;
    simLinksRef.current = simLinks;

    const linkDist = width < 480 ? 58 : 88;
    const charge = width < 480 ? -155 : -240;

    const sim = forceSimulation<SimNode>(simNodes)
      .force(
        "link",
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.slug)
          .distance(linkDist)
          .strength(0.55),
      )
      .force("charge", forceManyBody<SimNode>().strength(charge))
      .force("center", forceCenter(width / 2, height / 2))
      .force("x", forceX(width / 2).strength(0.055))
      .force("y", forceY(height / 2).strength(0.055))
      .force(
        "collide",
        forceCollide<SimNode>().radius((d) => d.radius + (width < 480 ? 12 : 18)),
      )
      .alphaDecay(0.035)
      .on("tick", () => {
        const pad = 28;
        const { width: w, height: h } = sizeRef.current;
        for (const n of simNodes) {
          if (typeof n.x === "number") {
            n.x = Math.max(pad, Math.min(w - pad, n.x));
          }
          if (typeof n.y === "number") {
            n.y = Math.max(pad, Math.min(h - pad - 12, n.y));
          }
        }
        drawRef.current?.();
      });

    simRef.current = sim;
    drawRef.current?.();

    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    return () => {
      ro.disconnect();
      sim.stop();
      simRef.current = null;
    };
  }, [visibleNodes, visibleEdges]);

  // Trigger glow animation when new glowTriggers arrive
  useEffect(() => {
    if (glowTriggers.length === 0) return;
    let added = false;
    const now = performance.now();
    for (const trig of glowTriggers) {
      if (seenTriggerIdsRef.current.has(trig.id)) continue;
      seenTriggerIdsRef.current.add(trig.id);
      glowsRef.current.set(trig.slug, {
        color: safeHexColor(trig.color, "#24B3A7"),
        startedAt: now,
      });
      added = true;
    }
    if (added && rafRef.current === null && drawRef.current) {
      rafRef.current = window.requestAnimationFrame(drawRef.current);
    }
  }, [glowTriggers]);

  const findNodeAt = (clientX: number, clientY: number): SimNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    // Pick topmost node (reverse draw order) with generous touch padding
    const current = simNodesRef.current;
    for (let i = current.length - 1; i >= 0; i -= 1) {
      const n = current[i];
      if (typeof n.x !== "number" || typeof n.y !== "number") continue;
      const dx = x - n.x;
      const dy = y - n.y;
      const hitRadius = n.radius + 7;
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        return n;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const node = findNodeAt(e.clientX, e.clientY);
    if (!node) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      node,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    node.fx = node.x;
    node.fy = node.y;
    simRef.current?.alphaTarget(0.18).restart();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (dragRef.current) {
      const drag = dragRef.current;
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist > 5) drag.moved = true;
      const pad = 28;
      drag.node.fx = Math.max(pad, Math.min(rect.width - pad, x));
      drag.node.fy = Math.max(pad, Math.min(rect.height - pad - 12, y));
      setHoveredNode({ node: drag.node, x, y, containerWidth: rect.width });
      drawRef.current?.();
      return;
    }

    const hit = findNodeAt(e.clientX, e.clientY);
    const nextSlug = hit?.slug ?? null;
    if (nextSlug !== hoveredRef.current) {
      hoveredRef.current = nextSlug;
      canvas.style.cursor = hit ? "pointer" : "default";
      drawRef.current?.();
    }
    if (hit) {
      setHoveredNode({ node: hit, x, y, containerWidth: rect.width });
    } else if (hoveredNode !== null) {
      setHoveredNode(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    drag.node.fx = null;
    drag.node.fy = null;
    simRef.current?.alphaTarget(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag.moved) {
      router.push(`/notes/${encodeURIComponent(drag.node.slug)}`);
    }
  };

  const handlePointerLeave = () => {
    if (dragRef.current) return;
    hoveredRef.current = null;
    setHoveredNode(null);
    if (canvasRef.current) canvasRef.current.style.cursor = "default";
    drawRef.current?.();
  };

  const tooltipStyle = useMemo(() => {
    if (!hoveredNode) return undefined;
    const left = Math.max(10, Math.min(hoveredNode.containerWidth - 190, hoveredNode.x + 12));
    const top = Math.max(10, hoveredNode.y - 54);
    return { left, top };
  }, [hoveredNode]);

  return (
    <div
      ref={containerRef}
      className="relative h-[420px] sm:h-[520px] w-full overflow-hidden rounded-2xl bg-dark border border-teal/30 shadow-sm"
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        aria-label="Synapse note graph"
        role="img"
      />

      {visibleNodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center">
          <div className="max-w-xs rounded-xl border border-teal/30 bg-dark/90 px-5 py-4 text-white">
            <p className="text-sm font-semibold">No notes in the brain yet</p>
            <p className="mt-1 text-xs text-white/75">
              Connect an agent via MCP and write a note to light up the graph.
            </p>
          </div>
        </div>
      )}

      {hoveredNode && tooltipStyle && (
        <div
          style={tooltipStyle}
          className="pointer-events-none absolute z-10 max-w-[180px] rounded-lg border border-light/40 bg-ink/95 px-2.5 py-2 text-white shadow-md synapse-fade-in"
        >
          <p className="truncate text-xs font-semibold leading-snug">
            {hoveredNode.node.title}
          </p>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-white/80">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: folderColor(hoveredNode.node.folder) }}
            />
            <span className="truncate">{hoveredNode.node.folder}</span>
            <span>·</span>
            <span>{hoveredNode.node.linksIn} in</span>
          </div>
        </div>
      )}

      {hiddenByFolder.length > 0 && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap gap-1.5">
          <span className="rounded-md bg-ink/85 px-2 py-1 text-[11px] text-white">
            Showing top {MAX_NODES} of {nodes.length} notes
          </span>
          {hiddenByFolder.map(([folder, count]) => (
            <span
              key={folder}
              className="rounded-md bg-light px-2 py-1 text-[11px] font-medium text-ink"
            >
              +{count} {folder}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
