"use client";
// One hook per Manager resource: its list plus create / update / remove / custom actions, refetching after each change.
//
//   const equipment = useResource<EquipmentList>("equipment");            // GET /manager/equipment/
//   const leave = useResource<LeaveList>("leave", { query: "?status=all" });
//   await equipment.create({ serial_no: "C1", category: "camera" });    // POST  /manager/equipment/
//   await equipment.update(7, { status: "maintenance" });                // PATCH /manager/equipment/7/
//   await equipment.remove(7);                                            // DELETE /manager/equipment/7/
//   await equipment.action(7, "maintenance", { service_date: "…" });     // POST  /manager/equipment/7/maintenance/
//   await equipment.action(null, "options");                              // POST  /manager/equipment/options/
//
// The four mutations throw ApiError on failure, so they plug straight into FormModal's onSubmit or useAction's run:
//   const act = useAction();  act.run(() => equipment.update(id, { status }))
// For convenience the hook also carries its own useAction: equipment.run(...), .busy, .actionError, .fields.
// Built only on api.ts, useApi and useAction: no extra libraries.

import { useCallback } from "react";
import { apiDelete, apiPatch, apiPost } from "@/lib/apiClient";
import { useAction, useApi } from "@/lib/useApiClient";

export function useResource<TList>(name: string, options: { query?: string; enabled?: boolean } = {}) {
  const { query = "", enabled = true } = options;
  const base = `/manager/${name}/`;
  const list = useApi<TList>(enabled ? `${base}${query}` : null);
  const act = useAction();
  const { reload } = list;

  /** Run a call, then refetch the list if it worked. Errors are re-thrown for the caller. */
  const thenReload = useCallback(async <R,>(call: Promise<R>): Promise<R> => {
    const result = await call;
    reload();
    return result;
  }, [reload]);

  const create = useCallback(<R = unknown,>(body: unknown) => thenReload(apiPost<R>(base, body)), [base, thenReload]);
  const update = useCallback(<R = unknown,>(id: number | string, body: unknown) => thenReload(apiPatch<R>(`${base}${id}/`, body)), [base, thenReload]);
  const remove = useCallback((id: number | string, removeQuery = "") => thenReload(apiDelete(`${base}${id}/${removeQuery}`)), [base, thenReload]);
  const action = useCallback(<R = unknown,>(id: number | string | null, verb: string, body?: unknown) =>
    thenReload(apiPost<R>(id === null ? `${base}${verb}/` : `${base}${id}/${verb}/`, body)), [base, thenReload]);

  return {
    data: list.data,
    loading: list.loading,
    error: list.error,
    reload,
    create,
    update,
    remove,
    action,
    run: act.run,
    busy: act.busy,
    actionError: act.error,
    fields: act.fields,
    clear: act.clear,
  };
}
