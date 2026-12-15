'use client';

import { useEffect, useState } from 'react';
import { formatZAR } from '@xtra/shared';

/** The slider and exact-value field share the same bounds. Values use the caller's units. */
export function BoundedSlider({label,value,min,max,step=1,onChange,format=formatZAR,inputScale=100}: {
  label:string; value:number; min:number; max:number; step?:number; onChange:(value:number)=>void;
  format?:(value:number)=>string; inputScale?:number;
}) {
  const upper=Math.max(min,max), current=Math.min(upper,Math.max(min,value));
  const [editing,setEditing]=useState(false);
  const [text,setText]=useState('');
  useEffect(()=>{ if (!editing) setText(String(current/inputScale)); },[current,editing,inputScale]);
  function commit() {
    const n=text.trim()==='' ? current : Number(text.replace(/\s/g,'').replace(',', '.'))*inputScale;
    const next=Number.isFinite(n)?Math.min(upper,Math.max(min,Math.round(n))):current;
    onChange(next); setText(String(next/inputScale)); setEditing(false);
  }
  return <div className="space-y-1">
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="font-semibold text-ink">{label}</span>
      <input aria-label={label+' exact value'} type="text" inputMode="decimal" value={text}
        onFocus={()=>setEditing(true)} onChange={e=>setText(e.target.value)} onBlur={commit}
        onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}
        className="w-28 rounded-lg border border-line bg-white px-2 py-1 text-right font-semibold text-brand-purple tabular-nums"/>
    </div>
    <input type="range" aria-label={label} aria-valuetext={format(current)} min={min} max={upper} step={Math.max(1,step)} value={current} disabled={min===upper}
      onChange={e=>onChange(Math.min(upper,Math.max(min,Number(e.target.value))))} className="h-8 w-full cursor-pointer accent-brand-purple"/>
    <div className="flex justify-between text-[10px] text-muted"><span>{format(min)}</span><span>{format(upper)}</span></div>
  </div>;
}
