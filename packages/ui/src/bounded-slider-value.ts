export type SliderInputUnit = 'money' | 'percent' | 'number';

export function sliderInputScale(unit: SliderInputUnit): number {
  // Money is stored as integer cents; percentage rates as integer basis points.
  return unit === 'number' ? 1 : 100;
}

export function clampSliderValue(value: number, min: number, max: number): number {
  const upper = Math.max(min, max);
  return Math.min(upper, Math.max(min, Number.isNaN(value) ? min : value));
}

export function snapSliderValue(value: number, min: number, max: number, step = 1): number {
  const upper = Math.max(min, max), bounded = clampSliderValue(value, min, upper);
  if (bounded === min || bounded === upper) return bounded;
  const increment = Math.max(1, step);
  return clampSliderValue(min + Math.round((bounded - min) / increment) * increment, min, upper);
}

// Invalid/intermediate text is not a new value. Keep the existing selection
// until a valid number is typed or the text field is committed.
export function parseSliderInput(text: string, unit: SliderInputUnit, min: number, max: number, inputStep = 1): number | null {
  const trimmed = text.trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(trimmed)) return null;
  const raw = Number(trimmed.replace(',', '.')) * sliderInputScale(unit);
  if (Number.isNaN(raw)) return null;
  return snapSliderValue(Math.round(raw), min, max, inputStep);
}

export function formatSliderInput(value: number, unit: SliderInputUnit): string {
  return String(value / sliderInputScale(unit));
}
