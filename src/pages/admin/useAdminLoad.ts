import { useCallback, useEffect, useState } from "react";

/**
 * Async data loading hook for the Admin pages.
 *
 * Why not call `load()` directly inside `useEffect`?
 * The `react-hooks/set-state-in-effect` rule forbids synchronous setState in the
 * effect body (it causes cascading renders). The correct approach follows the
 * repo convention (see `Dashboard.tsx`): setState only runs AFTER `await`, and a
 * `cancelled` flag ignores the result of requests aborted on unmount / dependency change.
 *
 * `reload()` is used after each write operation to refresh the data.
 */
export function useAdminLoad<T>(
  loader: () => Promise<{ ok: boolean; data?: T; error?: string }>,
  deps: React.DependencyList,
): {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => {
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const res = await loader();
      if (cancelled) return;

      if (res.ok) {
        setData(res.data ?? null);
        setError(null);
      } else {
        setError(res.error ?? "Could not load the data.");
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { data, loading, error, reload };
}
