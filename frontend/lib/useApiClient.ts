"use client";
// Two hooks every role can use for talking to the API from client components.
//
//   const { data, error, loading, reload } = useApi<Thing[]>("/manager/things/");
//   const act = useAction();
//   async function save() { if (await act.run(() => apiPost("/manager/things/", form))) reload(); }
//   <FormError message={act.error} />  <Btn disabled={act.busy}>Save</Btn>

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiGet, type FieldErrors } from "@/lib/apiClient";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

type Loaded<T> = { key: string; data?: T; error?: string };

/**
 * Load a GET endpoint. Pass null to skip loading (for example while a tab is hidden).
 * While a new path or a reload is loading, the previous data stays in `data` so the page does not flash.
 */
export function useApi<T>(path: string | null) {
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<Loaded<T>>({ key: "" });
  const key = path === null ? "" : `${tick}:${path}`;

  useEffect(() => {
    if (path === null) return;
    let stale = false;
    apiGet<T>(path).then(
      (data) => { if (!stale) setState({ key, data }); },
      (e) => { if (!stale) setState((s) => ({ key, data: s.data, error: messageOf(e) })); },
    );
    return () => { stale = true; };
  }, [key, path]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const current = path !== null && state.key === key;
  return {
    data: state.data,
    error: current ? state.error : undefined,
    loading: path !== null && !current,
    reload,
  };
}

/**
 * Run a create / update / delete call and keep track of busy state and errors.
 * `run` returns the call's result, or null if it failed (the message is then in `error`, per-field messages in `fields`).
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [fields, setFields] = useState<FieldErrors>({});

  const clear = useCallback(() => { setError(undefined); setFields({}); }, []);

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      return await fn();
    } catch (e) {
      setError(messageOf(e));
      setFields(e instanceof ApiError ? e.fields : {});
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  return { run, busy, error, fields, clear };
}
