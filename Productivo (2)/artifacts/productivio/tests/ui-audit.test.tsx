// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

vi.mock('@clerk/react', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      id: 'ui-audit-user',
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

const USER = 'ui-audit-user';
const prefix = `productivio:student:${encodeURIComponent(USER)}:`;

const save = (key: string, value: unknown) => {
  window.localStorage.setItem(`${prefix}${key}`, JSON.stringify(value));
};

/** Monday of the current week, so calendar assertions are stable. */
const mondayOfThisWeek = (): string => {
  const now = new Date();
  const day = now.getDay() === 0 ? 7 : now.getDay();
  const monday = new Date(now);
  monday.setDate(now.getDate() - (day - 1));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(
    monday.getDate(),
  ).padStart(2, '0')}`;
};

const TODAY = mondayOfThisWeek();

beforeEach(() => {
  window.localStorage.clear();
  window.innerWidth = 1440;
  window.innerHeight = 900;
  save('focus-mode', false);
  save('dense-layout', false);
  save('week-start', 'monday');
  save('tasks', [
    { id: 't1', title: 'Biology revision', dueDate: TODAY, category: 'Biology', priority: 'high', completed: false },
  ]);
  save('projects', []);
});

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('dark');
});

/* ------------------------------- calendar grid ------------------------------ */

describe('calendar shows work outside office hours', () => {
  /**
   * The grid used to hard-code 09:00–20:00. A session the Computer scheduled at
   * 07:00 was drawn above the first row and clipped: present in the data, but
   * invisible on the calendar.
   */
  it('renders an early-morning event inside the visible grid', async () => {
    save('events', [
      { id: 'early', title: 'Early run', date: TODAY, day: 1, startMinutes: 7 * 60, endMinutes: 8 * 60, color: 'teal' },
    ]);
    window.history.pushState({}, '', '/calendar');
    render(<App />);

    const event = await screen.findByTestId('button-calendar-event-early');
    expect(event).not.toBeNull();

    // The gutter must now label 7 AM, which it never did before the fix.
    expect(screen.getByText('7:00 AM')).not.toBeNull();
  });

  it('renders a late-evening event inside the visible grid', async () => {
    save('events', [
      { id: 'late', title: 'Night reading', date: TODAY, day: 1, startMinutes: 21 * 60, endMinutes: 22 * 60, color: 'teal' },
    ]);
    window.history.pushState({}, '', '/calendar');
    render(<App />);

    expect(await screen.findByTestId('button-calendar-event-late')).not.toBeNull();
    // 21:00 is the last labelled hour before the extra hour added for the event.
    expect(screen.getByText('9:00 PM')).not.toBeNull();
  });

  it('keeps the normal 09:00–20:00 range when nothing needs more', async () => {
    save('events', [
      { id: 'normal', title: 'Lab', date: TODAY, day: 1, startMinutes: 10 * 60, endMinutes: 11 * 60, color: 'teal' },
    ]);
    window.history.pushState({}, '', '/calendar');
    render(<App />);

    await screen.findByTestId('button-calendar-event-normal');
    expect(screen.queryByText('7:00 AM')).toBeNull();
    expect(screen.getByText('9:00 AM')).not.toBeNull();
  });

  /**
   * Two events at the same time were drawn in exactly the same box, so the
   * second one was completely hidden behind the first: on screen the day
   * looked like it had only one event.
   */
  it('shows both of two overlapping events side by side', async () => {
    save('events', [
      { id: 'first', title: 'Lecture', date: TODAY, day: 1, startMinutes: 10 * 60, endMinutes: 11 * 60, color: 'teal' },
      { id: 'second', title: 'Study group', date: TODAY, day: 1, startMinutes: 10 * 60 + 30, endMinutes: 11 * 60 + 30, color: 'coral' },
    ]);
    window.history.pushState({}, '', '/calendar');
    render(<App />);

    const first = await screen.findByTestId('button-calendar-event-first');
    const second = screen.getByTestId('button-calendar-event-second');

    // Both must be visible and in different horizontal halves of the column.
    const firstBox = first.closest('.group') as HTMLElement;
    const secondBox = second.closest('.group') as HTMLElement;
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(firstBox.style.width).toBe(secondBox.style.width);
    expect(firstBox.style.left).not.toBe(secondBox.style.left);
  });

  it('leaves a single event full width', async () => {
    save('events', [
      { id: 'solo', title: 'Reading', date: TODAY, day: 1, startMinutes: 10 * 60, endMinutes: 11 * 60, color: 'teal' },
    ]);
    window.history.pushState({}, '', '/calendar');
    render(<App />);

    const solo = await screen.findByTestId('button-calendar-event-solo');
    const box = solo.closest('.group') as HTMLElement;
    // Full width minus the small inset on each side.
    expect(box.style.width).toBe('calc(100% - 0.5rem)');
    expect(box.style.left).toBe('calc(0% + 0.25rem)');
  });
});

/* -------------------------------- event form ------------------------------- */

describe('event form', () => {
  const openEventForm = async () => {
    window.history.pushState({}, '', '/calendar');
    render(<App />);
    fireEvent.click(await screen.findByTestId('button-calendar-add'));
    await waitFor(() => expect(screen.getByTestId('input-event-start')).not.toBeNull());
  };

  /**
   * The time inputs were capped at 18:59/19:00, so an evening commitment could
   * not be entered at all even though the calendar and Computer both handle it.
   */
  it('accepts an evening start time', async () => {
    await openEventForm();
    const start = screen.getByTestId('input-event-start') as HTMLInputElement;
    const end = screen.getByTestId('input-event-end') as HTMLInputElement;
    expect(start.step).toBe('300');
    expect(start.min).toBe('00:00');
    expect(start.max).toBe('23:55');
    expect(end.step).toBe('300');
    expect(end.min).toBe('00:05');
    expect(end.max).toBe('23:55');
  });

  it('explains an end time before the start instead of silently doing nothing', async () => {
    await openEventForm();
    fireEvent.change(screen.getByTestId('input-event-title'), { target: { value: 'Study block' } });
    fireEvent.change(screen.getByTestId('input-event-start'), { target: { value: '18:00' } });
    fireEvent.change(screen.getByTestId('input-event-end'), { target: { value: '17:00' } });
    fireEvent.click(screen.getByTestId('button-save-event'));

    await waitFor(() => expect(screen.getByTestId('event-form-problem')).not.toBeNull());
    expect(screen.getByTestId('event-form-problem').textContent).toContain('end after it starts');
    // The form stays open so the mistake can be corrected.
    expect(screen.getByTestId('input-event-start')).not.toBeNull();
  });

  it('explains a missing name', async () => {
    await openEventForm();
    fireEvent.click(screen.getByTestId('button-save-event'));
    await waitFor(() => expect(screen.getByTestId('event-form-problem')).not.toBeNull());
    expect(screen.getByTestId('event-form-problem').textContent).toContain('name');
  });

  it('saves a valid evening event', async () => {
    await openEventForm();
    fireEvent.change(screen.getByTestId('input-event-title'), { target: { value: 'Evening seminar' } });
    fireEvent.change(screen.getByTestId('input-event-start'), { target: { value: '20:00' } });
    fireEvent.change(screen.getByTestId('input-event-end'), { target: { value: '21:30' } });
    fireEvent.click(screen.getByTestId('button-save-event'));

    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem(`${prefix}events`) ?? '[]');
      expect(stored.some((event: { title: string }) => event.title === 'Evening seminar')).toBe(true);
    });
  });
});

/* --------------------------------- modal a11y ------------------------------ */

describe('modals behave like dialogs', () => {
  const openTaskModal = async () => {
    save('events', []);
    window.history.pushState({}, '', '/tasks');
    render(<App />);
    fireEvent.click(await screen.findByTestId('button-task-add'));
    await waitFor(() => expect(screen.getByTestId('input-task-title')).not.toBeNull());
  };

  it('exposes dialog semantics with a name', async () => {
    await openTaskModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent).toBe('Add a task');
  });

  it('gives the close button a real name', async () => {
    await openTaskModal();
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByTestId('button-close-modal');
    expect(close.getAttribute('aria-label')).toBe('Close Add a task');
  });

  it('locks background scrolling while open and restores it after', async () => {
    await openTaskModal();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByTestId('button-cancel-task'));
    await waitFor(() => expect(document.body.style.overflow).toBe(''));
  });

  it('moves focus into the dialog', async () => {
    await openTaskModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

/* ------------------------------ accessibility ------------------------------ */

describe('controls have accessible names', () => {
  it('uses theme-aware colors throughout the AI command panel', async () => {
    save('events', []);
    document.documentElement.classList.add('dark');
    window.history.pushState({}, '', '/assistant');
    render(<App />);

    const panel = await screen.findByRole('region', { name: 'AI command panel' });
    const classNames = [panel, ...Array.from(panel.querySelectorAll('[class]'))]
      .map(element => element.getAttribute('class') ?? '')
      .join(' ');

    expect(panel.className).toContain('surface');
    expect(screen.getByRole('complementary', { name: 'Command plan preview' }).className).toContain('bg-secondary/40');
    expect((screen.getByLabelText('AI provider') as HTMLSelectElement).className).toContain('bg-background');
    expect(classNames).not.toMatch(/#[0-9a-f]{3,8}/i);
  });

  it('labels the workspace search field', async () => {
    save('events', []);
    window.history.pushState({}, '', '/tasks');
    render(<App />);
    const search = await screen.findByTestId('input-global-search');
    expect(search.getAttribute('aria-label')).toBe('Search your workspace');
  });

  it('exposes settings toggles as switches with their state', async () => {
    save('events', []);
    window.history.pushState({}, '', '/settings');
    render(<App />);

    const toggle = await screen.findByTestId('toggle-focus-mode');
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Focus mode');
    const thumb = toggle.querySelector('span');
    expect(thumb?.classList.contains('left-1')).toBe(true);
    expect(thumb?.classList.contains('translate-x-0')).toBe(true);

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.getByTestId('toggle-focus-mode').getAttribute('aria-checked')).toBe('true'),
    );
    expect(thumb?.classList.contains('translate-x-5')).toBe(true);
  });

  it('labels the mobile navigation buttons', async () => {
    save('events', []);
    window.history.pushState({}, '', '/tasks');
    render(<App />);
    const open = await screen.findByTestId('button-open-mobile-nav');
    expect(open.getAttribute('aria-label')).toBe('Open navigation');
    const close = screen.getByTestId('button-close-mobile-nav');
    expect(close.getAttribute('aria-label')).toBe('Close navigation');
  });

  it('announces the status toast to assistive technology', async () => {
    save('events', []);
    window.history.pushState({}, '', '/tasks');
    render(<App />);

    // Completing a task raises the toast.
    fireEvent.click(await screen.findByTestId('button-toggle-task-t1'));

    await waitFor(() => expect(screen.getByTestId('status-toast')).not.toBeNull());
    const toast = screen.getByTestId('status-toast');
    expect(toast.getAttribute('role')).toBe('status');
    expect(toast.getAttribute('aria-live')).toBe('polite');
  });
});

/* --------------------------- keyboard interaction -------------------------- */

describe('keyboard shortcuts', () => {
  it('does not open the task dialog behind the Computer panel', async () => {
    save('events', []);
    window.history.pushState({}, '', '/tasks');
    render(<App />);

    // Open the Computer with Alt + A, then try the quick-add shortcut.
    fireEvent.keyDown(window, { key: 'a', altKey: true });
    await waitFor(() => expect(screen.getByTestId('computer-panel')).not.toBeNull());

    fireEvent.keyDown(window, { key: 'q' });

    // The dialog would be hidden under the panel, so it must not open at all.
    expect(screen.queryByTestId('input-task-title')).toBeNull();
    expect(screen.getByTestId('computer-panel')).not.toBeNull();
  });

  it('still opens quick add when the Computer is closed', async () => {
    save('events', []);
    window.history.pushState({}, '', '/tasks');
    render(<App />);
    fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => expect(screen.getByTestId('input-task-title')).not.toBeNull());
  });
});
