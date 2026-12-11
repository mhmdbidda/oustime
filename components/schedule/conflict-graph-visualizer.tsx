'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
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
} from 'd3-force';
import { Maximize2, Network, RotateCcw, Search, ShieldAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { explainSessionAction } from '@/lib/actions/explain';
import { EmptyState } from '@/components/empty-state';
import {
  AlternativesSection,
  BlockedSlotsSection,
  ConstraintHitsSection,
  RoomEligibilitySection,
} from '@/components/schedule/explanation-sections';
import {
  filterGraphView,
  neighborsOf,
  slotColor,
  UNSCHEDULED_COLOR,
  type GraphEdgeView,
  type GraphNodeView,
  type GraphOption,
  type GraphViewData,
} from '@/lib/schedule/graph-view';
import { fitTransformToPoints } from '@/lib/schedule/graph-fit';
import { slotLabelFrom, type ExplainPanelData } from '@/lib/schedule/explain';
import { cn } from '@/lib/utils';
import type { Locale } from '@/i18n/routing';
import { ListShowMoreToggle, useListWindow } from '@/components/paged-list';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const selectClass =
  'flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

interface SimNode extends SimulationNodeDatum {
  id: string;
  view: GraphNodeView;
}

type SimLink = SimulationLinkDatum<SimNode>;

interface Transform {
  x: number;
  y: number;
  k: number;
}

interface ConflictGraphVisualizerProps {
  scheduleId: string;
  graph: GraphViewData;
  dayLabels: Record<string, string>;
  periodLabels: string[];
  groupOptions: GraphOption[];
  doctorOptions: GraphOption[];
}

export function ConflictGraphVisualizer({
  scheduleId,
  graph,
  dayLabels,
  periodLabels,
  groupOptions,
  doctorOptions,
}: ConflictGraphVisualizerProps) {
  const t = useTranslations('ConflictGraph');
  const tExplain = useTranslations('Explain');
  const tSchedules = useTranslations('Schedules');
  const common = useTranslations('Common');
  const locale = useLocale() as Locale;

  const [groupId, setGroupId] = useState('all');
  const [doctorId, setDoctorId] = useState('all');
  const [dayFilter, setDayFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Transform lives in a ref only: pan/zoom redraw the canvas without
  // re-rendering the whole component on every pointer move.
  const [explainData, setExplainData] = useState<ExplainPanelData | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainFailed, setExplainFailed] = useState(false);
  const [explainNonce, setExplainNonce] = useState(0);
  const [neighborQuery, setNeighborQuery] = useState('');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ width: 800, height: 520 });
  const transformRef = useRef<Transform>({ x: 0, y: 0, k: 1 });
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const linksRef = useRef<SimLink[]>([]);
  const selectedRef = useRef<string | null>(null);
  const neighborSetRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{
    nodeId: string | null;
    panning: boolean;
    lastX: number;
    lastY: number;
    moved: number;
  }>({ nodeId: null, panning: false, lastX: 0, lastY: 0, moved: 0 });
  const reducedMotionRef = useRef(false);
  // True once the user pans/zooms manually; automatic fit-to-view (on
  // settle, filter change, resize) must then stop overriding their view.
  const userInteractedRef = useRef(false);

  const filtered = useMemo(
    () =>
      filterGraphView(graph, {
        groupId: groupId === 'all' ? null : groupId,
        doctorId: doctorId === 'all' ? null : doctorId,
        day: dayFilter === 'all' ? null : Number(dayFilter),
      }),
    [dayFilter, doctorId, graph, groupId],
  );
  const filteredNodes = filtered.nodes;
  const filteredEdges = filtered.edges;

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.sessionId, node])),
    [graph.nodes],
  );
  const slotIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const node of graph.nodes) {
      if (node.slotKey !== null && node.slotIndex !== null) map.set(node.slotKey, node.slotIndex);
    }
    return map;
  }, [graph.nodes]);

  const setTransform = useCallback((next: Transform) => {
    transformRef.current = next;
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = sizeRef.current;
    const dpr = window.devicePixelRatio || 1;
    const tr = transformRef.current;
    const selected = selectedRef.current;
    const neighbors = neighborSetRef.current;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(tr.x, tr.y);
    ctx.scale(tr.k, tr.k);

    const rootStyle = getComputedStyle(canvas);
    const fg = rootStyle.getPropertyValue('--foreground').trim();
    const fgColor = fg ? `hsl(${fg})` : '#04262b';
    const gold = rootStyle.getPropertyValue('--gold').trim();
    const goldColor = gold ? `hsl(${gold})` : '#c0a017';

    for (const link of linksRef.current) {
      const source = link.source as SimNode;
      const target = link.target as SimNode;
      const sx = source.x ?? 0;
      const sy = source.y ?? 0;
      const tx = target.x ?? 0;
      const ty = target.y ?? 0;
      const incident = selected !== null && (source.id === selected || target.id === selected);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(tx, ty);
      if (selected !== null) {
        ctx.strokeStyle = incident ? fgColor : fgColor;
        ctx.globalAlpha = incident ? 0.85 : 0.06;
        ctx.lineWidth = (incident ? 1.8 : 1) / tr.k;
      } else {
        ctx.strokeStyle = fgColor;
        ctx.globalAlpha =
          linksRef.current.length > 6000 ? 0.07 : linksRef.current.length > 2500 ? 0.13 : 0.25;
        ctx.lineWidth = 1 / tr.k;
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const simNodes = simRef.current?.nodes() ?? [];
    for (const simNode of simNodes) {
      const view = simNode.view;
      const x = simNode.x ?? 0;
      const y = simNode.y ?? 0;
      const isSelected = view.sessionId === selected;
      const isNeighbor = neighbors.has(view.sessionId);
      // Keep on-screen node sizes readable when fit-to-view scales a large
      // graph down (radius grows as k shrinks, bounded so zoom stays sane).
      const baseRadius = isSelected ? 9 : isNeighbor ? 7 : 5.5;
      const radius =
        baseRadius *
        Math.max(0.6, Math.min(1.8, 1 / Math.sqrt(Math.max(0.2, tr.k))));
      ctx.globalAlpha = selected !== null && !isSelected && !isNeighbor ? 0.22 : 1;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = slotColor(view.slotKey, view.slotIndex);
      ctx.fill();
      ctx.globalAlpha = selected !== null && !isSelected && !isNeighbor ? 0.35 : 1;
      ctx.lineWidth = (isSelected ? 2.5 : 1.4) / tr.k;
      ctx.strokeStyle = isSelected ? goldColor : '#ffffff';
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (isSelected || isNeighbor || tr.k > 1.5) {
        ctx.font = `${11 / tr.k}px "Plus Jakarta Sans", "IBM Plex Sans Arabic", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = fgColor;
        ctx.fillText(view.shortLabel, x, y - radius - 3 / tr.k);
      }
    }
  }, []);

  /**
   * Fit every visible node into the canvas with padding. Used on open,
   * after the simulation settles, on filter changes, on resize (while the
   * user has not taken control), and by the Fit / Reset view controls.
   */
  const fitToView = useCallback(() => {
    const nodes = simRef.current?.nodes() ?? [];
    const points = nodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0 }));
    const next = fitTransformToPoints(points, sizeRef.current, {
      padding: 48,
      nodeRadius: 12,
    });
    setTransform(next);
    requestAnimationFrame(draw);
  }, [draw, setTransform]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      reducedMotionRef.current = media.matches;
      if (media.matches) {
        simRef.current?.stop();
        draw();
      }
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [draw]);

  // Canvas sizing (device pixels) + redraw on resize.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const applySize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = Math.max(280, Math.floor(rect.height));
      const previous = sizeRef.current;
      sizeRef.current = { width, height };
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      const changed = previous.width !== width || previous.height !== height;
      const hasNodes = (simRef.current?.nodes().length ?? 0) > 0;
      if (changed && hasNodes) {
        if (!userInteractedRef.current) {
          // No manual view yet: refit so the graph fills the new size.
          fitToView();
          return;
        }
        // Preserve the user's view proportionally around the center.
        const tr = transformRef.current;
        setTransform({
          k: tr.k,
          x: previous.width > 0 ? tr.x * (width / previous.width) : tr.x,
          y: previous.height > 0 ? tr.y * (height / previous.height) : tr.y,
        });
      }
      draw();
    };
    applySize();
    const observer = new ResizeObserver(applySize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [draw, fitToView, setTransform]);

  // (Re)build the force simulation for the filtered graph.
  useEffect(() => {
    // A new (filtered) graph starts uncontrolled again: auto-fit applies.
    userInteractedRef.current = false;
    const { width, height } = sizeRef.current;
    const cx = width / 2;
    const cy = height / 2;
    const simNodes: SimNode[] = filteredNodes.map((view, index) => {
      const golden = index * 2.399963;
      const radius =
        Math.min(width, height) *
        0.42 *
        Math.sqrt((index + 0.5) / Math.max(1, filteredNodes.length));
      const jitterX = ((index * 73) % 21) - 10;
      const jitterY = ((index * 37) % 21) - 10;
      return {
        id: view.sessionId,
        view,
        x: cx + Math.cos(golden) * radius + jitterX,
        y: cy + Math.sin(golden) * radius + jitterY,
      };
    });
    const links: SimLink[] = filteredEdges.map((edge) => ({
      source: edge.sourceId,
      target: edge.targetId,
    })) as SimLink[];
    linksRef.current = links;

    let tickCount = 0;
    const sim = forceSimulation<SimNode, SimLink>(simNodes)
      .force(
        'link',
        forceLink<SimNode, SimLink>(links)
          .id((node) => node.id)
          .distance(64)
          .strength(0.3),
      )
      .force('charge', forceManyBody<SimNode>().strength(-170))
      .force('center', forceCenter(cx, cy))
      // Weak per-node centering keeps disconnected clusters near each
      // other instead of repelling to opposite corners (forceCenter only
      // centers the mean, so stray components could fly out of view).
      .force('x', forceX<SimNode>(cx).strength(0.06))
      .force('y', forceY<SimNode>(cy).strength(0.06))
      .force('collide', forceCollide<SimNode>().radius(10))
      .alphaDecay(0.03)
      .on('tick', () => {
        draw();
        tickCount += 1;
        // Mid-run fit (after a fixed number of ticks) so the graph is
        // visible immediately, not only once the simulation settles.
        if (tickCount === 60 && !userInteractedRef.current) fitToView();
      })
      .on('end', () => {
        if (!userInteractedRef.current) fitToView();
      });
    simRef.current = sim;
    if (reducedMotionRef.current) {
      sim.stop();
      for (let iteration = 0; iteration < 150; iteration += 1) sim.tick();
      fitToView();
    } else {
      // Fit the initial placement right away, then refit on settle.
      fitToView();
      draw();
    }
    return () => {
      sim.stop();
      if (simRef.current === sim) simRef.current = null;
    };
  }, [draw, fitToView, filteredEdges, filteredNodes]);

  // Keep selection refs in sync and redraw on selection change.
  useEffect(() => {
    selectedRef.current = selectedId;
    neighborSetRef.current = new Set(
      selectedId === null
        ? []
        : neighborsOf(graph, selectedId).map((entry) => entry.node.sessionId),
    );
    draw();
  }, [draw, graph, selectedId]);

  // Clear the selection when filters hide it. The view itself is refit by
  // the simulation effect above (discarding the old identity transform
  // that could leave the rebuilt graph out of view).
  useEffect(() => {
    if (selectedId !== null && !filteredNodes.some((node) => node.sessionId === selectedId)) {
      setSelectedId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayFilter, doctorId, groupId]);

  // Non-passive wheel zoom (React's onWheel cannot preventDefault reliably).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      userInteractedRef.current = true;
      const rect = canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const tr = transformRef.current;
      const factor = Math.exp(-event.deltaY * 0.0012);
      const k = Math.max(0.25, Math.min(3.5, tr.k * factor));
      const gx = (px - tr.x) / tr.k;
      const gy = (py - tr.y) / tr.k;
      setTransform({ x: px - gx * k, y: py - gy * k, k });
      draw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [draw, setTransform]);

  const zoomBy = useCallback(
    (factor: number) => {
      userInteractedRef.current = true;
      const { width, height } = sizeRef.current;
      const px = width / 2;
      const py = height / 2;
      const tr = transformRef.current;
      const k = Math.max(0.25, Math.min(3.5, tr.k * factor));
      const gx = (px - tr.x) / tr.k;
      const gy = (py - tr.y) / tr.k;
      setTransform({ x: px - gx * k, y: py - gy * k, k });
      requestAnimationFrame(draw);
    },
    [draw, setTransform],
  );

  const resetView = useCallback(() => {
    // Reset = fit the whole (filtered) graph into the canvas again.
    userInteractedRef.current = false;
    fitToView();
  }, [fitToView]);

  const pointerPos = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const findNodeAt = useCallback((gx: number, gy: number): SimNode | null => {
    const nodes = simRef.current?.nodes() ?? [];
    let best: SimNode | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const node of nodes) {
      const dx = (node.x ?? 0) - gx;
      const dy = (node.y ?? 0) - gy;
      const dist = Math.hypot(dx, dy);
      const threshold = Math.max(12 / transformRef.current.k, 9);
      if (dist <= threshold && dist < bestDist) {
        best = node;
        bestDist = dist;
      }
    }
    return best;
  }, []);

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    canvas.setPointerCapture(event.pointerId);
    const pos = pointerPos(event);
    const tr = transformRef.current;
    const gx = (pos.x - tr.x) / tr.k;
    const gy = (pos.y - tr.y) / tr.k;
    const node = findNodeAt(gx, gy);
    if (node) {
      node.fx = node.x ?? gx;
      node.fy = node.y ?? gy;
      dragRef.current = { nodeId: node.id, panning: false, lastX: pos.x, lastY: pos.y, moved: 0 };
      simRef.current?.alphaTarget(0.25).restart();
    } else {
      dragRef.current = { nodeId: null, panning: true, lastX: pos.x, lastY: pos.y, moved: 0 };
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag.nodeId && !drag.panning) return;
    const pos = pointerPos(event);
    const dx = pos.x - drag.lastX;
    const dy = pos.y - drag.lastY;
    drag.moved += Math.hypot(dx, dy);
    drag.lastX = pos.x;
    drag.lastY = pos.y;
    const tr = transformRef.current;
    if (drag.nodeId) {
      userInteractedRef.current = true;
      const gx = (pos.x - tr.x) / tr.k;
      const gy = (pos.y - tr.y) / tr.k;
      const node = (simRef.current?.nodes() ?? []).find((entry) => entry.id === drag.nodeId);
      if (node) {
        node.fx = gx;
        node.fy = gy;
      }
    } else if (drag.panning) {
      userInteractedRef.current = true;
      setTransform({ x: tr.x + dx, y: tr.y + dy, k: tr.k });
    }
    draw();
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    const wasClick = drag.moved < 5;
    if (drag.nodeId) {
      const node = (simRef.current?.nodes() ?? []).find((entry) => entry.id === drag.nodeId);
      if (node) {
        node.fx = null;
        node.fy = null;
      }
      simRef.current?.alphaTarget(0);
      if (wasClick) setSelectedId(drag.nodeId);
    }
    dragRef.current = { nodeId: null, panning: false, lastX: 0, lastY: 0, moved: 0 };
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer already released.
    }
    draw();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = 48;
    const tr = transformRef.current;
    if (event.key.startsWith('Arrow')) userInteractedRef.current = true;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setTransform({ ...tr, x: tr.x + step });
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setTransform({ ...tr, x: tr.x - step });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setTransform({ ...tr, y: tr.y + step });
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setTransform({ ...tr, y: tr.y - step });
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(1.2);
    } else if (event.key === '-') {
      event.preventDefault();
      zoomBy(1 / 1.2);
    } else if (event.key === '0') {
      event.preventDefault();
      resetView();
    }
    requestAnimationFrame(draw);
  }

  const selectedNode = selectedId !== null ? (nodeById.get(selectedId) ?? null) : null;
  const selectedNeighbors = useMemo(
    () => (selectedId !== null ? neighborsOf(graph, selectedId) : []),
    [graph, selectedId],
  );
  const filteredNeighbors = useMemo(() => {
    const normalized = neighborQuery.trim().toLowerCase();
    if (!normalized) return selectedNeighbors;
    return selectedNeighbors.filter((entry) =>
      entry.node.label.toLowerCase().includes(normalized),
    );
  }, [neighborQuery, selectedNeighbors]);
  const neighborsWindow = useListWindow(filteredNeighbors);

  // Recompute the explanation for the selected node on demand.
  useEffect(() => {
    if (selectedId === null) {
      setExplainData(null);
      setExplainFailed(false);
      setExplainLoading(false);
      return;
    }
    let cancelled = false;
    setExplainLoading(true);
    setExplainFailed(false);
    void explainSessionAction({ scheduleId, sessionId: selectedId, locale })
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setExplainData(result.data);
        } else {
          setExplainFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setExplainFailed(true);
      })
      .finally(() => {
        if (!cancelled) setExplainLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [explainNonce, locale, scheduleId, selectedId]);

  const slotText = (node: GraphNodeView): string =>
    node.day !== null && node.period !== null
      ? slotLabelFrom(dayLabels, periodLabels, {
          slotIndex: node.slotIndex ?? 0,
          day: node.day,
          period: node.period,
        })
      : '';

  const visibleSlotKeys = useMemo(() => {
    const present = new Set(filteredNodes.flatMap((node) => (node.slotKey ? [node.slotKey] : [])));
    return graph.slotKeys.filter((key) => present.has(key));
  }, [filteredNodes, graph.slotKeys]);

  const hasUnscheduledVisible = filteredNodes.some((node) => !node.scheduled);
  const filtersActive = groupId !== 'all' || doctorId !== 'all' || dayFilter !== 'all';

  const neighborReasonText = (edge: GraphEdgeView): string =>
    edge.reasons.map((reason) => tExplain(`conflictKinds.${reason.kind}` as never)).join(' · ');

  return (
    <div className="space-y-4">
      <form
        className="grid gap-3 rounded-2xl border bg-background p-4 shadow-soft sm:grid-cols-3 sm:items-end"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="space-y-1.5">
          <label htmlFor="graph-group-filter" className="text-sm font-medium">
            {t('groupFilter')}
          </label>
          <select
            id="graph-group-filter"
            className={selectClass}
            value={groupId}
            onChange={(event) => setGroupId(event.target.value)}
          >
            <option value="all">{t('allGroups')}</option>
            {groupOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="graph-doctor-filter" className="text-sm font-medium">
            {t('doctorFilter')}
          </label>
          <select
            id="graph-doctor-filter"
            className={selectClass}
            value={doctorId}
            onChange={(event) => setDoctorId(event.target.value)}
          >
            <option value="all">{t('allDoctors')}</option>
            {doctorOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="graph-day-filter" className="text-sm font-medium">
            {t('dayFilter')}
          </label>
          <select
            id="graph-day-filter"
            className={selectClass}
            value={dayFilter}
            onChange={(event) => setDayFilter(event.target.value)}
          >
            <option value="all">{t('allDays')}</option>
            {graph.days.map((day) => (
              <option key={day} value={String(day)}>
                {dayLabels[String(day)] ?? String(day)}
              </option>
            ))}
            <option value="-1">{t('unscheduledDay')}</option>
          </select>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {t('showing', {
            shown: filteredNodes.length,
            total: graph.nodes.length,
            edges: filteredEdges.length,
          })}
        </p>
        {filtersActive ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setGroupId('all');
              setDoctorId('all');
              setDayFilter('all');
            }}
          >
            {t('clearFilters')}
          </Button>
        ) : null}
        <div className="ms-auto flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => zoomBy(1.25)}
            aria-label={t('zoomIn')}
          >
            <ZoomIn className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => zoomBy(1 / 1.25)}
            aria-label={t('zoomOut')}
          >
            <ZoomOut className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              userInteractedRef.current = false;
              fitToView();
            }}
            aria-label={t('fitView')}
            title={t('fitView')}
          >
            <Maximize2 className="size-4" />
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={resetView}>
            <RotateCcw className="me-1.5 size-3.5" />
            {t('resetView')}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-3">
          {filteredNodes.length === 0 ? (
            <EmptyState
              icon={Network}
              illustration="graph"
              title={t('emptyFilteredTitle')}
              description={t('emptyFilteredDescription')}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setGroupId('all');
                    setDoctorId('all');
                    setDayFilter('all');
                  }}
                >
                  {t('clearFilters')}
                </Button>
              }
            />
          ) : (
            <div
              ref={containerRef}
              tabIndex={0}
              role="application"
              aria-label={t('graphAriaLabel')}
              onKeyDown={onKeyDown}
              className="relative h-[min(620px,calc(100dvh-20rem))] min-h-[320px] overflow-hidden rounded-2xl border bg-teal-50/40 bg-[radial-gradient(hsl(var(--border))_1px,transparent_1px)] bg-[size:24px_24px] shadow-soft focus:outline-none focus:ring-2 focus:ring-ring dark:bg-teal-950/30"
            >
              <canvas
                ref={canvasRef}
                className="absolute inset-0 block h-full w-full cursor-grab touch-none active:cursor-grabbing"
                style={{ width: '100%', height: '100%' }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
              <span className="sr-only" aria-live="polite">
                {t('showing', {
                  shown: filteredNodes.length,
                  total: graph.nodes.length,
                  edges: filteredEdges.length,
                })}
                {selectedNode ? ` · ${selectedNode.label}` : ''}
              </span>
            </div>
          )}

          <div className="rounded-xl border bg-background p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t('legendTitle')}
            </p>
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {visibleSlotKeys.map((key) => {
                const [dayText = '', periodText = ''] = key.split(':');
                const slotIndex = slotIndexByKey.get(key) ?? 0;
                const label = slotLabelFrom(dayLabels, periodLabels, {
                  slotIndex,
                  day: Number(dayText),
                  period: Number(periodText),
                });
                return (
                  <span
                    key={key}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs"
                  >
                    <span
                      aria-hidden
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: slotColor(key, slotIndex) }}
                    />
                    <span dir="auto">{label}</span>
                  </span>
                );
              })}
              {hasUnscheduledVisible ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: UNSCHEDULED_COLOR }}
                  />
                  {t('legendUnscheduled')}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <Card className="h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              {selectedNode ? <span dir="auto">{selectedNode.label}</span> : t('selectNode')}
            </CardTitle>
            <CardDescription>
              {selectedNode
                ? selectedNode.scheduled
                  ? t('scheduledAt', { slot: slotText(selectedNode) })
                  : tExplain('unscheduled')
                : t('selectNodeDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {selectedNode === null ? (
              <EmptyState
                icon={Network}
                title={t('selectNode')}
                description={t('selectNodeDescription')}
                className="border-0 bg-muted/30 py-8"
              />
            ) : (
              <div className="space-y-5">
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg border bg-muted/20 p-2">
                    <dt className="text-xs text-muted-foreground">{t('kindLabel')}</dt>
                    <dd className="mt-0.5 font-medium" dir="auto">
                      {tSchedules(`kinds.${selectedNode.kind}` as never)}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-2">
                    <dt className="text-xs text-muted-foreground">{t('durationLabel')}</dt>
                    <dd className="mt-0.5 font-medium tabular-nums" dir="auto">
                      ×{selectedNode.durationPeriods}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-2">
                    <dt className="text-xs text-muted-foreground">{t('doctorLabel')}</dt>
                    <dd className="mt-0.5 font-medium" dir="auto">
                      {selectedNode.doctorLabel || t('noDoctor')}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-2">
                    <dt className="text-xs text-muted-foreground">{t('groupsLabel')}</dt>
                    <dd className="mt-0.5 font-medium" dir="auto">
                      {selectedNode.groupLabels.join(', ') || '—'}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-2">
                    <dt className="text-xs text-muted-foreground">{t('roomLabel')}</dt>
                    <dd className="mt-0.5 font-medium" dir="auto">
                      {selectedNode.roomLabel || t('noRoom')}
                    </dd>
                  </div>
                </dl>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    {t('neighborsTitle', { count: selectedNeighbors.length })}
                  </h3>
                  {selectedNeighbors.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('noNeighbors')}</p>
                  ) : (
                    <>
                    {selectedNeighbors.length > 20 ? (
                      <div className="relative">
                        <Search
                          aria-hidden
                          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          value={neighborQuery}
                          onChange={(event) => setNeighborQuery(event.target.value)}
                          aria-label={t('neighborsSearchPlaceholder')}
                          placeholder={t('neighborsSearchPlaceholder')}
                          className="ps-9"
                        />
                      </div>
                    ) : null}
                    <ul className="max-h-72 space-y-1.5 overflow-y-auto contain-paint pe-1">
                      {neighborsWindow.visible.map(({ node, edge }) => (
                        <li key={node.sessionId}>
                          <button
                            type="button"
                            onClick={() => setSelectedId(node.sessionId)}
                            className={cn(
                              'w-full rounded-lg border bg-muted/20 px-2.5 py-2 text-start transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              node.sessionId === selectedId && 'ring-2 ring-ring',
                            )}
                          >
                            <span
                              className="flex items-center gap-1.5 text-sm font-medium"
                              dir="auto"
                            >
                              <span
                                aria-hidden
                                className="size-2.5 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: slotColor(node.slotKey, node.slotIndex),
                                }}
                              />
                              {node.label}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted-foreground" dir="auto">
                              {neighborReasonText(edge)}
                              {node.scheduled
                                ? ` · ${slotText(node)}`
                                : ` · ${tExplain('unscheduled')}`}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {neighborsWindow.hasMore ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground" aria-live="polite">
                          {t('neighborsShowing', {
                            shown: neighborsWindow.visible.length,
                            total: neighborsWindow.total,
                          })}
                        </span>
                        <ListShowMoreToggle
                          expanded={neighborsWindow.expanded}
                          onToggle={() => neighborsWindow.setExpanded((value) => !value)}
                          showMoreLabel={t('showMore')}
                          showLessLabel={t('showLess')}
                        />
                      </div>
                    ) : null}
                    </>
                  )}
                </section>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">{t('whyTitle')}</h3>
                  {explainLoading ? (
                    <div className="space-y-2" role="status" aria-label={tExplain('loading')}>
                      <Skeleton className="h-16 w-full" />
                      <Skeleton className="h-16 w-full" />
                      <p className="text-sm text-muted-foreground">{tExplain('loading')}</p>
                    </div>
                  ) : explainFailed || explainData === null ? (
                    <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                      <p className="flex items-center gap-2 text-sm">
                        <ShieldAlert className="size-4 text-destructive" />
                        {tExplain('loadError')}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setExplainNonce((value) => value + 1)}
                      >
                        {common('retry')}
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      <BlockedSlotsSection data={explainData} />
                      <ConstraintHitsSection data={explainData} />
                      <AlternativesSection data={explainData} />
                      <RoomEligibilitySection data={explainData} />
                    </div>
                  )}
                </section>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
