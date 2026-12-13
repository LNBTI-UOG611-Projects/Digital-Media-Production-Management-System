"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { controlClass } from "./Form";

export type ComboOption = { value: string; label: string; detail?: string };

type Props = {
  id: string;
  /** The chosen option's value, or "" when nothing is chosen. */
  value: string;
  onChange: (value: string, option: ComboOption | null) => void;
  /** What is typed in the box. The parent filters (or fetches) `options` from it. */
  query: string;
  onQueryChange: (q: string) => void;
  options: ComboOption[];
  placeholder?: string;
  loading?: boolean;
  emptyText?: string;
  required?: boolean;
};

/**
 * A text box that searches and a list to choose from, in one field. Typing clears the choice until an option is
 * picked again (click, or arrows + Enter). Use it inside <Field htmlFor={id}>.
 */
export function Combobox({ id, value, onChange, query, onQueryChange, options, placeholder, loading, emptyText = "No matches", required }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function pick(o: ComboOption) {
    onChange(o.value, o);
    onQueryChange(o.label);
    setOpen(false);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (options.length ? (i + step + options.length) % options.length : 0));
    } else if (e.key === "Enter" && open && options[active]) {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={controlClass}
        placeholder={placeholder}
        value={query}
        required={required}
        onChange={(e) => {
          onQueryChange(e.target.value);
          if (value) onChange("", null);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => { blurTimer.current = setTimeout(() => setOpen(false), 120); }}
        onKeyDown={onKey}
      />
      {open && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-line bg-white py-1 text-sm shadow-lg">
          {loading && <li className="px-3 py-2 text-muted">Searching…</li>}
          {!loading && options.length === 0 && <li className="px-3 py-2 text-muted">{emptyText}</li>}
          {!loading && options.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-peach/40" : ""} ${o.value === value ? "font-semibold text-burgundy" : "text-charcoal"}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); if (blurTimer.current) clearTimeout(blurTimer.current); pick(o); }}
            >
              {o.label}
              {o.detail && <span className="block text-xs text-muted">{o.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
