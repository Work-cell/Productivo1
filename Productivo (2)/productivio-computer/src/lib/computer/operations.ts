/**
 * The catalogue of Productivio Computer operations.
 *
 * This is a registry, not a menu of promises: an entry is only marked
 * `available` once its command handler and engines exist. The panel refuses to
 * open anything still marked unavailable, so nothing in the UI can look
 * clickable while doing nothing.
 *
 * Adding a future operation means adding one entry here plus its handler.
 */

export type ComputerOperationId =
  | 'OPTIMIZE_WEEK'
  | 'FIND_SUITABLE_TIME'
  | 'ADD_TASK'
  | 'REORGANIZE_DAY'
  | 'RESOLVE_CONFLICTS'
  | 'PREFERENCES';

export type ComputerOperation = {
  id: ComputerOperationId;
  title: string;
  description: string;
  /** True only when the operation can actually run. */
  available: boolean;
  /** Why it cannot run yet, shown instead of silently disabling. */
  unavailableReason?: string;
};

const NOT_BUILT = 'This operation is being built in a later step.';

export const COMPUTER_OPERATIONS: readonly ComputerOperation[] = [
  {
    id: 'FIND_SUITABLE_TIME',
    title: 'Find a suitable time',
    description: 'Suggest open slots for a task, then schedule it once you agree.',
    available: true,
  },
  {
    id: 'OPTIMIZE_WEEK',
    title: 'Optimize my week',
    description: 'Lay out the week around your fixed commitments and deadlines.',
    available: false,
    unavailableReason: NOT_BUILT,
  },
  {
    id: 'ADD_TASK',
    title: 'Add a new task',
    description: 'Capture work with a duration and deadline, then place it.',
    available: false,
    unavailableReason: NOT_BUILT,
  },
  {
    id: 'REORGANIZE_DAY',
    title: 'Reorganize my day',
    description: 'Reshuffle today around what changed, keeping fixed events put.',
    available: false,
    unavailableReason: NOT_BUILT,
  },
  {
    id: 'RESOLVE_CONFLICTS',
    title: 'Resolve conflicts',
    description: 'Find overlapping or over-packed time and rank the fixes.',
    available: false,
    unavailableReason: NOT_BUILT,
  },
  {
    id: 'PREFERENCES',
    title: 'Preferences',
    description: 'Working hours, session lengths, buffers and workload limits.',
    available: false,
    unavailableReason: NOT_BUILT,
  },
] as const;

export const getOperation = (id: ComputerOperationId): ComputerOperation | undefined =>
  COMPUTER_OPERATIONS.find(operation => operation.id === id);

/** Operations that are safe to launch right now. */
export const availableOperations = (): ComputerOperation[] =>
  COMPUTER_OPERATIONS.filter(operation => operation.available);
