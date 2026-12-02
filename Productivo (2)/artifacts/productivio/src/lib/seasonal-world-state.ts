import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

type LoadResult<T> = {
  state: T;
  error: string | null;
};

function storageKey(userId: string, worldId: string) {
  return `productivio:student:${encodeURIComponent(userId)}:${worldId}-v1`;
}

function loadState<T>(
  key: string,
  initialState: T,
  normalize: (value: unknown) => T | null,
): LoadResult<T> {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return { state: initialState, error: null };
    const state = normalize(JSON.parse(stored));
    return state
      ? { state, error: null }
      : { state: initialState, error: 'Your saved world could not be read, so a fresh one is ready.' };
  } catch {
    return { state: initialState, error: 'Saving this world is unavailable in this browser right now.' };
  }
}

export function useSeasonalWorldState<T>(
  userId: string,
  worldId: string,
  initialState: T,
  normalize: (value: unknown) => T | null,
): {
  state: T;
  setState: Dispatch<SetStateAction<T>>;
  storageError: string | null;
} {
  const key = storageKey(userId, worldId);
  const [loaded] = useState(() => loadState(key, initialState, normalize));
  const [state, setState] = useState(loaded.state);
  const [loadError] = useState(loaded.error);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
      setSaveError(null);
    } catch {
      setSaveError('Your world is still here for this visit, but this browser could not save it.');
    }
  }, [key, state]);

  return { state, setState, storageError: loadError ?? saveError };
}
