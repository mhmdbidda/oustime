/**
 * Fit-to-view math for the conflict graph canvas.
 *
 * Pure helpers (no DOM, no d3) so the bounding-box → transform calculation
 * can be unit-tested directly. A transform maps graph coordinates to
 * screen coordinates: `screen = graph * k + (x, y)`, matching the canvas
 * `translate(tr.x, tr.y); scale(tr.k)` used by the visualizer.
 */

export interface GraphPoint {
  x: number;
  y: number;
}

export interface GraphBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface GraphViewport {
  width: number;
  height: number;
}

export interface FitTransform {
  x: number;
  y: number;
  k: number;
}

export interface FitOptions {
  /** Inset (screen px) kept clear on every side of the viewport. */
  padding?: number;
  /** Smallest scale fit may choose (very large graphs stay dense). */
  minScale?: number;
  /** Largest scale fit may choose (tiny graphs are not blown up). */
  maxScale?: number;
}

export const DEFAULT_FIT_PADDING = 48;
export const DEFAULT_FIT_MIN_SCALE = 0.08;
export const DEFAULT_FIT_MAX_SCALE = 2.5;

/**
 * Axis-aligned bounding box of `points`, expanded by `nodeRadius` on every
 * side so node discs (not just centers) fit inside the viewport.
 * Returns `null` for an empty point list.
 */
export function computeBounds(
  points: readonly GraphPoint[],
  nodeRadius = 0,
): GraphBounds | null {
  if (points.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  if (!Number.isFinite(minX)) return null;
  const pad = Math.max(0, nodeRadius);
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Width/height of a bounding box (0 for a single point with no radius). */
export function boundsSize(bounds: GraphBounds): { width: number; height: number } {
  return {
    width: Math.max(0, bounds.maxX - bounds.minX),
    height: Math.max(0, bounds.maxY - bounds.minY),
  };
}

/**
 * Transform that centers `bounds` in `viewport` with `padding` kept clear
 * on every side. The scale is clamped to `[minScale, maxScale]` so a
 * single node is centered at a readable size and a huge graph does not
 * collapse to invisible dots. An empty/invalid bounds or viewport yields
 * the identity transform.
 */
export function computeFitTransform(
  bounds: GraphBounds | null,
  viewport: GraphViewport,
  options: FitOptions = {},
): FitTransform {
  const identity: FitTransform = { x: 0, y: 0, k: 1 };
  if (!bounds) return identity;
  const viewportWidth = viewport.width;
  const viewportHeight = viewport.height;
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)) return identity;
  if (viewportWidth <= 0 || viewportHeight <= 0) return identity;

  const padding = Math.max(0, options.padding ?? DEFAULT_FIT_PADDING);
  const minScale = options.minScale ?? DEFAULT_FIT_MIN_SCALE;
  const maxScale = options.maxScale ?? DEFAULT_FIT_MAX_SCALE;

  const { width, height } = boundsSize(bounds);
  const availableWidth = Math.max(1, viewportWidth - padding * 2);
  const availableHeight = Math.max(1, viewportHeight - padding * 2);

  let k = maxScale;
  if (width > 0) k = Math.min(k, availableWidth / width);
  if (height > 0) k = Math.min(k, availableHeight / height);
  k = Math.max(minScale, Math.min(maxScale, k));
  if (!Number.isFinite(k) || k <= 0) return identity;

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    x: viewportWidth / 2 - centerX * k,
    y: viewportHeight / 2 - centerY * k,
    k,
  };
}

/** Convenience: fit a point set (e.g. simulation nodes) into a viewport. */
export function fitTransformToPoints(
  points: readonly GraphPoint[],
  viewport: GraphViewport,
  options: FitOptions & { nodeRadius?: number } = {},
): FitTransform {
  const bounds = computeBounds(points, options.nodeRadius ?? 0);
  return computeFitTransform(bounds, viewport, options);
}
