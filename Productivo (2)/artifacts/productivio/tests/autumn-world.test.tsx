// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AutumnWorld, AutumnWorldBackdrop } from '../src/components/seasonal/AutumnWorld';

const userId = 'autumn-world-test-user';

function renderForest() {
  return render(<AutumnWorld userId={userId} open onOpenChange={() => {}} />);
}

function mockScenePoint(scene: SVGSVGElement) {
  Object.defineProperty(scene, 'createSVGPoint', {
    configurable: true,
    value: () => {
      const point = {
        x: 0,
        y: 0,
        matrixTransform() {
          return { x: this.x, y: this.y };
        },
      };
      return point;
    },
  });
  Object.defineProperty(scene, 'getScreenCTM', {
    configurable: true,
    value: () => ({ inverse: () => ({}) }),
  });
  Object.defineProperty(scene, 'setPointerCapture', { configurable: true, value: () => {} });
  Object.defineProperty(scene, 'hasPointerCapture', { configurable: true, value: () => false });
  Object.defineProperty(scene, 'releasePointerCapture', { configurable: true, value: () => {} });
}

function dispatchPointer(target: Element, type: string, x: number, y: number) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  act(() => target.dispatchEvent(event));
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('Autumn leaf forest', () => {
  it('covers the ambient viewport with a forest scene', () => {
    render(<AutumnWorldBackdrop />);
    const backdrop = screen.getByTestId('autumn-world-backdrop');
    expect(backdrop.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice');
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
  });

  it('collects leaves, creates piles, scatters them, and plants growing trees', () => {
    renderForest();
    const leaf = screen.getByTestId('autumn-falling-leaf-1');
    const originalLeaf = leaf.getAttribute('transform');
    fireEvent.click(leaf);
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('7 leaves');
    expect(leaf.getAttribute('transform')).not.toBe(originalLeaf);

    const scene = screen.getByTestId('autumn-forest-scene') as unknown as SVGSVGElement;
    mockScenePoint(scene);
    fireEvent.click(screen.getByTestId('autumn-forest-floor'), { clientX: 460, clientY: 580 });
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('4 leaves');
    expect(document.querySelectorAll('.autumn-leaf-pile')).toHaveLength(1);

    fireEvent.click(document.querySelector('.autumn-leaf-pile') as Element);
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('7 leaves');
    expect(document.querySelectorAll('.autumn-leaf-pile')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('autumn-plant-tool'));
    fireEvent.click(screen.getByTestId('autumn-forest-floor'));
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('3/10 trees');
    const sapling = document.querySelectorAll('[data-testid^="autumn-tree-tree-"]').item(2);
    expect(sapling).not.toBeNull();
    fireEvent.click(sapling as Element);
    expect(sapling?.getAttribute('aria-label')).toContain('growth 2 of 4');
  });

  it('rakes through a pile and discovers the woodland animal and mushroom', () => {
    renderForest();
    const scene = screen.getByTestId('autumn-forest-scene') as unknown as SVGSVGElement;
    mockScenePoint(scene);
    fireEvent.click(screen.getByTestId('autumn-forest-floor'), { clientX: 460, clientY: 580 });
    const rake = screen.getByTestId('autumn-rake');
    dispatchPointer(rake, 'pointerdown', 510, 547);
    dispatchPointer(scene, 'pointermove', 460, 490);
    dispatchPointer(scene, 'pointerup', 460, 490);
    expect(document.querySelectorAll('.autumn-leaf-pile')).toHaveLength(0);
    expect(screen.getByTestId('autumn-world-status').textContent).toContain('scatters 3 leaves');

    fireEvent.click(screen.getByTestId('autumn-squirrel'));
    fireEvent.click(screen.getByTestId('autumn-mushroom'));
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('2 seeds');
    expect(screen.getByTestId('autumn-world-status').textContent).toContain('spotted mushroom');
  });

  it('preserves the forest between mounts and supports a clean reset', async () => {
    const firstRender = renderForest();
    fireEvent.click(screen.getByTestId('autumn-squirrel'));
    await waitFor(() => {
      expect(window.localStorage.getItem(`productivio:student:${userId}:autumn-forest-v1`)).not.toBeNull();
    });
    firstRender.unmount();
    renderForest();
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('2 seeds');
    fireEvent.click(screen.getByTestId('autumn-reset-world'));
    expect(screen.getByTestId('autumn-world-count').textContent).toContain('1 seeds');
  });
});
