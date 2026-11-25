import { describe, expect, it } from 'vitest';
import {
  deadlineScore,
  daysBetween,
  importanceScore,
  rankReason,
  rankTasks,
  splitByOverdue,
  type RankableProject,
  type RankableTask,
} from '../src/lib/task-priority';

const TODAY = '2026-11-22';

const task = (overrides: Partial<RankableTask> & { id: string }): RankableTask => ({
  title: overrides.id,
  dueDate: TODAY,
  priority: 'medium',
  completed: false,
  ...overrides,
});

describe('daysBetween', () => {
  it('counts forward and backward across month boundaries', () => {
    expect(daysBetween('2026-11-22', '2026-11-22')).toBe(0);
    expect(daysBetween('2026-11-22', '2026-11-25')).toBe(3);
    expect(daysBetween('2026-11-30', '2026-12-02')).toBe(2);
    expect(daysBetween('2026-11-22', '2026-11-20')).toBe(-2);
  });

  it('is unaffected by daylight saving shifts', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });
});

describe('deadlineScore', () => {
  it('ranks overdue work above everything due today', () => {
    const overdue = deadlineScore(task({ id: 'a', dueDate: '2026-11-20' }), TODAY);
    const dueToday = deadlineScore(task({ id: 'b' }), TODAY);
    const soon = deadlineScore(task({ id: 'c', dueDate: '2026-11-23' }), TODAY);
    const later = deadlineScore(task({ id: 'd', dueDate: '2027-02-01' }), TODAY);

    expect(overdue).toBeGreaterThan(dueToday);
    expect(dueToday).toBeGreaterThan(soon);
    expect(soon).toBeGreaterThan(later);
  });

  it('raises the score the longer a task stays overdue, with a ceiling', () => {
    const oneDayLate = deadlineScore(task({ id: 'a', dueDate: '2026-11-21' }), TODAY);
    const fiveDaysLate = deadlineScore(task({ id: 'b', dueDate: '2026-11-17' }), TODAY);
    const veryLate = deadlineScore(task({ id: 'c', dueDate: '2026-06-01' }), TODAY);
    const evenLater = deadlineScore(task({ id: 'd', dueDate: '2026-01-01' }), TODAY);

    expect(fiveDaysLate).toBeGreaterThan(oneDayLate);
    expect(veryLate).toBeGreaterThan(fiveDaysLate);
    expect(evenLater).toBe(veryLate);
  });
});

describe('importanceScore', () => {
  it('lets priority outrank a slightly nearer deadline', () => {
    const highLater = task({ id: 'high', dueDate: '2026-11-25', priority: 'high' });
    const lowSooner = task({ id: 'low', dueDate: '2026-11-23', priority: 'low' });

    expect(importanceScore(highLater, TODAY)).toBeGreaterThan(importanceScore(lowSooner, TODAY));
  });

  it('still puts genuinely urgent work first regardless of priority', () => {
    const lowOverdue = task({ id: 'low-overdue', dueDate: '2026-11-21', priority: 'low' });
    const highNextWeek = task({ id: 'high-later', dueDate: '2026-11-29', priority: 'high' });

    expect(importanceScore(lowOverdue, TODAY)).toBeGreaterThan(importanceScore(highNextWeek, TODAY));
  });

  it('gives work inside an at-risk project a nudge', () => {
    const projects: RankableProject[] = [{ id: 'p1', status: 'at-risk' }];
    const inProject = task({ id: 'a', dueDate: '2026-11-26', projectId: 'p1' });
    const outside = task({ id: 'b', dueDate: '2026-11-26' });

    expect(importanceScore(inProject, TODAY, projects)).toBeGreaterThan(
      importanceScore(outside, TODAY, projects),
    );
  });

  it('ignores projects that are on track or complete', () => {
    const projects: RankableProject[] = [
      { id: 'on', status: 'on-track' },
      { id: 'done', status: 'completed' },
    ];
    const plain = task({ id: 'plain', dueDate: '2026-11-26' });

    expect(importanceScore(task({ id: 'a', dueDate: '2026-11-26', projectId: 'on' }), TODAY, projects)).toBe(
      importanceScore(plain, TODAY, projects),
    );
    expect(importanceScore(task({ id: 'b', dueDate: '2026-11-26', projectId: 'done' }), TODAY, projects)).toBe(
      importanceScore(plain, TODAY, projects),
    );
  });
});

