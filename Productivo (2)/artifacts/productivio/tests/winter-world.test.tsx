// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WinterWorld, WinterWorldBackdrop } from '../src/components/seasonal/WinterWorld';

const userId = 'winter-world-test-user';

function renderWinter() {
  return render(<WinterWorld userId={userId} open onOpenChange={() => {}} />);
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

describe('Winter snowy world', () => {
  it('covers the ambient viewport and includes a cosy cabin and snowy scene', () => {
    render(<WinterWorldBackdrop />);
    const backdrop = screen.getByTestId('winter-world-backdrop');
    expect(backdrop.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice');
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('.winter-cabin')).not.toBeNull();
  });

  it('builds multiple snowmen, stacks balls, and adds each accessory', () => {
    renderWinter();
    fireEvent.click(screen.getByTestId('winter-add-snowman'));
    fireEvent.click(screen.getByTestId('winter-add-snowball'));
    fireEvent.click(screen.getByTestId('winter-add-snowball'));
    fireEvent.click(screen.getByTestId('winter-accessory-carrot'));
    fireEvent.click(screen.getByTestId('winter-accessory-coal'));
    fireEvent.click(screen.getByTestId('winter-accessory-hat'));
    fireEvent.click(screen.getByTestId('winter-accessory-scarf'));

    const firstSnowman = document.querySelector('[data-snowballs="3"]');
    expect(firstSnowman?.getAttribute('data-accessories')).toBe('carrot coal hat scarf');
    fireEvent.click(screen.getByTestId('winter-add-snowman'));
    const snowmen = document.querySelectorAll('.winter-snowman');
    expect(snowmen).toHaveLength(2);
    expect(snowmen.item(0).getAttribute('transform')).not.toBe(snowmen.item(1).getAttribute('transform'));
  });

  it('creates snow trails, builds forts, discovers the fox, and supports dragging', () => {
    renderWinter();
    fireEvent.click(screen.getByTestId('winter-snowflake-1'));
    fireEvent.click(screen.getByTestId('winter-add-fort-block'));
    fireEvent.click(screen.getByTestId('winter-fox'));
    expect(screen.getByTestId('winter-world-count').textContent).toContain('1 trails');
    expect(screen.getByTestId('winter-world-count').textContent).toContain('1/16 fort blocks');
    expect(screen.getByTestId('winter-world-status').textContent).toContain('tiny tracks');

    fireEvent.click(screen.getByTestId('winter-add-snowman'));
    const scene = screen.getByTestId('winter-snow-scene') as unknown as SVGSVGElement;
    mockScenePoint(scene);
    const snowman = document.querySelector('.winter-snowman') as Element;
    dispatchPointer(snowman, 'pointerdown', 280, 496);
    dispatchPointer(scene, 'pointermove', 360, 496);
    dispatchPointer(scene, 'pointerup', 360, 496);
    expect(snowman.getAttribute('transform')).toBe('translate(300 0)');

    dispatchPointer(screen.getByTestId('winter-snowball-source'), 'pointerdown', 90, 565);
    dispatchPointer(scene, 'pointermove', 620, 520);
    expect(document.querySelector('.winter-drag-snowball')?.getAttribute('transform')).toBe('translate(620 520)');
    dispatchPointer(scene, 'pointerup', 620, 520);
    expect(document.querySelector('.winter-drag-snowball')).toBeNull();
    expect(screen.getByTestId('winter-world-count').textContent).toContain('2/8 snowmen');
  });

  it('persists creations across mounts and resets to a fresh snowfield', async () => {
    const firstRender = renderWinter();
    fireEvent.click(screen.getByTestId('winter-add-snowman'));
    fireEvent.click(screen.getByTestId('winter-add-fort-block'));
    await waitFor(() => {
      expect(window.localStorage.getItem(`productivio:student:${userId}:winter-snow-world-v1`)).not.toBeNull();
    });
    firstRender.unmount();
    renderWinter();
    expect(screen.getByTestId('winter-world-count').textContent).toContain('1/8 snowmen');
    fireEvent.click(screen.getByTestId('winter-reset-world'));
    expect(screen.getByTestId('winter-world-count').textContent).toContain('0/8 snowmen');
    expect(screen.getByTestId('winter-world-count').textContent).toContain('0/16 fort blocks');
  });
});
