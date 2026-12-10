import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Custom hook for debouncing values (e.g. search input terms)
 * Prevents flooding backend/database queries on every keystroke.
 */
export function useDebounce<T>(value: T, delay: number = 350): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);

  return debouncedValue;
}

/**
 * Debounces an external controlled value while also providing a callback
 * to flush the latest value immediately (e.g. on pressing Enter).
 */
export function useImmediateDebounce<T>(value: T, delay: number = 350): [T, () => void] {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef<T>(value);
  latestRef.current = value;

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    if (value === '' || value === null || value === undefined) {
      setDebouncedValue(value);
      return;
    }
    timerRef.current = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [value, delay]);

  const triggerImmediate = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    setDebouncedValue(latestRef.current);
  }, []);

  return [debouncedValue, triggerImmediate];
}

/**
 * Custom hook for search inputs supporting automatic debounce,
 * immediate execution on Enter, instant cache-backed clear on empty/X,
 * and optional synchronous onCommit callback (e.g. resetting page to 1 in the same render).
 */
export function useDebouncedSearch(
  initialValue: string = '',
  delay: number = 350,
  onCommit?: (committedValue: string) => void
) {
  const [searchTerm, setSearchTerm] = useState(initialValue);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(initialValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestValueRef = useRef(initialValue);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const commitValue = useCallback((val: string) => {
    setDebouncedSearchTerm(val);
    onCommitRef.current?.(val);
  }, []);

  const handleSearchChange = useCallback((val: string) => {
    latestValueRef.current = val;
    setSearchTerm(val);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    if (val === '') {
      commitValue('');
      return;
    }
    timerRef.current = setTimeout(() => {
      commitValue(val);
    }, delay);
  }, [delay, commitValue]);

  const triggerImmediateSearch = useCallback((overrideVal?: string) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    const nextVal = typeof overrideVal === 'string' ? overrideVal : latestValueRef.current;
    latestValueRef.current = nextVal;
    if (typeof overrideVal === 'string') {
      setSearchTerm(nextVal);
    }
    commitValue(nextVal);
  }, [commitValue]);

  const clearSearch = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    latestValueRef.current = '';
    setSearchTerm('');
    commitValue('');
  }, [commitValue]);

  return {
    searchTerm,
    setSearchTerm: handleSearchChange,
    debouncedSearchTerm,
    triggerImmediateSearch,
    clearSearch
  };
}
