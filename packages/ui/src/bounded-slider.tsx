'use client';
import { useId, useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { clampSliderValue, formatSliderInput, parseSliderInput, snapSliderValue, type SliderInputUnit } from './bounded-slider-value';

export function BoundedSlider({ label, value, min, max, step = 1, onChange, format = formatZAR, inputUnit = 'money', inputStep = 1, inputSuffix }: {
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (value: number) => void; format?: (value: number) => string;
  inputUnit?: SliderInputUnit; inputStep?: number; inputSuffix?: string;
}) {
  const upper = Math.max(min, max), current = clampSliderValue(value, min, upper);
  const [draft, setDraft] = useState<string | null>(null);
  const boundsId = useId();
  const fixed = min === upper;
  const parsed = draft === null ? null : parseSliderInput(draft, inputUnit, min, upper, inputStep);
  const suffix = inputSuffix ?? (inputUnit === 'percent' ? '%' : '');
  const update = (next: number) => {
    if (next !== value) onChange(next);
  };
  const finish = () => {
    // Clamp with the latest limits on blur or Enter. Empty or invalid text
    // reverts to the last valid value instead of accidentally setting zero.
    if (draft !== null) update(parsed ?? current);
    setDraft(null);
  };
  const adjustRange = (raw: number) => {
    setDraft(null);
    update(snapSliderValue(raw, min, upper, step));
  };

  return <div className="space-y-1">
    <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
      <span className="font-semibold text-ink">{label}</span>
      <strong className="text-brand-purple tabular-nums">{format(current)}</strong>
    </div>
    <div className="flex items-center gap-2">
      <input type="range" aria-label={label} aria-valuetext={format(current)} min={min} max={upper} step="any" value={current} disabled={fixed}
        onChange={e => adjustRange(Number(e.target.value))}
        onKeyDown={e => {
          const increment = Math.max(1, step);
          const target = e.key === 'Home' ? min : e.key === 'End' ? upper
            : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? current - increment
            : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? current + increment
            : e.key === 'PageDown' ? current - increment * 10
            : e.key === 'PageUp' ? current + increment * 10 : null;
          if (target !== null) {
            e.preventDefault();
            setDraft(null);
            update(snapSliderValue(target, min, upper, inputStep));
          }
        }}
        className="h-9 min-w-0 flex-1 cursor-pointer accent-brand-purple" />
      <div className="flex h-9 w-[7.25rem] shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-2 focus-within:ring-2 focus-within:ring-brand/30">
        {inputUnit === 'money' && <span aria-hidden="true" className="text-xs text-muted">R</span>}
        <input
          type="text" inputMode={inputUnit === 'number' ? 'numeric' : 'decimal'} aria-label={`${label} value${inputUnit === 'money' ? ' in rand' : inputUnit === 'percent' ? ' in percent' : suffix ? ' in ' + suffix : ''}`}
          aria-describedby={boundsId} value={draft ?? formatSliderInput(current, inputUnit)} disabled={fixed}
          onFocus={() => setDraft(formatSliderInput(current, inputUnit))}
          onChange={e => {
            const text = e.target.value;
            setDraft(text);
            const next = parseSliderInput(text, inputUnit, min, upper, inputStep);
            if (next !== null) update(next);
          }}
          onBlur={finish}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
          className="min-w-0 w-full bg-transparent text-right text-sm tabular-nums text-ink outline-none disabled:text-muted"
        />
        {suffix && <span aria-hidden="true" className="text-xs text-muted">{suffix}</span>}
      </div>
    </div>
    <div id={boundsId} className="flex justify-between gap-2 text-[10px] text-muted"><span><span className="sr-only">Minimum </span>{format(min)}</span><span><span className="sr-only">Maximum </span>{format(upper)}</span></div>
  </div>;
}
