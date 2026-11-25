/**
 * Position maths for the floating Productivio Computer panel.
 *
 * Kept separate from the React component so the clamping rules can be tested
 * directly: the panel must never be draggable off-screen, and a viewport that
 * shrinks (or a phone rotation) must pull it back into view.
 */

export type PanelPoint = { x: number; y: number };
export type PanelSize = { width: number; height: number };
export type Viewport = { width: number; height: number };

/** Gap kept between the panel and the viewport edge. */
export const PANEL_MARGIN = 12;

/**
 * Smallest viewport the panel will be laid out in pixels-wise; below this the
 * caller should switch to the full-screen presentation instead.
 */
export const PANEL_MIN_VIEWPORT_WIDTH = 640;

/**
 * Clamps a desired top-left position so the whole panel stays inside the
 * viewport, leaving `PANEL_MARGIN` of breathing room where possible.
 *
 * When the viewport is smaller than the panel plus margins there is no position
 * that satisfies both edges; in that case the panel is pinned to the margin so
 * at least its top-left content stays reachable.
 */
export function clampPosition(point: PanelPoint, size: PanelSize, viewport: Viewport): PanelPoint {
  const maxX = Math.max(PANEL_MARGIN, viewport.width - size.width - PANEL_MARGIN);
  const maxY = Math.max(PANEL_MARGIN, viewport.height - size.height - PANEL_MARGIN);
  const x = Math.min(Math.max(point.x, PANEL_MARGIN), Math.max(maxX, PANEL_MARGIN));
  const y = Math.min(Math.max(point.y, PANEL_MARGIN), Math.max(maxY, PANEL_MARGIN));
  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * The default resting place: horizontally centred, a comfortable distance below
 * the workspace header. Uses the same clamp so it is always valid.
 */
export function defaultPosition(size: PanelSize, viewport: Viewport): PanelPoint {
  const x = (viewport.width - size.width) / 2;
  const y = Math.min(96, Math.max(PANEL_MARGIN, viewport.height - size.height - PANEL_MARGIN));
  return clampPosition({ x, y }, size, viewport);
}

/** True when the viewport is too narrow for a floating panel. */
export const shouldUseSheetLayout = (viewport: Viewport): boolean =>
  viewport.width < PANEL_MIN_VIEWPORT_WIDTH;
