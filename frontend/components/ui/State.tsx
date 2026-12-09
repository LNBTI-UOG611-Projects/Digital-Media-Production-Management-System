import { Btn } from "./Btn";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <p role="status" className="py-10 text-center text-muted">{label}</p>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-burgundy bg-peach/30 px-4 py-3 text-burgundy">
      <span>{message}</span>
      {onRetry && <Btn variant="outline" small onClick={onRetry}>Try again</Btn>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">{children}</p>;
}
