// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The app must still open when the build has no Clerk key. It used to throw on
 * import, which produced a blank page with no explanation — the worst possible
 * failure, because nothing on screen tells you what to fix.
 *
 * These tests stub the key away *before* the modules load, then assert the app
 * renders, explains itself, and still lets you plan.
 */

vi.mock('@clerk/react', () => ({
  useUser: () => {
    throw new Error('useUser must not be called without a ClerkProvider');
  },
  useClerk: () => {
    throw new Error('useClerk must not be called without a ClerkProvider');
  },
  ClerkProvider: () => {
    throw new Error('ClerkProvider must not be rendered without a key');
  },
  SignIn: () => {
    throw new Error('SignIn must not be rendered without a key');
  },
  SignUp: () => {
    throw new Error('SignUp must not be rendered without a key');
  },
}));

vi.mock('@/components/auth/ClerkAuthProvider', () => ({
  SignInPage: () => null,
  SignUpPage: () => null,
}));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', '');
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.innerWidth = 1440;
  window.innerHeight = 900;
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

/** Loads the modules fresh so the build-time key check runs again. */
async function loadApp() {
  const [{ default: App }, { isClerkConfigured }] = await Promise.all([
    import('../src/App'),
    import('../src/lib/auth-config'),
  ]);
  return { App, isClerkConfigured };
}

describe('key detection', () => {
  it('treats a missing key as unconfigured', async () => {
    const { isUsableClerkKey } = await import('../src/lib/auth-config');
    expect(isUsableClerkKey('')).toBe(false);
    expect(isUsableClerkKey(undefined)).toBe(false);
  });

  /**
   * The most likely real mistake: the key pasted into .env without the VITE_
   * prefix, so Vite never exposes it. That arrives here as undefined, and it
   * must not silently half-work.
   */
  it('rejects values that are not real publishable keys', async () => {
    const { isUsableClerkKey } = await import('../src/lib/auth-config');
    expect(isUsableClerkKey('sk_test_abc123456789')).toBe(false);
    expect(isUsableClerkKey('pk_test_placeholder')).toBe(false);
    expect(isUsableClerkKey('your_key_here')).toBe(false);
    expect(isUsableClerkKey('   ')).toBe(false);
  });

  it('accepts properly formed test and live keys', async () => {
    const { isUsableClerkKey } = await import('../src/lib/auth-config');
    expect(isUsableClerkKey('pk_test_dGVzdC1jbGVyay1pbnN0YW5jZS5jbGVyay5hY2NvdW50cy5kZXY')).toBe(true);
    expect(isUsableClerkKey('pk_live_YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo')).toBe(true);
  });
});

describe('the app still opens without Clerk', () => {
  it('renders the landing page instead of crashing', async () => {
    const { App, isClerkConfigured } = await loadApp();
    expect(isClerkConfigured).toBe(false);

    window.history.pushState({}, '', '/');
    render(<App />);

    // A crash here would surface as a thrown error, not a rendered page.
    expect(await screen.findByTestId('button-start-planning')).not.toBeNull();
  });

  it('does not offer sign-in links that cannot work', async () => {
    const { App } = await loadApp();
    window.history.pushState({}, '', '/');
    render(<App />);

    expect(await screen.findByTestId('landing-accounts-unavailable')).not.toBeNull();
    expect(screen.queryByTestId('button-continue-as-guest')).not.toBeNull();
  });

  it('opens the planner as a guest with a visible explanation', async () => {
    const { App } = await loadApp();
    window.history.pushState({}, '', '/');
    render(<App />);

    fireEvent.click(await screen.findByTestId('button-start-planning'));

    const banner = await screen.findByTestId('auth-offline-banner');
    expect(banner.getAttribute('role')).toBe('status');
    expect(banner.textContent).toContain('saved in this browser only');

    // The planner really is usable, not just painted.
    expect(await screen.findByTestId('button-dashboard-add-task')).not.toBeNull();
  });

  it('lets a guest create a task and keeps it', async () => {
    const { App } = await loadApp();
    window.history.pushState({}, '', '/');
    render(<App />);

    fireEvent.click(await screen.findByTestId('button-start-planning'));
    fireEvent.click(await screen.findByTestId('button-dashboard-add-task'));

    fireEvent.change(screen.getByTestId('input-task-title'), { target: { value: 'Read chapter 4' } });
    fireEvent.click(screen.getByTestId('button-save-task'));

    await waitFor(() => expect(screen.queryByTestId('input-task-title')).toBeNull());
    expect(screen.getByText('Read chapter 4')).not.toBeNull();
  });

  it('shows the banner in the workspace, not only on the landing page', async () => {
    const { App } = await loadApp();
    // A guest session already in progress, e.g. after a reload.
    window.sessionStorage.setItem('productivio:guest-session-v1', 'active');
    window.history.pushState({}, '', '/tasks');
    render(<App />);

    expect(await screen.findByTestId('auth-offline-banner')).not.toBeNull();
  });
});