describe('rankTasks', () => {
  it('returns the most important open work first', () => {
    const ranked = rankTasks(
      [
        task({ id: 'someday', dueDate: '2027-03-01', priority: 'low' }),
        task({ id: 'exam', dueDate: '2026-11-22', priority: 'high' }),
        task({ id: 'missed', dueDate: '2026-11-18', priority: 'medium' }),
        task({ id: 'reading', dueDate: '2026-11-24', priority: 'low' }),
      ],
      TODAY,
    );

    expect(ranked.map(item => item.id)).toEqual(['missed', 'exam', 'reading', 'someday']);
  });

  it('leaves completed work out of the ranking', () => {
    const ranked = rankTasks(
      [
        task({ id: 'done', completed: true, priority: 'high' }),
        task({ id: 'open', dueDate: '2026-11-30', priority: 'low' }),
      ],
      TODAY,
    );

    expect(ranked.map(item => item.id)).toEqual(['open']);
  });

  it('orders consistently when deadlines and priorities match', () => {
    const items = [
      task({ id: 'c', title: 'Charlie' }),
      task({ id: 'a', title: 'Alpha' }),
      task({ id: 'b', title: 'Bravo' }),
    ];

    const first = rankTasks(items, TODAY).map(item => item.id);
    const second = rankTasks([...items].reverse(), TODAY).map(item => item.id);

    expect(first).toEqual(['a', 'b', 'c']);
    expect(second).toEqual(first);
  });

  it('does not mutate the array it was given', () => {
    const items = [
      task({ id: 'second', dueDate: '2026-11-30' }),
      task({ id: 'first', dueDate: '2026-11-22', priority: 'high' }),
    ];
    const snapshot = items.map(item => item.id);

    rankTasks(items, TODAY);

    expect(items.map(item => item.id)).toEqual(snapshot);
  });

  it('works when the project list is omitted', () => {
    const ranked = rankTasks([task({ id: 'only', projectId: 'unknown' })], TODAY);
    expect(ranked.map(item => item.id)).toEqual(['only']);
  });
});

describe('splitByOverdue', () => {
  it('separates late work from work still ahead, keeping importance order', () => {
    const ranked = rankTasks(
      [
        task({ id: 'later', dueDate: '2026-11-28' }),
        task({ id: 'late-two', dueDate: '2026-11-19' }),
        task({ id: 'today', dueDate: TODAY, priority: 'high' }),
        task({ id: 'late-one', dueDate: '2026-11-21' }),
      ],
      TODAY,
    );
    const { overdue, ahead } = splitByOverdue(ranked, TODAY);

    expect(overdue.map(item => item.id)).toEqual(['late-two', 'late-one']);
    expect(ahead.map(item => item.id)).toEqual(['today', 'later']);
  });
});

describe('rankReason', () => {
  it('explains the most common cases in plain language', () => {
    expect(rankReason(task({ id: 'a', dueDate: '2026-11-18' }), TODAY)).toBe('Overdue by 4 days');
    expect(rankReason(task({ id: 'b', dueDate: '2026-11-21' }), TODAY)).toBe('Overdue by a day');
    expect(rankReason(task({ id: 'c' }), TODAY)).toBe('Due today');
    expect(rankReason(task({ id: 'd', priority: 'high' }), TODAY)).toBe('Due today · high priority');
    expect(rankReason(task({ id: 'e', dueDate: '2026-11-23', priority: 'high' }), TODAY)).toBe(
      'High priority · due tomorrow',
    );
    expect(rankReason(task({ id: 'f', dueDate: '2026-12-20' }), TODAY)).toBe('Due in 28 days');
  });

  it('flags at-risk project work that is not already urgent', () => {
    const atRisk: RankableProject = { id: 'p1', status: 'at-risk' };
    expect(rankReason(task({ id: 'a', dueDate: '2026-11-27', projectId: 'p1' }), TODAY, atRisk)).toBe(
      'Project is at risk',
    );
  });
});
