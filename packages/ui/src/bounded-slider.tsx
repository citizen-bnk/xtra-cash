'use client';
import { formatZAR } from '@xtra/shared';

export function BoundedSlider({label,value,min,max,step=1,onChange,format=formatZAR}: {
  label:string; value:number; min:number; max:number; step?:number; onChange:(value:number)=>void; format?:(value:number)=>string;
}) {
  const upper=Math.max(min,max), current=Math.min(upper,Math.max(min,value));
  return <div className="space-y-1">
    <div className="flex items-center justify-between gap-2 text-sm"><span className="font-semibold text-ink">{label}</span><strong className="text-brand-purple tabular-nums">{format(current)}</strong></div>
    <input type="range" aria-label={label} aria-valuetext={format(current)} min={min} max={upper} step={Math.max(1,step)} value={current} disabled={min===upper}
      onChange={e=>onChange(Math.min(upper,Math.max(min,Number(e.target.value))))} className="h-8 w-full cursor-pointer accent-brand-purple"/>
    <div className="flex justify-between text-[10px] text-muted"><span>{format(min)}</span><span>{format(upper)}</span></div>
  </div>;
}
