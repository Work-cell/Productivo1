// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SummerWorld, SummerWorldBackdrop } from '../src/components/seasonal/SummerWorld';

const userId = 'summer-world-test-user';

function renderPlayground() {
  return render(<SummerWorld userId={userId} open onOpenChange={() => {}} />);
}

function mockDropPoint(scene: SVGSVGElement, x: number, y: number) {
  Object.defineProperty(scene, 'createSVGPoint', {
    configurable: true,
    value: () => {
      const point = {
        x: 0,
        y: 0,
        matrixTransform() {
          return { x: this.x || x, y: this.y || y };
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

describe('Summer sunny playground', () => {
  it('fills the ambient viewport and exposes an interactive beach scene', () => {
    render(<SummerWorldBackdrop />);
    const backdrop = screen.getByTestId('summer-world-backdrop');
    expect(backdrop.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice');
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
  });

  it('builds and stacks sand, grows flowers, pops bubbles, and discovers a crab', () => {
    renderPlayground();

    fireEvent.click(screen.getByTestId('summer-add-sand'));
    fireEvent.click(screen.getByTestId('summer-add-sand'));
    expect(screen.getByTestId('summer-castle-count').textContent).toContain('1/10');
    expect(document.querySelector('.summer-sandcastle')?.getAttribute('data-level')).toBe('2');

    fireEvent.click(screen.getByTestId('summer-flower-1'));
    expect(screen.getByTestId('summer-flower-1').classList.contains('summer-flower--1')).toBe(true);

    fireEvent.click(screen.getByTestId('summer-bubble-0'));
    expect(screen.getByTestId('summer-castle-count').textContent).toContain('1 bubbles popped');
    expect(screen.getByTestId('summer-bubble-0').classList.contains('summer-bubble--pop')).toBe(true);

    fireEvent.click(screen.getByTestId('summer-butterfly'));
    expect(screen.getByTestId('summer-butterfly').getAttribute('transform')).toBe('translate(142 505)');
    fireEvent.click(screen.getByTestId('summer-crab'));
    expect(screen.getByTestId('summer-crab-discovered')).toBeTruthy();
  });

  it('allows keyboard cloud movement and pointer-drag sand placement', () => {
    renderPlayground();
    const cloud = screen.getByTestId('summer-cloud-1');
    fireEvent.keyDown(cloud, { key: 'ArrowRight' });
    expect(cloud.getAttribute('transform')).toBe('translate(289 98)');

    const scene = screen.getByTestId('summer-playground-scene') as unknown as SVGSVGElement;
    mockDropPoint(scene, 520, 480);
    dispatchPointer(cloud, 'pointerdown', 100, 98);
    dispatchPointer(scene, 'pointermove', 160, 98);
    dispatchPointer(scene, 'pointerup', 160, 98);
    expect(cloud.getAttribute('transform')).toBe('translate(349 98)');

    dispatchPointer(screen.getByTestId('summer-sand-scoop'), 'pointerdown', 10, 10);
    dispatchPointer(scene, 'pointerup', 520, 480);
    expect(screen.getByTestId('summer-castle-count').textContent).toContain('1/10');
  });

  it('persists playground creations when the workspace remounts', async () => {
    const firstRender = renderPlayground();
    fireEvent.click(screen.getByTestId('summer-add-sand'));
    await waitFor(() => {
      expect(window.localStorage.getItem(`productivio:student:${userId}:summer-playground-v1`)).not.toBeNull();
    });

    firstRender.unmount();
    renderPlayground();
    expect(screen.getByTestId('summer-castle-count').textContent).toContain('1/10');
  });
});
