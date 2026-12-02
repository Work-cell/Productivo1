// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ComputerPanel } from '../src/components/computer/ComputerPanel';

vi.mock('@clerk/react', () => ({
  useUser: () => ({ isLoaded: true, isSignedIn: true, user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

/** Mirrors how the workspace owns the open/closed state. */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="outside-button" onClick={() => setOpen(true)}>Open</button>
      <input data-testid="typing-field" />
      <ComputerPanel open={open} onRequestOpen={() => setOpen(true)} onClose={() => setOpen(false)} />
    </>
  );
}

const pressAltA = (target: EventTarget = window) => {
  fireEvent.keyDown(target, { key: 'a', altKey: true });
};

beforeEach(() => {
  window.localStorage.clear();
  window.innerWidth = 1440;
  window.innerHeight = 900;
});

afterEach(() => {
  cleanup();
});

describe('Productivio Computer panel', () => {
  it('stays hidden until summoned', () => {
    render(<Harness />);
    expect(screen.queryByTestId('computer-panel')).toBeNull();
  });

  it('opens with Alt + A while the page has focus', async () => {
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());
  });

  it('closes again when Alt + A is pressed a second time', async () => {
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());
    pressAltA();
    await waitFor(() => expect(screen.queryByTestId('computer-panel')).toBeNull());
  });

  it('does not hijack Alt + A while the user is typing', async () => {
    render(<Harness />);
    const field = screen.getByTestId('typing-field');
    fireEvent.keyDown(field, { key: 'a', altKey: true });
    expect(screen.queryByTestId('computer-panel')).toBeNull();
  });

  it('ignores a bare "a" so ordinary typing is unaffected', () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: 'a' });
    expect(screen.queryByTestId('computer-panel')).toBeNull();
  });

  it('minimizes without discarding the panel or its state', async () => {
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());

    fireEvent.click(screen.getByTestId('button-computer-minimize'));

    // The panel still exists and remembers it is minimized.
    const panel = screen.getByTestId('computer-panel');
    expect(panel.getAttribute('data-state')).toBe('minimized');
    expect(screen.getByTestId('computer-minimized-body')).not.toBeNull();

    fireEvent.click(screen.getByTestId('button-computer-restore'));
    expect(screen.getByTestId('computer-panel').getAttribute('data-state')).toBe('open');
    expect(screen.getByTestId('computer-operation-IMPROVE_SCHEDULE')).not.toBeNull();
  });

  it('closes from the header button', async () => {
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-computer-close'));
    await waitFor(() => expect(screen.queryByTestId('computer-panel')).toBeNull());
  });

  it('opens every operation, and explains when the planner is not connected', async () => {
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());

    // This harness supplies no snapshot, so the operation says it needs the
    // planner rather than pretending to run.
    fireEvent.click(screen.getByTestId('computer-operation-IMPROVE_SCHEDULE'));

    expect(screen.queryByTestId('computer-operation-placeholder')).toBeNull();
    expect(screen.getByTestId('computer-operation-unconnected')).not.toBeNull();
  });

  it('renders as a bottom sheet on a phone-sized viewport', async () => {
    window.innerWidth = 390;
    window.innerHeight = 844;
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());
    expect(screen.getByTestId('computer-backdrop')).not.toBeNull();
  });

  it('announces the state to assistive technology', async () => {
    render(<Harness />);
    pressAltA();
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());
    const panel = screen.getByTestId('computer-panel');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-labelledby')).toBe('computer-panel-title');
    expect(screen.getByRole('status')).not.toBeNull();
  });
});
