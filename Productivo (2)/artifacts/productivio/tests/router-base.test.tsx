// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Route, Router } from 'wouter';
import { getRouterBasePath } from '../src/lib/router-base';

afterEach(cleanup);

describe('router base path', () => {
  it('does not treat a relative asset base as a route prefix', () => {
    expect(getRouterBasePath('./')).toBe('');
  });

  it('preserves absolute deployment prefixes', () => {
    expect(getRouterBasePath('/planner/')).toBe('/planner');
    expect(getRouterBasePath('/')).toBe('');
  });

  it('matches the root route when the build uses relative assets', () => {
    window.history.pushState({}, '', '/');

    render(
      <Router base={getRouterBasePath('./')}>
        <Route path="/" component={() => <div data-testid="root-route" />} />
      </Router>,
    );

    expect(screen.getByTestId('root-route')).not.toBeNull();
  });
});
