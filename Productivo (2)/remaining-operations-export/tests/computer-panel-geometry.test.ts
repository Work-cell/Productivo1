import { describe, expect, it } from 'vitest';
import {
  clampPosition,
  defaultPosition,
  PANEL_MARGIN,
  shouldUseSheetLayout,
} from '../src/lib/computer/panel-geometry';
import { COMPUTER_OPERATIONS, getOperation, availableOperations } from '../src/lib/computer/operations';

const SIZE = { width: 460, height: 520 };
const DESKTOP = { width: 1440, height: 900 };

describe('clampPosition', () => {
  it('leaves a position that already fits untouched', () => {
    expect(clampPosition({ x: 200, y: 120 }, SIZE, DESKTOP)).toEqual({ x: 200, y: 120 });
  });

  it('keeps the panel fully inside the viewport on the right and bottom edges', () => {
    const clamped = clampPosition({ x: 5000, y: 5000 }, SIZE, DESKTOP);
    expect(clamped.x).toBe(DESKTOP.width - SIZE.width - PANEL_MARGIN);
    expect(clamped.y).toBe(DESKTOP.height - SIZE.height - PANEL_MARGIN);
  });

  it('refuses to drag the panel past the top-left edge', () => {
    expect(clampPosition({ x: -400, y: -400 }, SIZE, DESKTOP)).toEqual({
      x: PANEL_MARGIN,
      y: PANEL_MARGIN,
    });
  });

  it('pins the panel to the margin when the viewport is smaller than the panel', () => {
    const tiny = { width: 320, height: 400 };
    expect(clampPosition({ x: 999, y: 999 }, SIZE, tiny)).toEqual({
      x: PANEL_MARGIN,
      y: PANEL_MARGIN,
    });
  });

  it('pulls a stored position back into view after the window shrinks', () => {
    const stored = { x: 900, y: 300 };
    const shrunk = { width: 900, height: 700 };
    const clamped = clampPosition(stored, SIZE, shrunk);
    expect(clamped.x).toBeLessThanOrEqual(shrunk.width - SIZE.width - PANEL_MARGIN);
    expect(clamped.y).toBeLessThanOrEqual(shrunk.height - SIZE.height - PANEL_MARGIN);
  });
});

describe('defaultPosition', () => {
  it('centres the panel horizontally on a desktop viewport', () => {
    const position = defaultPosition(SIZE, DESKTOP);
    const centre = position.x + SIZE.width / 2;
    expect(Math.abs(centre - DESKTOP.width / 2)).toBeLessThanOrEqual(1);
  });

  it('never returns a position outside the viewport', () => {
    for (const viewport of [DESKTOP, { width: 820, height: 620 }, { width: 360, height: 640 }]) {
      const position = defaultPosition(SIZE, viewport);
      expect(position.x).toBeGreaterThanOrEqual(PANEL_MARGIN);
      expect(position.y).toBeGreaterThanOrEqual(PANEL_MARGIN);
    }
  });
});

describe('shouldUseSheetLayout', () => {
  it('floats on wide screens and becomes a sheet on phones', () => {
    expect(shouldUseSheetLayout({ width: 1440, height: 900 })).toBe(false);
    expect(shouldUseSheetLayout({ width: 900, height: 700 })).toBe(false);
    expect(shouldUseSheetLayout({ width: 390, height: 844 })).toBe(true);
  });
});

describe('operation registry', () => {
  it('exposes all six operations from the specification', () => {
    const ids = ['OPTIMIZE_WEEK', 'FIND_SUITABLE_TIME', 'ADD_TASK', 'REORGANIZE_DAY', 'RESOLVE_CONFLICTS', 'PREFERENCES'];
    for (const id of ids) {
      expect(getOperation(id as Parameters<typeof getOperation>[0])).toBeDefined();
    }
  });

  it('only lists an operation once it can really run', () => {
    // Every operation now has a handler and a panel behind it, so all six are
    // ready. The gate still exists: an entry added without a handler must stay
    // `available: false` until that handler lands.
    expect(availableOperations().map(operation => operation.id)).toEqual([
      'FIND_SUITABLE_TIME',
      'OPTIMIZE_WEEK',
      'ADD_TASK',
      'REORGANIZE_DAY',
      'RESOLVE_CONFLICTS',
      'PREFERENCES',
    ]);
  });

  it('keeps unfinished operations unavailable and explains why', () => {
    for (const operation of COMPUTER_OPERATIONS) {
      if (operation.available) continue;
      expect(operation.unavailableReason).toBeTruthy();
    }
    // A ready operation must not carry a "not built yet" excuse.
    for (const operation of availableOperations()) {
      expect(operation.unavailableReason).toBeUndefined();
    }
  });

  it('marks every operation ready only when it has a reason-free entry', () => {
    const unfinished = COMPUTER_OPERATIONS.filter(operation => !operation.available);
    expect(unfinished.map(operation => operation.id)).toEqual([]);
  });
});
