import { type ReactNode, useId } from 'react';

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-xs text-concrete-400">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{format?.(value) ?? String(value)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          onChange(Number(event.target.value));
        }}
        className="accent-neon-cyan"
      />
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-xs text-concrete-400">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => {
              onChange(option.value);
            }}
            className="rounded-md border border-concrete-700 px-2 py-1 text-xs hover:border-neon-cyan aria-pressed:border-neon-cyan aria-pressed:bg-neon-cyan/15"
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-concrete-700 p-3 last:border-b-0">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-concrete-400">{title}</h2>
      {children}
    </section>
  );
}
