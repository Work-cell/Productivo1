// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ThemeProvider } from '../src/lib/theme-provider';

vi.mock('@clerk/react', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      id: 'task-computer-user',
      fullName: 'Riley Student',
      primaryEmailAddress: { emailAddress: 'riley@example.edu' },
    },
  }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

vi.mock('@/components/auth/ClerkAuthProvider', () => ({
  SignInPage: () => null,
  SignUpPage: () => null,
}));

const USER = 'task-computer-user';
const prefix = `productivio:student:${encodeURIComponent(USER)}:`;

const dateOffset = (days: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

beforeEach(() => {
  window.localStorage.clear();
  for (const key of ['tasks', 'events', 'projects']) {
    window.localStorage.setItem(`${prefix}${key}`, JSON.stringify([]));
  }
  window.localStorage.setItem(`${prefix}focus-mode`, 'false');
  window.localStorage.setItem(`${prefix}dense-layout`, 'false');
  window.localStorage.setItem(`${prefix}week-start`, 'monday');
  window.history.pushState({}, '', '/tasks');
});

afterEach(() => {
  cleanup();
});

describe('tasks created in the Tasks tab', () => {
  it('can be scheduled by the Computer using the same task estimate and deadline', async () => {
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId('button-task-add'));
    fireEvent.change(await screen.findByTestId('input-task-title'), {
      target: { value: 'Chemistry review' },
    });
    fireEvent.change(screen.getByTestId('input-task-date'), { target: { value: dateOffset(10) } });
    fireEvent.change(screen.getByTestId('input-task-duration'), { target: { value: '60' } });
    fireEvent.change(screen.getByTestId('input-task-earliest'), { target: { value: dateOffset(1) } });
    fireEvent.click(screen.getByTestId('checkbox-task-splittable'));
    fireEvent.click(screen.getByTestId('button-priority-high'));
    fireEvent.click(screen.getByTestId('button-save-task'));

    await waitFor(() => {
      const tasks = JSON.parse(window.localStorage.getItem(`${prefix}tasks`) ?? '[]');
      expect(tasks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            title: 'Chemistry review',
            durationMinutes: 60,
            remainingMinutes: 60,
            earliestStart: dateOffset(1),
            splittable: true,
            priority: 'high',
          }),
        ]),
      );
    });

    fireEvent.click(screen.getByTestId('button-open-computer'));
    fireEvent.click(await screen.findByTestId('computer-operation-FIND_SUITABLE_TIME'));

    const taskSelect = await screen.findByTestId('select-find-task');
    const createdOption = Array.from((taskSelect as HTMLSelectElement).options).find(
      option => option.textContent?.includes('Chemistry review'),
    );
    expect(createdOption).toBeDefined();
    fireEvent.change(taskSelect, { target: { value: createdOption?.value } });
    fireEvent.click(screen.getByTestId('button-find-times'));

    await waitFor(() => expect(screen.getByTestId('find-time-proposal')).not.toBeNull());
    expect(screen.getByTestId('find-time-status').textContent).toContain('success');
    fireEvent.click(screen.getByTestId('button-find-time-apply'));
    await waitFor(() => expect(screen.getByTestId('find-time-applied')).not.toBeNull());
  });
});
