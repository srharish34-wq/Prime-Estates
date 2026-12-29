import { useEffect, useState } from 'react';

/**
 * Waits until a value stops changing, then gives you the latest one.
 * Use it so a search box asks the server once after the person pauses typing, not on every key.
 *
 *   const [query, setQuery] = useState('');
 *   const slowQuery = useDebounce(query, 400);
 *   useEffect(() => { search(slowQuery); }, [slowQuery]);
 *
 * Only for client components (it uses React state). The first value is returned straight away,
 * and a waiting update is cancelled if the component goes away.
 */
export function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    // No delay (or a broken number): follow the value at once.
    if (!Number.isFinite(delay) || delay <= 0) {
      setDebounced(value);
      return;
    }
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

export default useDebounce;