"use client";

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`-mb-px rounded-t-lg border-b-2 px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
            value === t.value ? "border-burgundy text-burgundy" : "border-transparent text-muted hover:text-charcoal"
          }`}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-2 rounded-full bg-peach px-2 py-0.5 text-xs text-charcoal">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
