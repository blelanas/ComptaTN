import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/** Closes a dropdown on a click outside, Échap or a change of page. */
export function useFermeture(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const { pathname, search } = useLocation();
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    closeRef.current();
  }, [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return ref;
}
