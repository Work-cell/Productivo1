// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SpringWorld, SpringWorldBackdrop } from '../src/components/seasonal/SpringWorld';

const userId = 'spring-world-test-user';

function renderGarden() {
  return render(
    <SpringWorld userId={userId} open onOpenChange={() => {}} />,
  );
}

function mockDropPoint(scene: SVGSVGElement, x = 520, y = 500) {
  Object.defineProperty(scene, 'createSVGPoint', {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      matrixTransform: () => ({ x, y }),
    }),
  });
  Object.defineProperty(scene, 'getScreenCTM', {
    configurable: true,
    value: () => ({ inverse: () => ({}) }),
  });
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

describe('Spring crayon garden', () => {
  it('covers the viewport without letterboxing the ambient drawing', () => {
    render(<SpringWorldBackdrop />);
    const backdrop = screen.getByTestId('spring-world-backdrop');

    expect(backdrop.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice');
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
  });

  it("connects the child's legs to the body", () => {
    renderGarden();
    const bodyAndLegs = screen.getByTestId('spring-child').querySelector('path');
    expect(bodyAndLegs?.getAttribute('d')).toContain('M-1 81l-31 43');
    expect(bodyAndLegs?.getAttribute('d')).toContain('M-1 81l27 44');
  });

  it('blooms and waters flowers with visible growth feedback', () => {
    renderGarden();

    const flower = screen.getByTestId('spring-flower-flower-1');
    fireEvent.click(screen.getByTestId('spring-water-tool'));
    fireEvent.click(flower);
    fireEvent.click(flower);

    expect(flower.getAttribute('aria-label')).toContain('fully grown');
    expect(screen.getByTestId('spring-world-status').textContent).toContain('full grown');
  });

  it('plants seeds by drag and keeps creations when the workspace remounts', async () => {
    const firstRender = renderGarden();
    const scene = screen.getByTestId('spring-garden-scene') as unknown as SVGSVGElement;
    mockDropPoint(scene);

    dispatchPointer(screen.getByTestId('spring-seed-tray'), 'pointerdown', 20, 20);
    dispatchPointer(scene, 'pointermove', 40, 40);
    dispatchPointer(scene, 'pointerup', 40, 40);

    expect(screen.getByTestId('spring-flower-count').textContent).toContain('5/24');
    await waitFor(() => {
      expect(window.localStorage.getItem(`productivio:student:${userId}:spring-garden-v1`)).not.toBeNull();
    });

    firstRender.unmount();
    renderGarden();

    expect(screen.getByTestId('spring-flower-count').textContent).toContain('5/24');
  });

  it('offers keyboard planting and playful child and butterfly reactions', () => {
    renderGarden();
    fireEvent.keyDown(screen.getByTestId('spring-seed-tray'), { key: 'Enter' });
    expect(screen.getByTestId('spring-plant-tool').getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('spring-garden-soil'), { key: 'Enter' });
    expect(screen.getByTestId('spring-flower-count').textContent).toContain('5/24');

    fireEvent.click(screen.getByTestId('spring-butterfly'));
    expect(screen.getByTestId('spring-world-status').textContent).toContain('fluttering');
    fireEvent.click(screen.getByTestId('spring-child'));
    expect(screen.getByTestId('spring-world-status').textContent).toContain('waves and jumps');
  });

  it('caps the number of flowers and can reset the garden', () => {
    renderGarden();
    const scene = screen.getByTestId('spring-garden-scene') as unknown as SVGSVGElement;
    mockDropPoint(scene);
    const soil = scene.querySelector('[data-grass]') as SVGPathElement;
    const plantTool = screen.getByTestId('spring-plant-tool');

    for (let index = 0; index < 20; index += 1) {
      fireEvent.click(plantTool);
      fireEvent.click(soil);
    }
    expect(screen.getByTestId('spring-flower-count').textContent).toContain('24/24');

    fireEvent.click(plantTool);
    fireEvent.click(soil);
    expect(screen.getByTestId('spring-flower-count').textContent).toContain('24/24');
    expect(screen.getByTestId('spring-world-status').textContent).toContain('garden is full');

    fireEvent.click(screen.getByTestId('spring-reset-garden'));
    expect(screen.getByTestId('spring-flower-count').textContent).toContain('4/24');
  });
});
