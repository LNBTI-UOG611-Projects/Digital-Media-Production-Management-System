"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { SignedOutError } from "@/lib/api";
import { Button } from "./ui";

type State<T> = { data: T | null; error: string; loading: boolean };

/** Load data in the browser (the session lives in browser storage). Re-runs when `deps` change. */
export function useApi<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const router = useRouter();
  const [state, setState] = useState<State<T>>({ data: null, error: "", loading: true });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((data) => !cancelled && setState({ data, error: "", loading: false }))
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof SignedOutError) {
          router.replace("/login");
          return;
        }
        setState((s) => ({ ...s, error: err instanceof Error ? err.message : "Something went wrong.", loading: false }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers list what `load` depends on
  }, [attempt, ...deps]);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, error: "", loading: true }));
    setAttempt((a) => a + 1);
  }, []);
  const setData: Dispatch<SetStateAction<T | null>> = useCallback(
    (v) => setState((s) => ({ ...s, data: typeof v === "function" ? (v as (p: T | null) => T | null)(s.data) : v })),
    [],
  );

  return { ...state, reload, setData };
}

/** Shows a skeleton while loading, an error with a retry button on failure, else the children. */
export function Loaded<T>({
  state,
  children,
  skeleton = <div className="h-64 animate-pulse rounded-xl border border-line bg-white" />,
}: {
  state: { data: T | null; error: string; loading: boolean; reload: () => void };
  children: (data: T) => ReactNode;
  skeleton?: ReactNode;
}) {
  if (state.error && !state.data) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
        <p>{state.error}</p>
        <Button variant="secondary" className="mt-3" onClick={state.reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (!state.data) return <div aria-busy="true">{skeleton}</div>;
  return <>{children(state.data)}</>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      {children}
    </p>
  );
}
