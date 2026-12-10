import { Button } from "@/components/ui/Button";
import type { ApiError } from "@/lib/api";

export function PageLoading({ label = "Loading your dashboard" }: { label?: string }) {
  return (
    <div className="mx-auto max-w-6xl space-y-6" aria-busy="true">
      <p className="sr-only" role="status">{label}…</p>
      <div className="h-9 w-72 animate-pulse rounded-md bg-line" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-lg border border-line bg-white" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-lg border border-line bg-white" />
        <div className="h-64 animate-pulse rounded-lg border border-line bg-white" />
      </div>
    </div>
  );
}

export function PageError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-6" role="alert">
      <h1 className="font-display text-2xl text-burgundy">We could not load this page</h1>
      <p className="mt-2 text-muted">{error.message}</p>
      {error.status !== 401 && error.status !== 403 && (
        <Button className="mt-4" onClick={onRetry}>Try again</Button>
      )}
    </div>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}
