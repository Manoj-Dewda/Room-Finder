import { useEffect, useState } from 'react';
import { api } from '../api';

export type Status = 'checking' | 'waking' | 'ready' | 'down';

/**
 * The API runs on a free host that sleeps when idle; the first request can take
 * about a minute. Poll /health and tell the visitor what is happening instead of
 * leaving them looking at spinners.
 */
export function useServerStatus() {
  const [status, setStatus] = useState<Status>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    const wakingTimer = setTimeout(() => !cancelled && setStatus((s) => (s === 'checking' ? 'waking' : s)), 2500);

    (async () => {
      while (!cancelled && Date.now() - started < 120_000) {
        try {
          await api.health(30_000);
          if (!cancelled) setStatus('ready');
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      if (!cancelled) setStatus('down');
    })();

    return () => {
      cancelled = true;
      clearTimeout(wakingTimer);
    };
  }, [attempt]);

  const retry = () => {
    setStatus('checking');
    setAttempt((a) => a + 1);
  };
  return { status, retry };
}
