"use client";

import { useId } from "react";

const PRESETS = [1, 3, 6, 12, 24];
export const MAX_PERIODS = 120;

export function PeriodPicker({ value, onChange, label, hint }: { value: number; onChange: (n: number) => void; label: string; hint?: string }) {
  const id = useId();
  const set = (n: number) => onChange(Math.min(MAX_PERIODS, Math.max(1, Math.trunc(n) || 1)));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="flex flex-wrap gap-2">
        <div className="flex">
          <button type="button" className="btn rounded-r-none px-4" aria-label="One fewer" onClick={() => set(value - 1)} disabled={value <= 1}>
            −
          </button>
          <input
            id={id}
            className="input num w-16 rounded-none border-x-0 text-center"
            inputMode="numeric"
            value={value}
            onChange={(e) => set(Number(e.target.value.replace(/\D/g, "")))}
          />
          <button type="button" className="btn rounded-l-none px-4" aria-label="One more" onClick={() => set(value + 1)} disabled={value >= MAX_PERIODS}>
            +
          </button>
        </div>
        {PRESETS.map((n) => (
          <button key={n} type="button" className={`btn num px-3 ${n === value ? "border-ink bg-ink text-surface hover:bg-ink" : ""}`} aria-pressed={n === value} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}
