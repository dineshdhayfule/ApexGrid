import { useEffect, useState } from 'react';

function isDocumentVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

/**
 * Tracks `document.visibilityState === 'visible'` and toggles
 * `data-page-hidden="true"` on `<html>` so CSS ambient loops pause when backgrounded.
 */
export function usePageVisible(): boolean {
  const [isVisible, setIsVisible] = useState<boolean>(isDocumentVisible);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const sync = () => {
      const visible = isDocumentVisible();
      setIsVisible(visible);
      if (visible) {
        document.documentElement.removeAttribute('data-page-hidden');
      } else {
        document.documentElement.setAttribute('data-page-hidden', 'true');
      }
    };

    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      document.documentElement.removeAttribute('data-page-hidden');
    };
  }, []);

  return isVisible;
}
