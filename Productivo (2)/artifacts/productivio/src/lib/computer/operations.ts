/**
 * The catalogue of Productivio Computer operations.
 *
 * This is a registry, not a menu of promises: an entry is only marked
 * `available` once its command handler and engines exist. The panel refuses to
 * open anything still marked unavailable, so nothing in the UI can look
 * clickable while doing nothing.
 *
 * Adding a future operation means adding one entry here plus its handler; until
 * the handler exists the entry stays `available: false` with a reason.
 */

export type ComputerOperationId =
  | 'IMPROVE_SCHEDULE'
  | 'FIND_SUITABLE_TIME'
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

export const COMPUTER_OPERATIONS: readonly ComputerOperation[] = [
  {
    id: 'IMPROVE_SCHEDULE',
    title: 'Improve my schedule',
    description: 'Plan upcoming work or safely fix conflicts from one place.',
    available: true,
  },
  {
    id: 'FIND_SUITABLE_TIME',
    title: 'Find a suitable time',
    description: 'Suggest open slots for a task, then schedule it once you agree.',
    available: true,
  },
  {
    id: 'PREFERENCES',
    title: 'Preferences',
    description: 'Working hours, session lengths, buffers and workload limits.',
    available: true,
  },
] as const;

export const getOperation = (id: ComputerOperationId): ComputerOperation | undefined =>
  COMPUTER_OPERATIONS.find(operation => operation.id === id);

/** Operations that are safe to launch right now. */
export const availableOperations = (): ComputerOperation[] =>
  COMPUTER_OPERATIONS.filter(operation => operation.available);
