// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import AppearanceSettings from '../src/components/settings/AppearanceSettings';
import { ThemeProvider } from '../src/lib/theme-provider';

const css = readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('seasonal palette marks', () => {
  it('uses a distinct icon tile for every palette instead of circular swatches', async () => {
    render(
      <ThemeProvider>
        <AppearanceSettings />
      </ThemeProvider>,
    );

    await screen.findByTestId('section-appearance');
    for (const id of ['classic', 'spring', 'summer', 'autumn', 'winter']) {
      const button = screen.getByTestId(`button-palette-${id}`);
      const mark = button.querySelector('span.grid');

      expect(button.querySelector('svg')).not.toBeNull();
      expect(mark?.classList.contains('rounded-xl')).toBe(true);
      expect(mark?.classList.contains('rounded-full')).toBe(false);
    }
  });

  it('adds subtle seasonal motion and respects reduced-motion preferences', () => {
    for (const season of ['winter']) {
      expect(css).not.toContain(`html[data-palette='${season}'] #root::before`);
      expect(css).not.toContain(`html[data-palette='${season}'] #root::after`);
    }

    expect(css).toContain('.spring-world-backdrop');
    expect(css).toContain('.summer-world-backdrop');
    expect(css).toContain('.autumn-world-backdrop');
    expect(css).toContain('.winter-world-backdrop');
    expect(css).toContain('@keyframes spring-child-hop');
    expect(css).toContain('@keyframes summer-sun-glow');
    expect(css).toContain('@keyframes autumn-leaf-fall');
    expect(css).toContain('@keyframes winter-flake-turn');
    expect(css).toContain('@keyframes winter-snowfall-drift');
    const reducedMotion = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reducedMotion).toContain('[data-workspace-root]');
    expect(reducedMotion).toContain('animation: none !important');
    expect(reducedMotion).toContain('.spring-world-dialog');
    expect(reducedMotion).toContain('.summer-world-dialog');
    expect(reducedMotion).toContain('.autumn-world-dialog');
    expect(reducedMotion).toContain('.winter-world-dialog');
  });
});
