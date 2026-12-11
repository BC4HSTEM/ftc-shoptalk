import { useEffect, useState } from 'react';

/** Tiny history router: enough for /, /capture/:robot/:subsystem, /today and /admin/qr. */
export function navigate(to: string) {
  history.pushState(null, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
}

export function usePath(): string[] {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  return path.split('/').filter(Boolean).map(decodeURIComponent);
}
